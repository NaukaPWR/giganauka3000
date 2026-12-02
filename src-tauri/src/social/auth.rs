//! GitHub sign-in with the OAuth device flow of a GitHub App.
//!
//! The device flow and refreshing its tokens need only the (public) client ID. Tokens are kept
//! in the system keychain, never in files or in the web view. All HTTP happens here, in Rust.

use super::config::{KEYRING_ACCOUNT, KEYRING_SERVICE};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// Base URLs, swappable for tests.
#[derive(Clone)]
pub struct Endpoints {
    /// https://github.com (device and token endpoints)
    pub web: String,
    /// https://api.github.com
    pub api: String,
    /// https://uploads.github.com (release assets)
    pub uploads: String,
}

impl Default for Endpoints {
    fn default() -> Self {
        Self { web: "https://github.com".into(), api: "https://api.github.com".into(), uploads: "https://uploads.github.com".into() }
    }
}

impl Endpoints {
    /// Everything on one base URL (tests).
    #[cfg(test)]
    pub fn single(base: &str) -> Self {
        Self { web: base.into(), api: base.into(), uploads: base.into() }
    }
}

/// Errors returned to the UI; `code` maps to Polish text in src/i18n/pl.ts.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum AuthError {
    /// No connection or GitHub did not answer.
    Network { detail: String },
    /// The person declined the authorization on github.com.
    Denied,
    /// The code was not entered in time.
    Expired,
    /// Waiting was cancelled in the app.
    Cancelled,
    /// No sign-in in progress (`auth_wait` without `auth_start`).
    NoPendingLogin,
    /// Unexpected answer from GitHub.
    GitHub { status: u16, detail: String },
    /// The system keychain refused to store or read the token.
    Keychain { detail: String },
    /// Needs a signed-in GitHub account.
    NotLoggedIn,
    /// Local database or pack files could not be read.
    Storage { detail: String },
}

impl From<crate::packs::PackError> for AuthError {
    fn from(e: crate::packs::PackError) -> Self {
        AuthError::Storage { detail: format!("{e:?}") }
    }
}

fn network(e: impl std::fmt::Display) -> AuthError {
    AuthError::Network { detail: e.to_string() }
}

pub fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(20)))
        // GitHub requires a User-Agent; a generic one, no personal data.
        .user_agent("giganauka3000")
        .build()
        .into()
}

fn read_json(mut resp: ureq::http::Response<ureq::Body>) -> Result<(u16, Value), AuthError> {
    let status = resp.status().as_u16();
    let body: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
    Ok((status, body))
}

// ------------------------------------------------------------------ device flow

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCode {
    pub user_code: String,
    pub verification_uri: String,
    /// Seconds between polls.
    pub interval: u64,
    /// Seconds until the code expires.
    pub expires_in: u64,
    #[serde(skip)]
    pub device_code: String,
}

pub fn start(agent: &ureq::Agent, ep: &Endpoints, client_id: &str) -> Result<DeviceCode, AuthError> {
    let resp = agent
        .post(format!("{}/login/device/code", ep.web))
        .header("Accept", "application/json")
        .send_form([("client_id", client_id)])
        .map_err(network)?;
    let (status, v) = read_json(resp)?;
    let s = |k: &str| v[k].as_str().map(String::from);
    match (s("device_code"), s("user_code"), s("verification_uri")) {
        (Some(device_code), Some(user_code), Some(verification_uri)) if status == 200 => Ok(DeviceCode {
            user_code,
            verification_uri,
            interval: v["interval"].as_u64().unwrap_or(5),
            expires_in: v["expires_in"].as_u64().unwrap_or(900),
            device_code,
        }),
        _ => Err(AuthError::GitHub { status, detail: v["error"].as_str().unwrap_or("device_code").to_string() }),
    }
}

/// Tokens of the signed-in user. Times are unix milliseconds.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Tokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at: Option<i64>,
    pub refresh_expires_at: Option<i64>,
}

