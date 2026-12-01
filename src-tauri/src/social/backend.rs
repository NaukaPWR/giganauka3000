//! Where shared summaries live. `SocialBackend` hides the storage (SPEC §5a) so a server with
//! "everyone writes only their own row" rules can replace the GitHub repository later.

use super::auth::{AuthError, Endpoints};
use super::summary::{Summary, FORMAT};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const DIR: &str = "uzytkownicy";

/// One friend's file as read from the group (validated and trimmed).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FriendSummary {
    pub login: String,
    pub name: String,
    pub updated: String,
    pub level: u32,
    pub xp_total: u64,
    pub xp_week: u64,
    pub week_start: String,
    pub streak: u32,
    pub best_streak: u32,
    pub badges: Vec<String>,
    /// pack id → mastered 0–1
    pub packs: BTreeMap<String, f64>,
    pub recent: Vec<(String, String)>,
}

/// Limits so one odd file cannot flood the screen.
const MAX_NAME: usize = 40;
const MAX_TEXT: usize = 120;
const MAX_PACKS: usize = 50;
const MAX_RECENT: usize = 5;
const MAX_BADGES: usize = 20;

fn short(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

/// Reads a shared file; None when it is not our format or claims another login than its file name.
pub fn parse_friend(file_login: &str, v: &Value) -> Option<FriendSummary> {
    if v["format"] != FORMAT || v["login"].as_str()? != file_login {
        return None;
    }
    let num = |p: &Value| p.as_u64().unwrap_or(0);
    let s = |p: &Value| p.as_str().unwrap_or("").to_string();
    Some(FriendSummary {
        login: file_login.to_string(),
        name: short(v["name"].as_str().filter(|n| !n.trim().is_empty()).unwrap_or(file_login), MAX_NAME),
        updated: short(&s(&v["updated"]), 32),
        level: u32::try_from(num(&v["level"])).unwrap_or(0),
        xp_total: num(&v["xp"]["total"]),
        xp_week: num(&v["xp"]["week"]),
        week_start: short(&s(&v["xp"]["weekStart"]), 10),
        streak: u32::try_from(num(&v["streak"]["current"])).unwrap_or(0),
        best_streak: u32::try_from(num(&v["streak"]["best"])).unwrap_or(0),
        badges: v["badges"].as_array().into_iter().flatten().filter_map(Value::as_str).take(MAX_BADGES).map(|b| short(b, 40)).collect(),
        packs: v["packs"]
            .as_object()
            .into_iter()
            .flatten()
            .take(MAX_PACKS)
            .map(|(id, p)| (short(id, 64), p["mastered"].as_f64().unwrap_or(0.0).clamp(0.0, 1.0)))
            .collect(),
        recent: v["recent"]
            .as_array()
            .into_iter()
            .flatten()
            .take(MAX_RECENT)
            .filter_map(|r| Some((short(r["at"].as_str()?, 32), short(r["text"].as_str()?, MAX_TEXT))))
            .collect(),
    })
}

pub trait SocialBackend {
    /// Writes (creates or replaces) the signed-in user's own summary.
    fn publish(&self, summary: &Summary) -> Result<(), AuthError>;
    /// All summaries of the group. `known` = file versions already cached (login → version);
    /// unchanged files are returned as `Unchanged` without downloading them again.
    fn fetch_all(&self, known: &BTreeMap<String, String>) -> Result<Vec<Fetched>, AuthError>;
    /// Removes the user's own summary; false when there was nothing to remove.
    fn delete_mine(&self, login: &str) -> Result<bool, AuthError>;
}

#[derive(Debug, PartialEq)]
pub enum Fetched {
    Changed { version: String, friend: FriendSummary },
    Unchanged { login: String },
}

/// Summaries as files `uzytkownicy/<login>.json` in a GitHub repository (Contents API).
pub struct GitHubRepoBackend<'a> {
    pub agent: &'a ureq::Agent,
    pub endpoints: &'a Endpoints,
    pub token: &'a str,
    pub owner: &'a str,
    pub repo: &'a str,
}

fn net(e: impl std::fmt::Display) -> AuthError {
    AuthError::Network { detail: e.to_string() }
}

