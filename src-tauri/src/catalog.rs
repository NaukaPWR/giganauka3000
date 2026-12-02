//! Pack catalog (SPEC §7, M7): `index.json` in the private repo `NaukaPWR/giganauka-paczki`,
//! `.gnpack` files as assets of GitHub Releases. Everything goes through the signed-in user's
//! token in Rust; downloads are checked (size, sha256, pack id/version) before the normal import.

use crate::packs::{self, PackError, PackStore, PackSummary};
use crate::social::auth::{AuthError, Endpoints};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

pub const FORMAT: &str = "giganauka-katalog/1";
/// Same limit as the import (unpacked size); assets on GitHub are limited to 2 GiB too.
pub const MAX_ASSET_BYTES: u64 = 2 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CatalogEntry {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub course: Option<String>,
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Bytes of the `.gnpack` asset.
    pub size: u64,
    /// Lowercase hex SHA-256 of the asset.
    pub sha256: String,
    /// Release tag, e.g. `pwr-w5-oze-v1.0.0`.
    pub release: String,
    /// Asset file name in that release.
    pub asset: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated: Option<String>,
}

/// Errors for the UI (`code` → Polish text in pl.ts).
#[derive(Debug, Serialize)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum CatalogError {
    NotLoggedIn,
    /// No read access to the catalog repository (not in the team / app not installed).
    NoAccess,
    Network { detail: String },
    /// `index.json` missing or not in our format.
    InvalidIndex { detail: String },
    /// Pack not in the catalog, or its release / asset is missing.
    NotFound { what: String },
    /// Downloaded file does not match `size` or `sha256` from the catalog.
    Checksum,
    TooLarge,
    /// The downloaded pack is not the one the catalog describes (id or version differ).
    Mismatch { detail: String },
    /// The pack itself failed the import checks.
    Pack { error: PackError },
    GitHub { status: u16, detail: String },
    Storage { detail: String },
    /// This version is already in the catalog with different content: bump the version.
    VersionExists { version: String },
    /// Publishing stopped at `step` (release / asset / index); publishing again continues from there.
    Publish { step: String, status: u16, detail: String },
}

impl From<AuthError> for CatalogError {
    fn from(e: AuthError) -> Self {
        match e {
            AuthError::NotLoggedIn => CatalogError::NotLoggedIn,
            AuthError::Network { detail } => CatalogError::Network { detail },
            AuthError::GitHub { status, detail } => CatalogError::GitHub { status, detail },
            other => CatalogError::Storage { detail: format!("{other:?}") },
        }
    }
}

impl From<std::io::Error> for CatalogError {
    fn from(e: std::io::Error) -> Self {
        CatalogError::Storage { detail: e.to_string() }
    }
}

fn net(e: impl std::fmt::Display) -> CatalogError {
    CatalogError::Network { detail: e.to_string() }
}

fn is_sha256(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_semver(s: &str) -> bool {
    let parts: Vec<&str> = s.split('.').collect();
    parts.len() == 3 && parts.iter().all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
}

/// A file name or tag without path separators or odd characters.
fn is_plain_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 200 && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// Parses `index.json`; entries that do not pass the checks are skipped, not fatal.
pub fn parse_index(v: &Value) -> Result<Vec<CatalogEntry>, CatalogError> {
    if v["format"] != FORMAT {
        return Err(CatalogError::InvalidIndex { detail: "format".into() });
    }
    let list = v["packs"].as_array().ok_or(CatalogError::InvalidIndex { detail: "packs".into() })?;
    let mut out: Vec<CatalogEntry> = Vec::new();
    for raw in list {
        let Ok(mut e) = serde_json::from_value::<CatalogEntry>(raw.clone()) else { continue };
        e.sha256 = e.sha256.to_ascii_lowercase();
        let ok = packs::is_valid_id(&e.id)
            && is_semver(&e.version)
            && is_sha256(&e.sha256)
            && e.size > 0
            && e.size <= MAX_ASSET_BYTES
            && is_plain_name(&e.release)
            && is_plain_name(&e.asset)
            && e.asset.ends_with(".gnpack")
            && !out.iter().any(|x| x.id == e.id);
        if ok {
            out.push(e);
        }
    }
    out.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(out)
}

pub struct CatalogClient<'a> {
    pub agent: &'a ureq::Agent,
    pub endpoints: &'a Endpoints,
    pub token: &'a str,
    pub owner: &'a str,
    pub repo: &'a str,
}