impl Tokens {
    fn from_response(v: &Value, now_ms: i64) -> Option<Self> {
        let secs = |k: &str| v[k].as_i64().map(|s| now_ms + s * 1000);
        Some(Self {
            access_token: v["access_token"].as_str()?.to_string(),
            refresh_token: v["refresh_token"].as_str().map(String::from),
            expires_at: secs("expires_in"),
            refresh_expires_at: secs("refresh_token_expires_in"),
        })
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Poll {
    Pending,
    SlowDown,
    Done(Tokens),
}

pub fn poll_once(agent: &ureq::Agent, ep: &Endpoints, client_id: &str, device_code: &str, now_ms: i64) -> Result<Poll, AuthError> {
    let resp = agent
        .post(format!("{}/login/oauth/access_token", ep.web))
        .header("Accept", "application/json")
        .send_form([
            ("client_id", client_id),
            ("device_code", device_code),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])
        .map_err(network)?;
    let (status, v) = read_json(resp)?;
    if let Some(t) = Tokens::from_response(&v, now_ms) {
        return Ok(Poll::Done(t));
    }
    match v["error"].as_str() {
        Some("authorization_pending") => Ok(Poll::Pending),
        Some("slow_down") => Ok(Poll::SlowDown),
        Some("expired_token") => Err(AuthError::Expired),
        Some("access_denied") => Err(AuthError::Denied),
        other => Err(AuthError::GitHub { status, detail: other.unwrap_or("access_token").to_string() }),
    }
}

/// Polls until the person enters the code (or it expires / is declined / is cancelled).
/// `sleep` is injected so tests do not wait.
pub fn wait(
    agent: &ureq::Agent,
    ep: &Endpoints,
    client_id: &str,
    code: &DeviceCode,
    cancel: &AtomicBool,
    now_ms: impl Fn() -> i64,
    sleep: impl Fn(Duration),
) -> Result<Tokens, AuthError> {
    let deadline = now_ms() + code.expires_in as i64 * 1000;
    let mut interval = code.interval.max(1);
    loop {
        sleep(Duration::from_secs(interval));
        if cancel.load(Ordering::Relaxed) {
            return Err(AuthError::Cancelled);
        }
        if now_ms() > deadline {
            return Err(AuthError::Expired);
        }
        match poll_once(agent, ep, client_id, &code.device_code, now_ms())? {
            Poll::Done(t) => return Ok(t),
            Poll::Pending => {}
            // GitHub asks to back off by 5 seconds.
            Poll::SlowDown => interval += 5,
        }
    }
}

/// New token pair from a refresh token (device-flow tokens need no client secret).
/// The old refresh token stops working, so the result must be stored.
pub fn refresh(agent: &ureq::Agent, ep: &Endpoints, client_id: &str, refresh_token: &str, now_ms: i64) -> Result<Tokens, AuthError> {
    let resp = agent
        .post(format!("{}/login/oauth/access_token", ep.web))
        .header("Accept", "application/json")
        .send_form([("client_id", client_id), ("grant_type", "refresh_token"), ("refresh_token", refresh_token)])
        .map_err(network)?;
    let (status, v) = read_json(resp)?;
    Tokens::from_response(&v, now_ms).ok_or_else(|| AuthError::GitHub { status, detail: v["error"].as_str().unwrap_or("refresh").to_string() })
}

// ------------------------------------------------------------------ token storage

pub trait TokenStore: Send + Sync {
    fn load(&self) -> Result<Option<Tokens>, AuthError>;
    fn save(&self, t: &Tokens) -> Result<(), AuthError>;
    fn clear(&self) -> Result<(), AuthError>;
}

/// System keychain (macOS Keychain, Windows Credential Manager). Used by release builds.
#[cfg_attr(debug_assertions, allow(dead_code))]
pub struct KeyringStore;

#[cfg_attr(debug_assertions, allow(dead_code))]
impl KeyringStore {
    fn entry() -> Result<keyring::Entry, AuthError> {
        keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT).map_err(|e| AuthError::Keychain { detail: e.to_string() })
    }
}

impl TokenStore for KeyringStore {
    fn load(&self) -> Result<Option<Tokens>, AuthError> {
        match Self::entry()?.get_password() {
            Ok(s) => Ok(serde_json::from_str(&s).ok()),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(AuthError::Keychain { detail: e.to_string() }),
        }
    }

