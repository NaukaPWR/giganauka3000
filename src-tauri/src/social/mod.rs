//! Friends: sign-in with GitHub and (later steps) shared progress summaries.
pub mod auth;
pub mod backend;
pub mod config;
pub mod summary;

use auth::{Access, AuthError, DeviceCode, Endpoints, GitHubUser, TokenStore};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// Sign-in state shared by the commands.
pub struct Social {
    pub agent: ureq::Agent,
    pub endpoints: Endpoints,
    pub store: Box<dyn TokenStore>,
    pending: Mutex<Option<DeviceCode>>,
    cancel: AtomicBool,
    /// Held while a sync talks to GitHub, so two syncs never overlap.
    pub syncing: Mutex<()>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SocialStatus {
    /// `owner/repo` of the group's progress repository.
    pub group: String,
    pub logged_in: bool,
    pub user: Option<GitHubUser>,
    pub access: Option<Access>,
    /// Signed in, but GitHub could not be reached right now.
    pub offline: bool,
}

impl Social {
    /// `store` is wrapped so the underlying keychain (or dev file) is read once per run.
    pub fn new(store: Box<dyn TokenStore>) -> Self {
        Self {
            agent: auth::agent(),
            endpoints: Endpoints::default(),
            store: Box::new(auth::CachedStore::new(store)),
            pending: Mutex::new(None),
            cancel: AtomicBool::new(false),
            syncing: Mutex::new(()),
        }
    }
}

impl Social {
    fn group_name() -> String {
        let g = config::default_group();
        format!("{}/{}", g.owner, g.repo)
    }

    pub fn status(&self) -> Result<SocialStatus, AuthError> {
        let offline = |logged_in| SocialStatus { group: Self::group_name(), logged_in, user: None, access: None, offline: true };
        let token = match auth::valid_token(self.store.as_ref(), &self.agent, &self.endpoints, config::GITHUB_CLIENT_ID, now_ms()) {
            Ok(t) => t,
            Err(AuthError::Network { .. }) => return Ok(offline(true)),
            Err(e) => return Err(e),
        };
        let Some(token) = token else {
            return Ok(SocialStatus { group: Self::group_name(), logged_in: false, user: None, access: None, offline: false });
        };
        let g = config::default_group();
        let result = auth::user(&self.agent, &self.endpoints, &token)
            .and_then(|u| Ok((u, auth::group_access(&self.agent, &self.endpoints, &token, g.owner, g.repo)?)));
        match result {
            Ok((user, access)) => Ok(SocialStatus { group: Self::group_name(), logged_in: true, user: Some(user), access: Some(access), offline: false }),
            Err(AuthError::Network { .. }) => Ok(offline(true)),
            Err(e) => Err(e),
        }
    }

    pub fn start_login(&self) -> Result<DeviceCode, AuthError> {
        let code = auth::start(&self.agent, &self.endpoints, config::GITHUB_CLIENT_ID)?;
        self.cancel.store(false, Ordering::Relaxed);
        *self.pending.lock().unwrap_or_else(|e| e.into_inner()) = Some(code.clone());
        Ok(code)
    }

    /// Blocks until the code is entered on github.com; stores the tokens in the keychain.
    pub fn finish_login(&self) -> Result<SocialStatus, AuthError> {
        let code = self.pending.lock().unwrap_or_else(|e| e.into_inner()).take().ok_or(AuthError::NoPendingLogin)?;
        let tokens = auth::wait(&self.agent, &self.endpoints, config::GITHUB_CLIENT_ID, &code, &self.cancel, now_ms, std::thread::sleep)?;
        self.store.save(&tokens)?;
        self.status()
    }

    pub fn cancel_login(&self) {
        self.cancel.store(true, Ordering::Relaxed);
    }

    /// A valid access token, or `NotLoggedIn`.
    pub fn token(&self) -> Result<String, AuthError> {
        auth::valid_token(self.store.as_ref(), &self.agent, &self.endpoints, config::GITHUB_CLIENT_ID, now_ms())?.ok_or(AuthError::NotLoggedIn)
    }

    pub fn backend<'a>(&'a self, token: &'a str) -> backend::GitHubRepoBackend<'a> {
        let g = config::default_group();
        backend::GitHubRepoBackend { agent: &self.agent, endpoints: &self.endpoints, token, owner: g.owner, repo: g.repo }
    }

    /// Forgets the tokens on this computer (the authorization can be revoked on github.com).
    pub fn logout(&self) -> Result<(), AuthError> {
        self.store.clear()
    }
}