impl CatalogClient<'_> {
    fn api_get(&self, path: &str, accept: &str) -> Result<ureq::http::Response<ureq::Body>, CatalogError> {
        self.agent
            .get(format!("{}/repos/{}/{}{path}", self.endpoints.api, self.owner, self.repo))
            .header("Accept", accept)
            .header("X-GitHub-Api-Version", "2022-11-28")
            .header("Authorization", format!("Bearer {}", self.token))
            // Redirects are followed by hand, without the token (see `download`).
            .config()
            .max_redirects(0)
            .max_redirects_will_error(false)
            .build()
            .call()
            .map_err(net)
    }

    fn json(&self, path: &str) -> Result<(u16, Value), CatalogError> {
        let mut resp = self.api_get(path, "application/vnd.github+json")?;
        let status = resp.status().as_u16();
        let v: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
        Ok((status, v))
    }

    pub fn index(&self) -> Result<Vec<CatalogEntry>, CatalogError> {
        let (status, v) = self.json("/contents/index.json")?;
        match status {
            200 => {}
            401 | 403 => return Err(CatalogError::NoAccess),
            // The repository is invisible without access; an empty repo has no index yet.
            404 => {
                let (repo_status, _) = self.json("")?;
                return if repo_status == 200 { Ok(Vec::new()) } else { Err(CatalogError::NoAccess) };
            }
            s => return Err(CatalogError::GitHub { status: s, detail: v["message"].as_str().unwrap_or("index").into() }),
        }
        let raw: String = v["content"].as_str().unwrap_or("").chars().filter(|c| !c.is_whitespace()).collect();
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(raw)
            .map_err(|e| CatalogError::InvalidIndex { detail: e.to_string() })?;
        let index: Value = serde_json::from_slice(&bytes).map_err(|e| CatalogError::InvalidIndex { detail: e.to_string() })?;
        parse_index(&index)
    }

    /// Asset id of `entry.asset` in the release tagged `entry.release`.
    fn asset_id(&self, entry: &CatalogEntry) -> Result<u64, CatalogError> {
        let (status, v) = self.json(&format!("/releases/tags/{}", entry.release))?;
        if status == 404 {
            return Err(CatalogError::NotFound { what: entry.release.clone() });
        }
        if status != 200 {
            return Err(CatalogError::GitHub { status, detail: v["message"].as_str().unwrap_or("release").into() });
        }
        v["assets"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|a| a["name"] == entry.asset.as_str())
            .and_then(|a| a["id"].as_u64())
            .ok_or_else(|| CatalogError::NotFound { what: entry.asset.clone() })
    }

    /// Downloads the asset to `dest`, checking size and SHA-256 on the fly. GitHub answers with a
    /// redirect to a signed storage URL; that second request is made **without** the token.
    pub fn download(&self, entry: &CatalogEntry, dest: &Path, progress: &dyn Fn(u64, u64)) -> Result<(), CatalogError> {
        let id = self.asset_id(entry)?;
        let first = self.api_get(&format!("/releases/assets/{id}"), "application/octet-stream")?;
        let resp = match first.status().as_u16() {
            200 => first,
            301 | 302 | 303 | 307 | 308 => {
                let location = first
                    .headers()
                    .get("location")
                    .and_then(|l| l.to_str().ok())
                    .ok_or_else(|| CatalogError::GitHub { status: 302, detail: "location".into() })?
                    .to_string();
                let second = self
                    .agent
                    .get(&location)
                    .header("Accept", "application/octet-stream")
                    .call()
                    .map_err(net)?;
                if second.status().as_u16() != 200 {
                    return Err(CatalogError::GitHub { status: second.status().as_u16(), detail: "asset".into() });
                }
                second
            }
            404 => return Err(CatalogError::NotFound { what: entry.asset.clone() }),
            s => return Err(CatalogError::GitHub { status: s, detail: "asset".into() }),
        };

        let expected = entry.size;
        let mut reader = resp.into_body().into_with_config().limit(expected + 1).reader();
        let mut out = File::create(dest)?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; 64 * 1024];
        let mut received: u64 = 0;
        let mut last_report = 0;
        loop {
            let n = match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => n,
                // The body limit trips when the server sends more than the catalog promised.
                Err(_) if received >= expected => return Err(CatalogError::TooLarge),
                Err(e) => return Err(net(e)),
            };
            received += n as u64;
            if received > expected {
                return Err(CatalogError::TooLarge);
            }
            hasher.update(&buf[..n]);
            out.write_all(&buf[..n])?;
            if received - last_report >= 256 * 1024 || received == expected {
                progress(received, expected);
                last_report = received;
            }
        }
        out.flush()?;
        let digest: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if received != expected || digest != entry.sha256 {
            return Err(CatalogError::Checksum);
        }
        Ok(())
    }
}