    fn save(&self, t: &Tokens) -> Result<(), AuthError> {
        let json = serde_json::to_string(t).map_err(|e| AuthError::Keychain { detail: e.to_string() })?;
        Self::entry()?.set_password(&json).map_err(|e| AuthError::Keychain { detail: e.to_string() })
    }

    fn clear(&self) -> Result<(), AuthError> {
        match Self::entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(AuthError::Keychain { detail: e.to_string() }),
        }
    }
}

/// Reads the underlying store at most once per app run and keeps the tokens in memory;
/// writes go through only on sign-in, refresh and sign-out. Avoids repeated keychain prompts.
pub struct CachedStore {
    inner: Box<dyn TokenStore>,
    /// None = not read yet; Some(x) = what the store held (or holds after our writes).
    cached: std::sync::Mutex<Option<Option<Tokens>>>,
}

impl CachedStore {
    pub fn new(inner: Box<dyn TokenStore>) -> Self {
        Self { inner, cached: std::sync::Mutex::new(None) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Option<Tokens>>> {
        self.cached.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl TokenStore for CachedStore {
    fn load(&self) -> Result<Option<Tokens>, AuthError> {
        let mut cached = self.lock();
        if let Some(t) = cached.as_ref() {
            return Ok(t.clone());
        }
        // One attempt per run: even a refused read is remembered (as signed out),
        // so the keychain does not ask again and again.
        let result = self.inner.load();
        *cached = Some(result.as_ref().ok().cloned().flatten());
        result
    }

    fn save(&self, t: &Tokens) -> Result<(), AuthError> {
        self.inner.save(t)?;
        *self.lock() = Some(Some(t.clone()));
        Ok(())
    }

    fn clear(&self) -> Result<(), AuthError> {
        self.inner.clear()?;
        *self.lock() = Some(None);
        Ok(())
    }
}

/// Development builds only: tokens in a file in the app data directory (mode 0600),
/// so debug runs never touch the keychain. Release builds use [`KeyringStore`].
#[cfg_attr(not(debug_assertions), allow(dead_code))]
pub struct FileStore {
    path: std::path::PathBuf,
}

#[cfg_attr(not(debug_assertions), allow(dead_code))]
impl FileStore {
    pub fn new(path: std::path::PathBuf) -> Self {
        Self { path }
    }
}

#[cfg_attr(not(debug_assertions), allow(dead_code))]
fn file_err(e: impl std::fmt::Display) -> AuthError {
    AuthError::Keychain { detail: e.to_string() }
}

impl TokenStore for FileStore {
    fn load(&self) -> Result<Option<Tokens>, AuthError> {
        match std::fs::read(&self.path) {
            Ok(bytes) => Ok(serde_json::from_slice(&bytes).ok()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(file_err(e)),
        }
    }

    fn save(&self, t: &Tokens) -> Result<(), AuthError> {
        use std::io::Write;
        let json = serde_json::to_vec(t).map_err(file_err)?;
        let tmp = self.path.with_extension("json.tmp");
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts.open(&tmp).map_err(file_err)?;
        f.write_all(&json).map_err(file_err)?;
        drop(f);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600)).map_err(file_err)?;
        }
        std::fs::rename(&tmp, &self.path).map_err(file_err)
    }

    fn clear(&self) -> Result<(), AuthError> {
        match std::fs::remove_file(&self.path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(file_err(e)),
        }
    }
}

/// Refresh a minute before expiry.
const REFRESH_MARGIN_MS: i64 = 60_000;

/// A usable access token: refreshed (and stored) when it is about to expire.
/// None when nobody is signed in or the refresh token is no longer valid (sign in again).
pub fn valid_token(store: &dyn TokenStore, agent: &ureq::Agent, ep: &Endpoints, client_id: &str, now_ms: i64) -> Result<Option<String>, AuthError> {
    let Some(t) = store.load()? else { return Ok(None) };
    let fresh = t.expires_at.is_none_or(|exp| exp - REFRESH_MARGIN_MS > now_ms);
    if fresh {
        return Ok(Some(t.access_token));
    }
    let Some(rt) = t.refresh_token.as_deref().filter(|_| t.refresh_expires_at.is_none_or(|e| e > now_ms)) else {
        store.clear()?;
        return Ok(None);
    };
    match refresh(agent, ep, client_id, rt, now_ms) {
        Ok(next) => {
            store.save(&next)?;
            Ok(Some(next.access_token))
        }
        Err(AuthError::GitHub { .. }) => {
            // Refresh token rejected: the person has to sign in again.
            store.clear()?;
            Ok(None)
        }
        Err(e) => Err(e),
    }
}

// ------------------------------------------------------------------ who am I, may I write

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitHubUser {
    pub login: String,
    pub name: Option<String>,
}

fn api_get(agent: &ureq::Agent, ep: &Endpoints, token: &str, path: &str) -> Result<(u16, Value), AuthError> {
    let resp = agent
        .get(format!("{}{path}", ep.api))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .header("Authorization", format!("Bearer {token}"))
        .call()
        .map_err(network)?;
    read_json(resp)
}

pub fn user(agent: &ureq::Agent, ep: &Endpoints, token: &str) -> Result<GitHubUser, AuthError> {
    let (status, v) = api_get(agent, ep, token, "/user")?;
    match v["login"].as_str() {
        Some(login) if status == 200 => Ok(GitHubUser { login: login.to_string(), name: v["name"].as_str().map(String::from) }),
        _ => Err(AuthError::GitHub { status, detail: v["message"].as_str().unwrap_or("user").to_string() }),
    }
}

/// What the signed-in user may do in the group's repository.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Access {
    Write,
    Read,
    /// Not a member, or the GitHub App is not installed on the repository.
    None,
}

pub fn group_access(agent: &ureq::Agent, ep: &Endpoints, token: &str, owner: &str, repo: &str) -> Result<Access, AuthError> {
    let (status, v) = api_get(agent, ep, token, &format!("/repos/{owner}/{repo}"))?;
    match status {
        200 => Ok(if v["permissions"]["push"].as_bool() == Some(true) { Access::Write } else { Access::Read }),
        401 | 403 | 404 => Ok(Access::None),
        _ => Err(AuthError::GitHub { status, detail: v["message"].as_str().unwrap_or("repo").to_string() }),
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::thread;

    /// Minimal HTTP server answering requests in order with canned (status, json) replies.
    /// Returns its base URL and the request lines + bodies it received.
    pub fn fake_server(replies: Vec<(u16, &'static str)>) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        thread::spawn(move || {
            for (status, body) in replies {
                let Ok((mut stream, _)) = listener.accept() else { return };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                let mut len = 0;
                let mut auth = String::new();
                loop {
                    let mut h = String::new();
                    reader.read_line(&mut h).unwrap();
                    if h == "\r\n" || h.is_empty() {
                        break;
                    }
                    let lower = h.to_ascii_lowercase();
                    if let Some(v) = lower.strip_prefix("content-length:") {
                        len = v.trim().parse().unwrap_or(0);
                    }
                    if lower.starts_with("authorization:") {
                        auth = h.trim().to_string();
                    }
                }
                let mut buf = vec![0; len];
                reader.read_exact(&mut buf).unwrap();
                log.lock().unwrap().push(format!("{} {} {}", line.trim(), String::from_utf8_lossy(&buf), auth));
                let resp = format!(
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(resp.as_bytes()).unwrap();
            }
        });
        (base, seen)
    }

    fn ep(base: &str) -> Endpoints {
        Endpoints::single(base)
    }

    #[derive(Default)]
    pub struct MemoryStore(pub Mutex<Option<Tokens>>);

    impl TokenStore for MemoryStore {
        fn load(&self) -> Result<Option<Tokens>, AuthError> {
            Ok(self.0.lock().unwrap().clone())
        }
        fn save(&self, t: &Tokens) -> Result<(), AuthError> {
            *self.0.lock().unwrap() = Some(t.clone());
            Ok(())
        }
        fn clear(&self) -> Result<(), AuthError> {
            *self.0.lock().unwrap() = None;
            Ok(())
        }
    }

    #[test]
    fn device_flow_waits_slows_down_and_returns_tokens() {
        let (base, seen) = fake_server(vec![
            (200, r#"{"device_code":"DEV","user_code":"ABCD-1234","verification_uri":"https://github.com/login/device","interval":5,"expires_in":900}"#),
            (200, r#"{"error":"authorization_pending"}"#),
            (200, r#"{"error":"slow_down"}"#),
            (200, r#"{"access_token":"ghu_x","expires_in":28800,"refresh_token":"ghr_y","refresh_token_expires_in":15811200,"token_type":"bearer"}"#),
        ]);
        let agent = agent();
        let code = start(&agent, &ep(&base), "CID").unwrap();
        assert_eq!((code.user_code.as_str(), code.interval), ("ABCD-1234", 5));
        let waits = Mutex::new(Vec::new());
        let tokens = wait(&agent, &ep(&base), "CID", &code, &AtomicBool::new(false), || 1_000, |d| waits.lock().unwrap().push(d.as_secs())).unwrap();
        assert_eq!(tokens.access_token, "ghu_x");
        assert_eq!(tokens.refresh_token.as_deref(), Some("ghr_y"));
        assert_eq!(tokens.expires_at, Some(1_000 + 28_800_000));
        // slow_down adds 5 seconds to the interval.
        assert_eq!(*waits.lock().unwrap(), vec![5, 5, 10]);
        let log = seen.lock().unwrap();
        assert!(log[0].contains("/login/device/code") && log[0].contains("client_id=CID"), "{log:?}");
        assert!(log[3].contains("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code"), "{log:?}");
        // No client secret is ever sent.
        assert!(!log.iter().any(|l| l.contains("client_secret")));
    }

    #[test]
    fn device_flow_reports_denied_expired_and_cancelled() {
        let code = DeviceCode { user_code: "X".into(), verification_uri: "u".into(), interval: 1, expires_in: 900, device_code: "D".into() };
        let agent = agent();
        let (base, _) = fake_server(vec![(200, r#"{"error":"access_denied"}"#)]);
        assert_eq!(wait(&agent, &ep(&base), "C", &code, &AtomicBool::new(false), || 0, |_| {}), Err(AuthError::Denied));
        let (base, _) = fake_server(vec![(200, r#"{"error":"expired_token"}"#)]);
        assert_eq!(wait(&agent, &ep(&base), "C", &code, &AtomicBool::new(false), || 0, |_| {}), Err(AuthError::Expired));
        assert_eq!(wait(&agent, &ep("http://127.0.0.1:9"), "C", &code, &AtomicBool::new(true), || 0, |_| {}), Err(AuthError::Cancelled));
    }

    #[test]
    fn tokens_are_refreshed_before_expiry_and_cleared_when_refresh_fails() {
        let agent = agent();
        let store = MemoryStore::default();
        assert_eq!(valid_token(&store, &agent, &ep("http://127.0.0.1:9"), "C", 0).unwrap(), None);

        let old = Tokens { access_token: "old".into(), refresh_token: Some("r1".into()), expires_at: Some(100_000), refresh_expires_at: Some(10_000_000) };
        store.save(&old).unwrap();
        // Still fresh: no request at all.
        assert_eq!(valid_token(&store, &agent, &ep("http://127.0.0.1:9"), "C", 0).unwrap().as_deref(), Some("old"));

        let (base, seen) = fake_server(vec![(200, r#"{"access_token":"new","expires_in":28800,"refresh_token":"r2","refresh_token_expires_in":15811200}"#)]);
        assert_eq!(valid_token(&store, &agent, &ep(&base), "C", 90_000).unwrap().as_deref(), Some("new"));
        assert_eq!(store.load().unwrap().unwrap().refresh_token.as_deref(), Some("r2"));
        assert!(seen.lock().unwrap()[0].contains("grant_type=refresh_token&refresh_token=r1"));

        // A rejected refresh token signs the person out.
        store.save(&old).unwrap();
        let (base, _) = fake_server(vec![(200, r#"{"error":"bad_refresh_token"}"#)]);
        assert_eq!(valid_token(&store, &agent, &ep(&base), "C", 90_000).unwrap(), None);
        assert_eq!(store.load().unwrap(), None);
    }

    /// Counts reads of the wrapped store.
    struct CountingStore(MemoryStore, std::sync::atomic::AtomicUsize);

    impl TokenStore for CountingStore {
        fn load(&self) -> Result<Option<Tokens>, AuthError> {
            self.1.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            self.0.load()
        }
        fn save(&self, t: &Tokens) -> Result<(), AuthError> {
            self.0.save(t)
        }
        fn clear(&self) -> Result<(), AuthError> {
            self.0.clear()
        }
    }

    #[test]
    fn cached_store_reads_the_inner_store_once() {
        let inner = Arc::new(CountingStore(MemoryStore::default(), std::sync::atomic::AtomicUsize::new(0)));
        struct Shared(Arc<CountingStore>);
        impl TokenStore for Shared {
            fn load(&self) -> Result<Option<Tokens>, AuthError> {
                self.0.load()
            }
            fn save(&self, t: &Tokens) -> Result<(), AuthError> {
                self.0.save(t)
            }
            fn clear(&self) -> Result<(), AuthError> {
                self.0.clear()
            }
        }
        let store = CachedStore::new(Box::new(Shared(inner.clone())));
        let t = Tokens { access_token: "a".into(), refresh_token: None, expires_at: None, refresh_expires_at: None };
        assert_eq!(store.load().unwrap(), None);
        assert_eq!(store.load().unwrap(), None);
        store.save(&t).unwrap();
        assert_eq!(store.load().unwrap(), Some(t.clone()));
        store.clear().unwrap();
        assert_eq!(store.load().unwrap(), None);
        assert_eq!(inner.1.load(std::sync::atomic::Ordering::Relaxed), 1, "the inner store is read only once");
        assert_eq!(inner.0.load().unwrap(), None, "writes still reach the inner store");
    }

    #[test]
    fn file_store_is_private_and_round_trips() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("tokens-dev.json");
        let store = FileStore::new(path.clone());
        assert_eq!(store.load().unwrap(), None);
        let t = Tokens { access_token: "a".into(), refresh_token: Some("r".into()), expires_at: Some(1), refresh_expires_at: None };
        store.save(&t).unwrap();
        assert_eq!(FileStore::new(path.clone()).load().unwrap(), Some(t));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
        store.clear().unwrap();
        store.clear().unwrap();
        assert!(!path.exists());
    }

    #[test]
    fn user_and_group_access() {
        let agent = agent();
        let (base, seen) = fake_server(vec![
            (200, r#"{"login":"oskar","name":"Oskar"}"#),
            (200, r#"{"permissions":{"pull":true,"push":true}}"#),
            (200, r#"{"permissions":{"pull":true,"push":false}}"#),
            (404, r#"{"message":"Not Found"}"#),
        ]);
        let e = ep(&base);
        assert_eq!(user(&agent, &e, "T").unwrap(), GitHubUser { login: "oskar".into(), name: Some("Oskar".into()) });
        assert_eq!(group_access(&agent, &e, "T", "NaukaPWR", "giganauka-postepy").unwrap(), Access::Write);
        assert_eq!(group_access(&agent, &e, "T", "NaukaPWR", "giganauka-postepy").unwrap(), Access::Read);
        assert_eq!(group_access(&agent, &e, "T", "NaukaPWR", "giganauka-postepy").unwrap(), Access::None);
        let log = seen.lock().unwrap();
        assert!(log[1].starts_with("GET /repos/NaukaPWR/giganauka-postepy") && log[1].contains("Bearer T"), "{log:?}");
    }
}