impl GitHubRepoBackend<'_> {
    fn url(&self, path: &str) -> String {
        format!("{}/repos/{}/{}/contents/{path}", self.endpoints.api, self.owner, self.repo)
    }

    fn request(&self, method: &str, path: &str, body: Option<Value>) -> Result<(u16, Value), AuthError> {
        let url = self.url(path);
        let auth = format!("Bearer {}", self.token);
        let resp = match (method, body) {
            ("GET", _) => self
                .agent
                .get(&url)
                .header("Accept", "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .header("Authorization", &auth)
                .call(),
            (m, Some(b)) => {
                let req = if m == "PUT" { self.agent.put(&url) } else { self.agent.delete(&url).force_send_body() };
                req.header("Accept", "application/vnd.github+json")
                    .header("X-GitHub-Api-Version", "2022-11-28")
                    .header("Authorization", &auth)
                    .send_json(b)
            }
            _ => unreachable!("write requests always carry a body"),
        }
        .map_err(net)?;
        let mut resp = resp;
        let status = resp.status().as_u16();
        let v: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
        match status {
            401 | 403 | 404 if method == "GET" && path == DIR => Ok((status, v)),
            401 | 403 => Err(AuthError::GitHub { status, detail: v["message"].as_str().unwrap_or("forbidden").to_string() }),
            _ => Ok((status, v)),
        }
    }

    fn sha_of(&self, path: &str) -> Result<Option<String>, AuthError> {
        let (status, v) = self.request("GET", path, None)?;
        Ok(if status == 200 { v["sha"].as_str().map(String::from) } else { None })
    }
}

impl SocialBackend for GitHubRepoBackend<'_> {
    fn publish(&self, summary: &Summary) -> Result<(), AuthError> {
        let path = format!("{DIR}/{}.json", summary.login);
        let content = serde_json::to_vec_pretty(summary).map_err(|e| AuthError::Storage { detail: e.to_string() })?;
        let encoded = base64::engine::general_purpose::STANDARD.encode(content);
        // Optimistic concurrency: send the current sha; on a conflict re-read it once and retry.
        for attempt in 0..2 {
            let sha = self.sha_of(&path)?;
            let mut body = json!({ "message": format!("Update progress of {}", summary.login), "content": encoded });
            if let Some(sha) = sha {
                body["sha"] = json!(sha);
            }
            let (status, v) = self.request("PUT", &path, Some(body))?;
            match status {
                200 | 201 => return Ok(()),
                409 | 422 if attempt == 0 => continue,
                _ => return Err(AuthError::GitHub { status, detail: v["message"].as_str().unwrap_or("publish").to_string() }),
            }
        }
        Err(AuthError::GitHub { status: 409, detail: "conflict".into() })
    }

    fn fetch_all(&self, known: &BTreeMap<String, String>) -> Result<Vec<Fetched>, AuthError> {
        let (status, list) = self.request("GET", DIR, None)?;
        if status == 404 {
            return Ok(Vec::new());
        }
        if status != 200 {
            return Err(AuthError::GitHub { status, detail: list["message"].as_str().unwrap_or("list").to_string() });
        }
        let mut out = Vec::new();
        for entry in list.as_array().into_iter().flatten() {
            let (Some(name), Some(sha)) = (entry["name"].as_str(), entry["sha"].as_str()) else { continue };
            let Some(login) = name.strip_suffix(".json") else { continue };
            if entry["type"] != "file" || login.is_empty() {
                continue;
            }
            if known.get(login).map(String::as_str) == Some(sha) {
                out.push(Fetched::Unchanged { login: login.to_string() });
                continue;
            }
            let (st, file) = self.request("GET", &format!("{DIR}/{name}"), None)?;
            if st != 200 {
                continue;
            }
            let raw: String = file["content"].as_str().unwrap_or("").chars().filter(|c| !c.is_whitespace()).collect();
            let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(raw) else { continue };
            let Ok(v) = serde_json::from_slice::<Value>(&bytes) else { continue };
            if let Some(friend) = parse_friend(login, &v) {
                out.push(Fetched::Changed { version: sha.to_string(), friend });
            }
        }
        Ok(out)
    }

    fn delete_mine(&self, login: &str) -> Result<bool, AuthError> {
        let path = format!("{DIR}/{login}.json");
        let Some(sha) = self.sha_of(&path)? else { return Ok(false) };
        let body = json!({ "message": format!("Delete progress of {login}"), "sha": sha });
        let (status, v) = self.request("DELETE", &path, Some(body))?;
        match status {
            200 => Ok(true),
            404 => Ok(false),
            _ => Err(AuthError::GitHub { status, detail: v["message"].as_str().unwrap_or("delete").to_string() }),
        }
    }
}