// ------------------------------------------------------------------ publishing (owners only)

fn publish_err(step: &str, status: u16, v: &Value) -> CatalogError {
    CatalogError::Publish { step: step.into(), status, detail: v["message"].as_str().unwrap_or("").into() }
}

/// SHA-256 (hex) and size of a file, read in chunks.
pub fn file_digest(path: &Path) -> std::io::Result<(String, u64)> {
    let mut f = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    let mut size = 0u64;
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        size += n as u64;
        hasher.update(&buf[..n]);
    }
    Ok((hasher.finalize().iter().map(|b| format!("{b:02x}")).collect(), size))
}

impl CatalogClient<'_> {
    fn send(&self, method: &str, url: &str, content_type: &str, body: Vec<u8>) -> Result<(u16, Value), CatalogError> {
        let auth = format!("Bearer {}", self.token);
        let req = match method {
            "POST" => self.agent.post(url),
            "PUT" => self.agent.put(url),
            _ => self.agent.delete(url).force_send_body(),
        };
        let mut resp = req
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .header("Authorization", &auth)
            .header("Content-Type", content_type)
            .send(&body[..])
            .map_err(net)?;
        let status = resp.status().as_u16();
        let v: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
        Ok((status, v))
    }

    fn repo_url(&self, path: &str) -> String {
        format!("{}/repos/{}/{}{path}", self.endpoints.api, self.owner, self.repo)
    }

    /// Publishes `file` as `entry`: release `entry.release` (created if missing), asset
    /// `entry.asset` (uploaded unless an identical one is there) and the entry in `index.json`.
    /// Safe to run again after a failure: finished steps are skipped.
    pub fn publish(&self, file: &Path, entry: &CatalogEntry, release_name: &str) -> Result<(), CatalogError> {
        // 1. Release.
        let (status, mut release) = self.json(&format!("/releases/tags/{}", entry.release))?;
        if status == 404 {
            let body = serde_json::json!({
                "tag_name": entry.release, "name": release_name,
                "body": format!("{} {}", entry.title, entry.version), "draft": false, "prerelease": false,
            });
            let (st, v) = self.send("POST", &self.repo_url("/releases"), "application/json", body.to_string().into_bytes())?;
            if st != 201 {
                return Err(publish_err("release", st, &v));
            }
            release = v;
        } else if status != 200 {
            return Err(publish_err("release", status, &release));
        }
        let release_id = release["id"].as_u64().ok_or_else(|| publish_err("release", status, &release))?;

        // 2. Asset.
        let existing = release["assets"].as_array().into_iter().flatten().find(|a| a["name"] == entry.asset.as_str()).cloned();
        let mut upload = true;
        if let Some(a) = existing {
            let uploaded = a["state"] == "uploaded";
            let digest = a["digest"].as_str().map(|d| d.trim_start_matches("sha256:").to_ascii_lowercase());
            let same = match &digest {
                Some(d) => *d == entry.sha256,
                None => a["size"].as_u64() == Some(entry.size),
            };
            if uploaded && same {
                upload = false;
            } else if uploaded {
                return Err(CatalogError::VersionExists { version: entry.version.clone() });
            } else if let Some(id) = a["id"].as_u64() {
                // A broken earlier upload: remove it and upload again.
                let (st, v) = self.send("DELETE", &self.repo_url(&format!("/releases/assets/{id}")), "application/json", Vec::new())?;
                if st != 204 && st != 404 {
                    return Err(publish_err("asset", st, &v));
                }
            }
        }
        if upload {
            let bytes = fs::read(file)?;
            let url = format!("{}/repos/{}/{}/releases/{release_id}/assets?name={}", self.endpoints.uploads, self.owner, self.repo, entry.asset);
            let (st, v) = self.send("POST", &url, "application/octet-stream", bytes)?;
            if st != 201 {
                return Err(publish_err("asset", st, &v));
            }
        }

        // 3. index.json: replace this pack's entry or add it.
        let new_entry = serde_json::to_value(entry).map_err(|e| CatalogError::Storage { detail: e.to_string() })?;
        self.update_index(&format!("Publish {} {}", entry.id, entry.version), |packs| {
            match packs.iter_mut().find(|p| p["id"] == entry.id.as_str()) {
                Some(p) => *p = new_entry.clone(),
                None => packs.push(new_entry.clone()),
            }
            true
        })
    }

    /// Read-modify-write of `index.json` through the Contents API, with one retry when someone
    /// else changed it in the meantime. `change` returns false when there is nothing to write.
    fn update_index(&self, message: &str, mut change: impl FnMut(&mut Vec<Value>) -> bool) -> Result<(), CatalogError> {
        for attempt in 0..2 {
            let (st, current) = self.json("/contents/index.json")?;
            let (sha, mut index) = match st {
                200 => {
                    let raw: String = current["content"].as_str().unwrap_or("").chars().filter(|c| !c.is_whitespace()).collect();
                    let bytes = base64::engine::general_purpose::STANDARD.decode(raw).map_err(|e| CatalogError::InvalidIndex { detail: e.to_string() })?;
                    let v: Value = serde_json::from_slice(&bytes).map_err(|e| CatalogError::InvalidIndex { detail: e.to_string() })?;
                    (current["sha"].as_str().map(String::from), v)
                }
                404 => (None, serde_json::json!({ "format": FORMAT, "packs": [] })),
                _ => return Err(publish_err("index", st, &current)),
            };
            if index["format"] != FORMAT {
                return Err(CatalogError::InvalidIndex { detail: "format".into() });
            }
            let packs = index["packs"].as_array_mut().ok_or(CatalogError::InvalidIndex { detail: "packs".into() })?;
            if !change(packs) {
                return Ok(());
            }
            let text = serde_json::to_string_pretty(&index).map_err(|e| CatalogError::Storage { detail: e.to_string() })? + "\n";
            let mut body = serde_json::json!({
                "message": message,
                "content": base64::engine::general_purpose::STANDARD.encode(text),
            });
            if let Some(sha) = sha {
                body["sha"] = Value::String(sha);
            }
            let (st, v) = self.send("PUT", &self.repo_url("/contents/index.json"), "application/json", body.to_string().into_bytes())?;
            match st {
                200 | 201 => return Ok(()),
                409 | 422 if attempt == 0 => continue,
                _ => return Err(publish_err("index", st, &v)),
            }
        }
        Err(CatalogError::Publish { step: "index".into(), status: 409, detail: "conflict".into() })
    }

    /// Takes pack `id` out of the catalog: its `index.json` entry first (so nobody is offered
    /// files that are gone), then every release of the pack (all versions) and their tags.
    /// Safe to run again after a failure: what is already gone is skipped.
    pub fn withdraw(&self, id: &str) -> Result<(), CatalogError> {
        self.update_index(&format!("Withdraw {id}"), |packs| {
            let before = packs.len();
            packs.retain(|p| p["id"] != id);
            packs.len() != before
        })?;

        let mut releases = Vec::new();
        for page in 1.. {
            let (st, v) = self.json(&format!("/releases?per_page=100&page={page}"))?;
            if st != 200 {
                return Err(publish_err("release", st, &v));
            }
            let list = v.as_array().cloned().unwrap_or_default();
            for r in &list {
                if let (Some(tag), Some(rid)) = (r["tag_name"].as_str(), r["id"].as_u64()) {
                    if is_release_of(tag, id) {
                        releases.push((rid, tag.to_string()));
                    }
                }
            }
            if list.len() < 100 {
                break;
            }
        }
        for (rid, tag) in releases {
            let (st, v) = self.send("DELETE", &self.repo_url(&format!("/releases/{rid}")), "application/json", Vec::new())?;
            if st != 204 && st != 404 {
                return Err(publish_err("release", st, &v));
            }
            // Deleting a release keeps its git tag; remove it too so the version can be reused.
            let (st, v) = self.send("DELETE", &self.repo_url(&format!("/git/refs/tags/{tag}")), "application/json", Vec::new())?;
            if st != 204 && st != 404 && st != 422 {
                return Err(publish_err("tag", st, &v));
            }
        }
        Ok(())
    }
}

/// True for release tags of pack `id` (`<id>-v<x.y.z>`), not of a pack whose id merely starts the same.
fn is_release_of(tag: &str, id: &str) -> bool {
    tag.strip_prefix(id).and_then(|rest| rest.strip_prefix("-v")).is_some_and(is_semver)
}

/// Download → verify → check id/version inside → import. The temporary file is always removed.
pub fn install(client: &CatalogClient, store: &PackStore, entry: &CatalogEntry, tmp_dir: &Path, progress: &dyn Fn(u64, u64)) -> Result<PackSummary, CatalogError> {
    fs::create_dir_all(tmp_dir)?;
    let tmp: PathBuf = tmp_dir.join(format!("{}-{}.gnpack.part", entry.id, packs::unique_suffix()));
    let result = (|| {
        client.download(entry, &tmp, progress)?;
        let (_, _, pack) = packs::open_archive(&tmp).map_err(|error| CatalogError::Pack { error })?;
        let id = pack["meta"]["id"].as_str().unwrap_or_default();
        let version = pack["meta"]["version"].as_str().unwrap_or_default();
        if id != entry.id || version != entry.version {
            return Err(CatalogError::Mismatch { detail: format!("{id} {version}") });
        }
        store.import(&tmp).map_err(|error| CatalogError::Pack { error })
    })();
    let _ = fs::remove_file(&tmp);
    result
}