// ------------------------------------------------------------------ local cache (offline screen)

#[derive(Debug, Default, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Cache {
    /// Unix ms of the last successful fetch.
    pub fetched_at: i64,
    /// login → (file version, summary)
    pub friends: BTreeMap<String, (String, FriendSummary)>,
}

impl Cache {
    pub fn load(path: &std::path::Path) -> Self {
        std::fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    pub fn save(&self, path: &std::path::Path) -> std::io::Result<()> {
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec(self).map_err(std::io::Error::other)?)?;
        std::fs::rename(tmp, path)
    }

    pub fn versions(&self) -> BTreeMap<String, String> {
        self.friends.iter().map(|(k, (v, _))| (k.clone(), v.clone())).collect()
    }

    /// Applies a fetch: changed files replace, unchanged stay, files that disappeared are dropped.
    pub fn apply(&mut self, fetched: Vec<Fetched>, now_ms: i64) {
        let mut next = BTreeMap::new();
        for f in fetched {
            match f {
                Fetched::Changed { version, friend } => {
                    next.insert(friend.login.clone(), (version, friend));
                }
                Fetched::Unchanged { login } => {
                    if let Some(old) = self.friends.remove(&login) {
                        next.insert(login, old);
                    }
                }
            }
        }
        self.friends = next;
        self.fetched_at = now_ms;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::social::auth::{agent, tests::fake_server};
    use crate::social::summary::{Recent, Streak, Summary, Xp};

    fn summary(login: &str) -> Summary {
        Summary {
            format: FORMAT,
            login: login.into(),
            name: "Oskar".into(),
            updated: "2026-12-01T18:20:00Z".into(),
            level: 7,
            xp: Xp { total: 1240, week: 310, week_start: "2026-11-30".into() },
            streak: Streak { current: 12, best: 15 },
            badges: vec!["setka-fiszek".into()],
            packs: BTreeMap::new(),
            recent: vec![Recent { at: "2026-12-01T18:05:00Z".into(), text: "30 fiszek".into() }],
        }
    }

    fn b64(v: &Value) -> String {
        base64::engine::general_purpose::STANDARD.encode(v.to_string())
    }

    #[test]
    fn publish_creates_updates_and_retries_on_conflict() {
        let ag = agent();
        let (base, seen) = fake_server(vec![
            (404, r#"{"message":"Not Found"}"#),
            (201, r#"{}"#),
            (200, r#"{"sha":"s1"}"#),
            (409, r#"{"message":"conflict"}"#),
            (200, r#"{"sha":"s2"}"#),
            (200, r#"{}"#),
        ]);
        let ep = Endpoints { web: base.clone(), api: base };
        let be = GitHubRepoBackend { agent: &ag, endpoints: &ep, token: "T", owner: "NaukaPWR", repo: "giganauka-postepy" };
        be.publish(&summary("oskar")).unwrap();
        be.publish(&summary("oskar")).unwrap();
        let log: Vec<String> = seen.lock().unwrap().iter().map(|l| l.replace([' ', '\n'], "")).collect();
        assert!(log[0].starts_with("GET/repos/NaukaPWR/giganauka-postepy/contents/uzytkownicy/oskar.json"), "{log:?}");
        assert!(log[1].starts_with("PUT") && !log[1].contains("\"sha\""), "{log:?}");
        assert!(log[3].contains("\"sha\":\"s1\""), "{log:?}");
        assert!(log[5].contains("\"sha\":\"s2\""), "{log:?}");
        // The uploaded content is exactly the summary.
        let content = log[1].split("\"content\":\"").nth(1).unwrap().split('"').next().unwrap();
        let decoded: Value = serde_json::from_slice(&base64::engine::general_purpose::STANDARD.decode(content).unwrap()).unwrap();
        assert_eq!(decoded["login"], "oskar");
        assert_eq!(decoded["format"], FORMAT);
    }

    #[test]
    fn fetch_skips_unchanged_foreign_and_broken_files() {
        let ag = agent();
        let kuba = json!({ "format": FORMAT, "login": "kuba", "name": "Kuba", "level": 3, "xp": { "total": 400, "week": 120, "weekStart": "2026-11-30" },
                           "streak": { "current": 4, "best": 9 }, "badges": [], "packs": { "oze": { "mastered": 0.61 } }, "recent": [] });
        let impostor = json!({ "format": FORMAT, "login": "kuba", "name": "Fałszywy" });
        let list = json!([
            { "name": "oskar.json", "sha": "same", "type": "file" },
            { "name": "kuba.json", "sha": "k2", "type": "file" },
            { "name": "ola.json", "sha": "o1", "type": "file" },
            { "name": ".gitkeep", "sha": "x", "type": "file" },
        ]);
        let file_kuba = json!({ "sha": "k2", "content": b64(&kuba) }).to_string();
        let file_ola = json!({ "sha": "o1", "content": b64(&impostor) }).to_string();
        let replies: Vec<(u16, &'static str)> = vec![
            (200, Box::leak(list.to_string().into_boxed_str())),
            (200, Box::leak(file_kuba.into_boxed_str())),
            (200, Box::leak(file_ola.into_boxed_str())),
        ];
        let (base, _) = fake_server(replies);
        let ep = Endpoints { web: base.clone(), api: base };
        let be = GitHubRepoBackend { agent: &ag, endpoints: &ep, token: "T", owner: "o", repo: "r" };
        let known = BTreeMap::from([("oskar".to_string(), "same".to_string())]);
        let got = be.fetch_all(&known).unwrap();
        assert_eq!(got.len(), 2, "{got:?}");
        assert_eq!(got[0], Fetched::Unchanged { login: "oskar".into() });
        let Fetched::Changed { version, friend } = &got[1] else { panic!() };
        assert_eq!((version.as_str(), friend.name.as_str(), friend.xp_week, friend.packs["oze"]), ("k2", "Kuba", 120, 0.61));
        // ola.json claims to be "kuba" → ignored.

        let mut cache = Cache::default();
        cache.friends.insert("oskar".into(), ("same".into(), friend.clone()));
        cache.friends.insert("gone".into(), ("g".into(), friend.clone()));
        cache.apply(got, 5);
        assert_eq!(cache.friends.keys().collect::<Vec<_>>(), vec!["kuba", "oskar"]);
        assert_eq!(cache.fetched_at, 5);
    }

    #[test]
    fn missing_folder_means_no_friends_and_delete_needs_a_file() {
        let ag = agent();
        let (base, seen) = fake_server(vec![
            (404, r#"{"message":"Not Found"}"#),
            (404, r#"{"message":"Not Found"}"#),
            (200, r#"{"sha":"s9"}"#),
            (200, r#"{}"#),
        ]);
        let ep = Endpoints { web: base.clone(), api: base };
        let be = GitHubRepoBackend { agent: &ag, endpoints: &ep, token: "T", owner: "o", repo: "r" };
        assert!(be.fetch_all(&BTreeMap::new()).unwrap().is_empty());
        assert!(!be.delete_mine("oskar").unwrap());
        assert!(be.delete_mine("oskar").unwrap());
        let del = seen.lock().unwrap()[3].replace([' ', '\n'], "");
        assert!(del.starts_with("DELETE") && del.contains("\"sha\":\"s9\""), "{del}");
    }

    #[test]
    fn cache_round_trips_on_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("social-cache.json");
        assert_eq!(Cache::load(&path), Cache::default());
        let v = json!({ "format": FORMAT, "login": "kuba", "name": "Kuba" });
        let mut c = Cache { fetched_at: 7, ..Default::default() };
        c.friends.insert("kuba".into(), ("v".into(), parse_friend("kuba", &v).unwrap()));
        c.save(&path).unwrap();
        assert_eq!(Cache::load(&path), c);
    }
}