/// Last catalog seen, for listing without network.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCache {
    pub fetched_at: i64,
    pub packs: Vec<CatalogEntry>,
}

impl CatalogCache {
    pub fn load(path: &Path) -> Self {
        fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec(self).map_err(std::io::Error::other)?)?;
        fs::rename(tmp, path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::social::auth::{agent, tests::fake_server};
    use serde_json::json;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::thread;

    fn demo_bytes() -> Vec<u8> {
        fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("examples/demo-elektrotechnika.gnpack")).unwrap()
    }

    fn sha(bytes: &[u8]) -> String {
        Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
    }

    fn entry(bytes: &[u8]) -> CatalogEntry {
        CatalogEntry {
            id: "demo-elektrotechnika".into(),
            title: "Demo".into(),
            course: None,
            version: "1.0.1".into(),
            description: None,
            size: bytes.len() as u64,
            sha256: sha(bytes),
            release: "demo-elektrotechnika-v1.0.1".into(),
            asset: "demo-elektrotechnika-1.0.1.gnpack".into(),
            updated: None,
        }
    }

    /// Two servers: the API (release lookup + redirecting asset endpoint) and the "storage" host
    /// that serves the bytes and records whether an Authorization header reached it.
    fn servers(body: Vec<u8>) -> (String, Arc<Mutex<Vec<String>>>, Arc<Mutex<bool>>) {
        let storage = TcpListener::bind("127.0.0.1:0").unwrap();
        let storage_url = format!("http://{}/signed/blob?sig=x", storage.local_addr().unwrap());
        let saw_auth = Arc::new(Mutex::new(false));
        let flag = saw_auth.clone();
        thread::spawn(move || {
            let (mut s, _) = storage.accept().unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            loop {
                let mut h = String::new();
                r.read_line(&mut h).unwrap();
                if h.to_ascii_lowercase().starts_with("authorization:") {
                    *flag.lock().unwrap() = true;
                }
                if h == "\r\n" || h.is_empty() {
                    break;
                }
            }
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
            s.write_all(head.as_bytes()).unwrap();
            s.write_all(&body).unwrap();
        });
        let release = json!({ "assets": [{ "name": "inne.gnpack", "id": 1 }, { "name": "demo-elektrotechnika-1.0.1.gnpack", "id": 42 }] }).to_string();
        let redirect = format!("REDIRECT {storage_url}");
        let (api, seen) = fake_server_with_redirect(vec![(200, release), (302, redirect)]);
        (api, seen, saw_auth)
    }

    /// Like `fake_server`, but a body starting with "REDIRECT " becomes a Location header.
    fn fake_server_with_redirect(replies: Vec<(u16, String)>) -> (String, Arc<Mutex<Vec<String>>>) {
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
                let mut headers = String::new();
                loop {
                    let mut h = String::new();
                    reader.read_line(&mut h).unwrap();
                    if h == "\r\n" || h.is_empty() {
                        break;
                    }
                    headers.push_str(&h.to_ascii_lowercase());
                }
                log.lock().unwrap().push(format!("{} | {}", line.trim(), headers.replace("\r\n", "; ")));
                let resp = match body.strip_prefix("REDIRECT ") {
                    Some(loc) => format!("HTTP/1.1 {status} Found\r\nLocation: {loc}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"),
                    None => format!("HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()),
                };
                stream.write_all(resp.as_bytes()).unwrap();
            }
        });
        (base, seen)
    }

    fn client<'a>(ag: &'a ureq::Agent, ep: &'a Endpoints) -> CatalogClient<'a> {
        CatalogClient { agent: ag, endpoints: ep, token: "SECRET-TOKEN", owner: "NaukaPWR", repo: "giganauka-paczki" }
    }

    fn leak(s: String) -> &'static str {
        Box::leak(s.into_boxed_str())
    }

    fn pack_file(dir: &Path) -> (PathBuf, CatalogEntry) {
        let bytes = demo_bytes();
        let path = dir.join("demo.gnpack");
        fs::write(&path, &bytes).unwrap();
        (path, entry(&bytes))
    }

    #[test]
    fn publish_creates_release_uploads_asset_and_updates_index() {
        let tmp = tempfile::tempdir().unwrap();
        let (file, e) = pack_file(tmp.path());
        let other = json!({ "id": "pwr-w5-oze", "title": "OZE", "version": "1.0.0" });
        let idx = base64::engine::general_purpose::STANDARD.encode(json!({ "format": FORMAT, "packs": [other] }).to_string());
        let (base, seen) = fake_server(vec![
            (404, r#"{"message":"Not Found"}"#),
            (201, r#"{"id":7,"assets":[]}"#),
            (201, r#"{"id":9}"#),
            (200, leak(json!({ "sha": "i1", "content": idx }).to_string())),
            (200, r#"{}"#),
        ]);
        let ag = agent();
        let ep = Endpoints::single(&base);
        client(&ag, &ep).publish(&file, &e, "Demo 1.0.1").unwrap();
        let log = seen.lock().unwrap();
        assert!(log[1].starts_with("POST /repos/NaukaPWR/giganauka-paczki/releases ") && log[1].contains("\"tag_name\":\"demo-elektrotechnika-v1.0.1\""), "{}", log[1]);
        assert!(log[2].starts_with("POST /repos/NaukaPWR/giganauka-paczki/releases/7/assets?name=demo-elektrotechnika-1.0.1.gnpack"), "{}", &log[2][..120]);
        let put = &log[4];
        assert!(put.starts_with("PUT /repos/NaukaPWR/giganauka-paczki/contents/index.json") && put.contains("\"sha\":\"i1\""));
        let content = put.split("\"content\":\"").nth(1).unwrap().split('"').next().unwrap();
        let new_index: Value = serde_json::from_slice(&base64::engine::general_purpose::STANDARD.decode(content).unwrap()).unwrap();
        let ids: Vec<&str> = new_index["packs"].as_array().unwrap().iter().map(|p| p["id"].as_str().unwrap()).collect();
        assert_eq!(ids, vec!["pwr-w5-oze", "demo-elektrotechnika"]);
        assert_eq!(new_index["packs"][1]["sha256"], e.sha256.as_str());
    }

    #[test]
    fn publish_again_skips_finished_steps_and_refuses_changed_content() {
        let tmp = tempfile::tempdir().unwrap();
        let (file, e) = pack_file(tmp.path());
        let ag = agent();

        // Release and identical asset already there: only the index is written.
        let done = json!({ "id": 7, "assets": [{ "name": e.asset, "id": 9, "state": "uploaded", "digest": format!("sha256:{}", e.sha256) }] });
        let (base, seen) = fake_server(vec![(200, leak(done.to_string())), (404, r#"{}"#), (201, r#"{}"#)]);
        let ep = Endpoints::single(&base);
        client(&ag, &ep).publish(&file, &e, "Demo").unwrap();
        let log = seen.lock().unwrap();
        assert_eq!(log.len(), 3, "{log:?}");
        assert!(log[2].starts_with("PUT /repos/NaukaPWR/giganauka-paczki/contents/index.json") && !log[2].contains("\"sha\""));
        drop(log);

        // Same version, different content → refuse.
        let changed = json!({ "id": 7, "assets": [{ "name": e.asset, "id": 9, "state": "uploaded", "digest": "sha256:00" }] });
        let (base, _) = fake_server(vec![(200, leak(changed.to_string()))]);
        let ep = Endpoints::single(&base);
        assert!(matches!(client(&ag, &ep).publish(&file, &e, "Demo"), Err(CatalogError::VersionExists { .. })));

        // A broken earlier upload is deleted and uploaded again.
        let partial = json!({ "id": 7, "assets": [{ "name": e.asset, "id": 9, "state": "new" }] });
        let (base, seen) = fake_server(vec![(200, leak(partial.to_string())), (204, ""), (201, r#"{}"#), (404, r#"{}"#), (201, r#"{}"#)]);
        let ep = Endpoints::single(&base);
        client(&ag, &ep).publish(&file, &e, "Demo").unwrap();
        let log = seen.lock().unwrap();
        assert!(log[1].starts_with("DELETE /repos/NaukaPWR/giganauka-paczki/releases/assets/9"));
        assert!(log[2].starts_with("POST /repos/NaukaPWR/giganauka-paczki/releases/7/assets"));
    }

    #[test]
    fn withdraw_removes_the_entry_then_every_release_and_tag_of_the_pack() {
        let demo = json!({ "id": "demo-elektrotechnika", "title": "Demo", "version": "1.0.1" });
        let other = json!({ "id": "pwr-w5-oze", "title": "OZE", "version": "1.0.0" });
        let idx = base64::engine::general_purpose::STANDARD.encode(json!({ "format": FORMAT, "packs": [demo, other] }).to_string());
        let releases = json!([
            { "id": 1, "tag_name": "demo-elektrotechnika-v1.0.0" },
            { "id": 2, "tag_name": "demo-elektrotechnika-extra-v1.0.0" },
            { "id": 3, "tag_name": "pwr-w5-oze-v1.0.0" },
            { "id": 4, "tag_name": "demo-elektrotechnika-v1.0.1" },
        ]);
        let (base, seen) = fake_server(vec![
            (200, leak(json!({ "sha": "i1", "content": idx }).to_string())),
            (200, r#"{}"#),
            (200, leak(releases.to_string())),
            (204, ""),
            (204, ""),
            (404, r#"{"message":"Not Found"}"#),
            (422, r#"{"message":"Reference does not exist"}"#),
        ]);
        let ag = agent();
        let ep = Endpoints::single(&base);
        client(&ag, &ep).withdraw("demo-elektrotechnika").unwrap();
        let log = seen.lock().unwrap();
        assert_eq!(log.len(), 7, "{log:?}");
        let put = &log[1];
        assert!(put.starts_with("PUT /repos/NaukaPWR/giganauka-paczki/contents/index.json") && put.contains("\"sha\":\"i1\""));
        let content = put.split("\"content\":\"").nth(1).unwrap().split('"').next().unwrap();
        let new_index: Value = serde_json::from_slice(&base64::engine::general_purpose::STANDARD.decode(content).unwrap()).unwrap();
        assert_eq!(new_index["packs"].as_array().unwrap().len(), 1);
        assert_eq!(new_index["packs"][0]["id"], "pwr-w5-oze");
        assert!(log[2].starts_with("GET /repos/NaukaPWR/giganauka-paczki/releases?per_page=100&page=1"));
        assert!(log[3].starts_with("DELETE /repos/NaukaPWR/giganauka-paczki/releases/1 "));
        assert!(log[4].starts_with("DELETE /repos/NaukaPWR/giganauka-paczki/git/refs/tags/demo-elektrotechnika-v1.0.0 "));
        assert!(log[5].starts_with("DELETE /repos/NaukaPWR/giganauka-paczki/releases/4 "));
        assert!(log[6].starts_with("DELETE /repos/NaukaPWR/giganauka-paczki/git/refs/tags/demo-elektrotechnika-v1.0.1 "));
        drop(log);

        // Running it again after everything is gone writes nothing.
        let idx = base64::engine::general_purpose::STANDARD.encode(json!({ "format": FORMAT, "packs": [other] }).to_string());
        let (base, seen) = fake_server(vec![(200, leak(json!({ "sha": "i2", "content": idx }).to_string())), (200, "[]")]);
        let ep = Endpoints::single(&base);
        client(&ag, &ep).withdraw("demo-elektrotechnika").unwrap();
        assert_eq!(seen.lock().unwrap().len(), 2);
    }

    #[test]
    fn release_tags_belong_only_to_their_own_pack() {
        assert!(is_release_of("oze-v1.2.3", "oze"));
        assert!(!is_release_of("oze-extra-v1.0.0", "oze"));
        assert!(!is_release_of("oze-v2-v1.0.0", "oze"));
        assert!(!is_release_of("oze-v1.0", "oze"));
        assert!(!is_release_of("v0.1.0", "oze"));
    }

    #[test]
    fn index_entries_are_checked_one_by_one() {
        let good = json!({ "id": "pwr-w5-oze", "title": "OZE", "version": "1.0.0", "size": 10, "sha256": "A".repeat(64),
                           "release": "pwr-w5-oze-v1.0.0", "asset": "pwr-w5-oze-1.0.0.gnpack" });
        let mut bad_sha = good.clone();
        bad_sha["id"] = json!("inna");
        bad_sha["sha256"] = json!("xyz");
        let mut evil_name = good.clone();
        evil_name["id"] = json!("zla");
        evil_name["asset"] = json!("../../etc/passwd.gnpack");
        let mut dup = good.clone();
        dup["title"] = json!("Duplikat");
        let idx = json!({ "format": FORMAT, "packs": [good, bad_sha, evil_name, dup, { "id": 5 }] });
        let list = parse_index(&idx).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!((list[0].id.as_str(), list[0].sha256.as_str()), ("pwr-w5-oze", "a".repeat(64).as_str()));
        assert!(matches!(parse_index(&json!({ "format": "inny", "packs": [] })), Err(CatalogError::InvalidIndex { .. })));
    }

    #[test]
    fn index_is_read_through_the_contents_api() {
        let idx = json!({ "format": FORMAT, "packs": [] }).to_string();
        let content = base64::engine::general_purpose::STANDARD.encode(idx);
        let body: &'static str = Box::leak(json!({ "content": content }).to_string().into_boxed_str());
        let (base, seen) = fake_server(vec![(200, body), (404, r#"{}"#), (200, r#"{}"#), (404, r#"{}"#), (404, r#"{}"#)]);
        let ag = agent();
        let ep = Endpoints::single(&base);
        let c = client(&ag, &ep);
        assert!(c.index().unwrap().is_empty());
        // No index.json yet but the repo is visible → empty catalog.
        assert!(c.index().unwrap().is_empty());
        // Repo invisible → no access.
        assert!(matches!(c.index(), Err(CatalogError::NoAccess)));
        assert!(seen.lock().unwrap()[0].starts_with("GET /repos/NaukaPWR/giganauka-paczki/contents/index.json"));
    }

    #[test]
    fn download_verifies_and_never_sends_the_token_to_storage() {
        let bytes = demo_bytes();
        let (api, seen, saw_auth) = servers(bytes.clone());
        let ag = agent();
        let ep = Endpoints::single(&api);
        let tmp = tempfile::tempdir().unwrap();
        let store = PackStore::new(tmp.path().join("packs")).unwrap();
        let reports = Mutex::new(Vec::new());
        let summary = install(&client(&ag, &ep), &store, &entry(&bytes), &tmp.path().join("dl"), &|r, t| reports.lock().unwrap().push((r, t))).unwrap();
        assert_eq!(summary.id, "demo-elektrotechnika");
        assert!(!*saw_auth.lock().unwrap(), "the token must not reach the storage host");
        let log = seen.lock().unwrap();
        assert!(log[0].starts_with("GET /repos/NaukaPWR/giganauka-paczki/releases/tags/demo-elektrotechnika-v1.0.1"), "{log:?}");
        assert!(log[1].starts_with("GET /repos/NaukaPWR/giganauka-paczki/releases/assets/42") && log[1].contains("accept: application/octet-stream"), "{log:?}");
        assert_eq!(reports.lock().unwrap().last(), Some(&(bytes.len() as u64, bytes.len() as u64)));
        // The temporary file is gone.
        assert_eq!(fs::read_dir(tmp.path().join("dl")).unwrap().count(), 0);
    }

    #[test]
    fn wrong_checksum_size_or_pack_is_refused_and_nothing_installed() {
        let bytes = demo_bytes();
        let tmp = tempfile::tempdir().unwrap();
        let store = PackStore::new(tmp.path().join("packs")).unwrap();
        let ag = agent();

        let mut bad = entry(&bytes);
        bad.sha256 = "0".repeat(64);
        let (api, _, _) = servers(bytes.clone());
        let ep = Endpoints::single(&api);
        assert!(matches!(install(&client(&ag, &ep), &store, &bad, tmp.path(), &|_, _| {}), Err(CatalogError::Checksum)));

        let mut small = entry(&bytes);
        small.size = 100;
        let (api, _, _) = servers(bytes.clone());
        let ep = Endpoints::single(&api);
        assert!(matches!(install(&client(&ag, &ep), &store, &small, tmp.path(), &|_, _| {}), Err(CatalogError::TooLarge)));

        let mut other = entry(&bytes);
        other.version = "9.9.9".into();
        let (api, _, _) = servers(bytes.clone());
        let ep = Endpoints::single(&api);
        assert!(matches!(install(&client(&ag, &ep), &store, &other, tmp.path(), &|_, _| {}), Err(CatalogError::Mismatch { .. })));

        assert!(store.list().unwrap().is_empty());
    }
}
