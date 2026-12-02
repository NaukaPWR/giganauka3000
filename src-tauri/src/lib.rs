mod catalog;
mod drafts;
mod packs;
mod social;
mod study;
mod updates;
mod validate;

use chrono::Local;
use drafts::{Bump, DraftStore, DraftSummary, LoadedDraft};
use packs::{LoadedPack, PackError, PackStore, PackSummary};
use validate::Issue;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use study::exam::{self, Threshold};
use study::rules::Outcome;
use study::{AnsweredItem, DayActivity, ExamRecord, ExamResult, RecordResult, StudyState, StudyStore};
use tauri::{Manager, State};

struct AppState {
    packs: PackStore,
    study: StudyStore,
    drafts: DraftStore,
    social: std::sync::Arc<social::Social>,
    /// Last known state of the friends (`social-cache.json`), for the offline screen.
    social_cache: PathBuf,
    /// App data directory (catalog cache, downloads in progress).
    data_dir: PathBuf,
}

// ------------------------------------------------------------------ progress backup (M7)

#[derive(Debug, Serialize)]
#[serde(tag = "code", rename_all = "camelCase")]
enum BackupError {
    /// Not a giganauka progress backup.
    NotBackup,
    /// Made by a newer version of the app.
    NewerBackup,
    Io { detail: String },
}

impl From<PackError> for BackupError {
    fn from(e: PackError) -> Self {
        match e {
            PackError::InvalidJson { detail } if detail == "notBackup" => BackupError::NotBackup,
            PackError::InvalidJson { detail } if detail == "newerBackup" => BackupError::NewerBackup,
            other => BackupError::Io { detail: format!("{other:?}") },
        }
    }
}

/// Saves the learning progress to a `.gnpostep` file (before reinstalling, or to move computers).
#[tauri::command]
async fn progress_export(state: State<'_, AppState>, dest: String) -> Result<(), BackupError> {
    Ok(state.study.export_backup(&PathBuf::from(dest))?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedBackup {
    /// Where the replaced progress was kept.
    saved_as: String,
}

/// Replaces the progress with a `.gnpostep` backup; the current one is kept next to `study.db`.
#[tauri::command]
async fn progress_import(state: State<'_, AppState>, src: String) -> Result<ImportedBackup, BackupError> {
    let stamp = Local::now().format("%Y%m%d-%H%M%S").to_string();
    let saved = state.study.import_backup(&PathBuf::from(src), &stamp)?;
    Ok(ImportedBackup { saved_as: saved.to_string_lossy().to_string() })
}

// ------------------------------------------------------------------ opening .gnpack files (M7)

/// `.gnpack` files opened from the system (double click, "Open with") waiting for the UI.
/// A global, not app state: macOS can deliver the open event before `setup` has run.
static PENDING_OPENS: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

/// Existing `.gnpack` files among command-line arguments or opened paths.
fn gnpack_paths(args: impl IntoIterator<Item = String>) -> Vec<String> {
    args.into_iter()
        .filter(|a| a.to_lowercase().ends_with(".gnpack") && std::path::Path::new(a).is_file())
        .collect()
}

/// Queues files for import and tells the UI (which then calls `take_pending_opens`).
fn queue_open(app: &tauri::AppHandle, paths: Vec<String>) {
    use tauri::Emitter;
    if paths.is_empty() {
        return;
    }
    PENDING_OPENS.lock().unwrap_or_else(|e| e.into_inner()).extend(paths);
    let _ = app.emit("open-files", ());
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Files opened from the system since the last call (each is returned once).
#[tauri::command]
fn take_pending_opens() -> Vec<String> {
    std::mem::take(&mut *PENDING_OPENS.lock().unwrap_or_else(|e| e.into_inner()))
}

// ------------------------------------------------------------------ pack catalog (M7)

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CatalogList {
    packs: Vec<catalog::CatalogEntry>,
    fetched_at: i64,
    /// GitHub unreachable: the list is the last one seen.
    offline: bool,
}

async fn catalog_blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, catalog::CatalogError> + Send + 'static,
) -> Result<T, catalog::CatalogError> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .unwrap_or_else(|e| Err(catalog::CatalogError::Network { detail: e.to_string() }))
}

/// Packs from `NaukaPWR/giganauka-paczki/index.json` (needs sign-in and the team's read access).
#[tauri::command]
async fn catalog_list(state: State<'_, AppState>) -> Result<CatalogList, catalog::CatalogError> {
    let cache_path = state.data_dir.join("catalog-cache.json");
    let social = state.social.clone();
    let result = catalog_blocking(move || {
        let token = social.token()?;
        let c = &social_config::CATALOG;
        catalog::CatalogClient { agent: &social.agent, endpoints: &social.endpoints, token: &token, owner: c.owner, repo: c.repo }.index()
    })
    .await;
    match result {
        Ok(packs) => {
            let cache = catalog::CatalogCache { fetched_at: social::now_ms(), packs };
            let _ = cache.save(&cache_path);
            Ok(CatalogList { packs: cache.packs, fetched_at: cache.fetched_at, offline: false })
        }
        Err(catalog::CatalogError::Network { .. }) => {
            let cache = catalog::CatalogCache::load(&cache_path);
            Ok(CatalogList { packs: cache.packs, fetched_at: cache.fetched_at, offline: true })
        }
        Err(e) => Err(e),
    }
}

/// True when the signed-in user may write to the catalog repository (owners); the publish
/// button is hidden for everyone else.
#[tauri::command]
async fn catalog_can_publish(state: State<'_, AppState>) -> Result<bool, catalog::CatalogError> {
    let social = state.social.clone();
    Ok(catalog_blocking(move || {
        let token = social.token()?;
        let c = &social_config::CATALOG;
        Ok(social::auth::group_access(&social.agent, &social.endpoints, &token, c.owner, c.repo)? == social::auth::Access::Write)
    })
    .await
    .unwrap_or(false))
}

/// Exports the draft (version bump, validation) and publishes it to the catalog: release
/// `<id>-v<version>`, asset `<id>-<version>.gnpack`, entry in `index.json`. Optionally also
/// installs it in the library. Safe to repeat after a failure (use bump "none" then).
#[tauri::command]
async fn catalog_publish(state: State<'_, AppState>, key: String, bump: Bump, install: bool) -> Result<catalog::CatalogEntry, catalog::CatalogError> {
    let dir = state.data_dir.join("downloads");
    std::fs::create_dir_all(&dir)?;
    let tmp = dir.join(format!("publish-{}.gnpack", packs::unique_suffix()));
    let result = async {
        let summary = state.drafts.export(&key, &tmp, bump, &today()).map_err(|error| catalog::CatalogError::Pack { error })?;
        let (sha256, size) = catalog::file_digest(&tmp)?;
        let entry = catalog::CatalogEntry {
            id: summary.id.clone(),
            title: summary.title.clone(),
            course: summary.course.clone(),
            version: summary.version.clone(),
            description: summary.description.clone(),
            size,
            sha256,
            release: format!("{}-v{}", summary.id, summary.version),
            asset: format!("{}-{}.gnpack", summary.id, summary.version),
            updated: Some(today()),
        };
        let social = state.social.clone();
        let (file, e) = (tmp.clone(), entry.clone());
        catalog_blocking(move || {
            let token = social.token()?;
            let c = &social_config::CATALOG;
            let client = catalog::CatalogClient { agent: &social.agent, endpoints: &social.endpoints, token: &token, owner: c.owner, repo: c.repo };
            client.publish(&file, &e, &format!("{} {}", e.title, e.version))
        })
        .await?;
        if install {
            state.packs.import(&tmp).map_err(|error| catalog::CatalogError::Pack { error })?;
        }
        Ok(entry)
    }
    .await;
    let _ = std::fs::remove_file(&tmp);
    result
}

/// Takes a pack out of the catalog (owners only; GitHub refuses everyone else): the entry in
/// `index.json`, then all its releases and tags. Installed copies on other computers stay.
#[tauri::command]
async fn catalog_withdraw(state: State<'_, AppState>, id: String) -> Result<(), catalog::CatalogError> {
    if !packs::is_valid_id(&id) {
        return Err(catalog::CatalogError::NotFound { what: "pack".into() });
    }
    let social = state.social.clone();
    catalog_blocking(move || {
        let token = social.token()?;
        let c = &social_config::CATALOG;
        catalog::CatalogClient { agent: &social.agent, endpoints: &social.endpoints, token: &token, owner: c.owner, repo: c.repo }.withdraw(&id)
    })
    .await
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgress {
    id: String,
    received: u64,
    total: u64,
}

/// Downloads a pack from the catalog (checked: size, sha256, id/version) and installs it.
/// Progress is sent as `catalog-progress` events. Learning progress stays (it is tied to item ids).
#[tauri::command]
async fn catalog_download(app: tauri::AppHandle, state: State<'_, AppState>, id: String) -> Result<PackSummary, catalog::CatalogError> {
    let cache = catalog::CatalogCache::load(&state.data_dir.join("catalog-cache.json"));
    let entry = cache.packs.into_iter().find(|p| p.id == id).ok_or(catalog::CatalogError::NotFound { what: id.clone() })?;
    let social = state.social.clone();
    let store = state.packs.clone();
    let tmp_dir = state.data_dir.join("downloads");
    catalog_blocking(move || {
        use tauri::Emitter;
        let token = social.token()?;
        let c = &social_config::CATALOG;
        let client = catalog::CatalogClient { agent: &social.agent, endpoints: &social.endpoints, token: &token, owner: c.owner, repo: c.repo };
        let report = |received: u64, total: u64| {
            let _ = app.emit("catalog-progress", DownloadProgress { id: entry.id.clone(), received, total });
        };
        catalog::install(&client, &store, &entry, &tmp_dir, &report)
    })
    .await
}

// ------------------------------------------------------------------ friends: GitHub sign-in

use social::auth::{AuthError, DeviceCode};
use social::config as social_config;
use social::SocialStatus;

/// Release builds keep GitHub tokens in the system keychain. Development builds use a private
/// file in the app data directory instead, so debug runs never trigger keychain prompts.
#[cfg(not(debug_assertions))]
fn token_store(_data: &std::path::Path) -> Box<dyn social::auth::TokenStore> {
    Box::new(social::auth::KeyringStore)
}

#[cfg(debug_assertions)]
fn token_store(data: &std::path::Path) -> Box<dyn social::auth::TokenStore> {
    Box::new(social::auth::FileStore::new(data.join("tokens-dev.json")))
}

/// Runs blocking network work off the async runtime.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, AuthError> + Send + 'static) -> Result<T, AuthError> {
    tauri::async_runtime::spawn_blocking(f).await.unwrap_or_else(|e| Err(AuthError::Network { detail: e.to_string() }))
}

/// Remembers who is signed in, so the summary preview works without asking GitHub.
fn remember_user(state: &AppState, status: &SocialStatus) {
    if let Some(u) = &status.user {
        let _ = state.study.set_setting("github_login", Some(&u.login));
        let _ = state.study.set_setting("github_name", u.name.as_deref());
    } else if !status.logged_in {
        let _ = state.study.set_setting("github_login", None);
        let _ = state.study.set_setting("github_name", None);
    }
}

#[tauri::command]
async fn social_status(state: State<'_, AppState>) -> Result<SocialStatus, AuthError> {
    let social = state.social.clone();
    let status = blocking(move || social.status()).await?;
    remember_user(&state, &status);
    Ok(status)
}

/// Starts the device flow: returns the code to type on github.com/login/device.
#[tauri::command]
async fn auth_start(state: State<'_, AppState>) -> Result<DeviceCode, AuthError> {
    let social = state.social.clone();
    blocking(move || social.start_login()).await
}

/// Waits until the code is confirmed on github.com, then stores the tokens in the keychain.
#[tauri::command]
async fn auth_wait(state: State<'_, AppState>) -> Result<SocialStatus, AuthError> {
    let social = state.social.clone();
    let status = blocking(move || social.finish_login()).await?;
    remember_user(&state, &status);
    Ok(status)
}

#[tauri::command]
async fn auth_cancel(state: State<'_, AppState>) -> Result<(), AuthError> {
    state.social.cancel_login();
    Ok(())
}

#[tauri::command]
async fn auth_logout(state: State<'_, AppState>) -> Result<(), AuthError> {
    let social = state.social.clone();
    blocking(move || social.logout()).await?;
    for key in ["github_login", "github_name", "published_at"] {
        state.study.set_setting(key, None)?;
    }
    // Friends' data belongs to the group, not to this computer once signed out.
    let _ = std::fs::remove_file(&state.social_cache);
    Ok(())
}

// ------------------------------------------------------------------ friends: what would be shared

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SocialSettings {
    /// "Pokazuj mój postęp znajomym"; off by default.
    share_enabled: bool,
    /// Own display name; None = GitHub name (or login).
    display_name: Option<String>,
    github_login: Option<String>,
    github_name: Option<String>,
}

#[tauri::command]
async fn social_settings(state: State<'_, AppState>) -> Result<SocialSettings, AuthError> {
    let s = &state.study;
    Ok(SocialSettings {
        share_enabled: s.setting("share_enabled")?.as_deref() == Some("1"),
        display_name: s.setting("display_name")?,
        github_login: s.setting("github_login")?,
        github_name: s.setting("github_name")?,
    })
}

#[tauri::command]
async fn social_set_sharing(state: State<'_, AppState>, on: bool) -> Result<(), AuthError> {
    Ok(state.study.set_setting("share_enabled", on.then_some("1"))?)
}

#[tauri::command]
async fn social_set_name(state: State<'_, AppState>, name: String) -> Result<(), AuthError> {
    let clean: String = name.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(40).collect();
    Ok(state.study.set_setting("display_name", (!clean.is_empty()).then_some(clean.as_str()))?)
}

/// Exactly the summary that sharing would send (nothing is sent here).
#[tauri::command]
async fn social_preview(state: State<'_, AppState>) -> Result<social::summary::Summary, AuthError> {
    build_summary(&state)
}

fn build_summary(state: &AppState) -> Result<social::summary::Summary, AuthError> {
    let study = &state.study;
    let login = study.setting("github_login")?.ok_or(AuthError::NotLoggedIn)?;
    let name = study.setting("display_name")?.or(study.setting("github_name")?).unwrap_or_else(|| login.clone());
    let packs: Vec<social::summary::PackInfo> = state
        .packs
        .list()?
        .into_iter()
        .map(|p| social::summary::PackInfo { id: p.id, version: p.version, item_ids: p.items.into_iter().map(|i| i.id).collect() })
        .collect();
    let snap = study.social_snapshot(Local::now().date_naive())?;
    Ok(social::summary::build(&snap, &packs, &login, &name, social::now_ms()))
}

/// Publishing at most this often (unless asked explicitly); fetching on screen open at most this often.
const PUBLISH_EVERY_MS: i64 = 10 * 60 * 1000;
const OPEN_FETCH_EVERY_MS: i64 = 60 * 1000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FriendsData {
    me: Option<String>,
    friends: Vec<social::backend::FriendSummary>,
    /// Unix ms of the last successful fetch (0 = never).
    fetched_at: i64,
    /// Unix ms of the last successful publish of the own summary.
    published_at: Option<i64>,
    /// This sync could not reach GitHub; the data is from the cache.
    offline: bool,
    /// Another problem (e.g. no write access), as the UI error code.
    error: Option<AuthError>,
}

fn friends_data(state: &AppState, cache: &social::backend::Cache, offline: bool, error: Option<AuthError>) -> Result<FriendsData, AuthError> {
    Ok(FriendsData {
        me: state.study.setting("github_login")?,
        friends: cache.friends.values().map(|(_, f)| f.clone()).collect(),
        fetched_at: cache.fetched_at,
        published_at: state.study.setting("published_at")?.and_then(|s| s.parse().ok()),
        offline,
        error,
    })
}

/// Friends from the local cache only (instant, offline).
#[tauri::command]
async fn social_friends(state: State<'_, AppState>) -> Result<FriendsData, AuthError> {
    friends_data(&state, &social::backend::Cache::load(&state.social_cache), false, None)
}

/// Publishes the own summary (if sharing is on and it is due) and refreshes friends.
/// `reason`: "open" (screen opened), "timer" (every 15 min / start), "session" (after studying,
/// publish only) or "manual" (publish now and refresh).
#[tauri::command]
async fn social_sync(state: State<'_, AppState>, reason: String) -> Result<FriendsData, AuthError> {
    let now = social::now_ms();
    let mut cache = social::backend::Cache::load(&state.social_cache);
    let sharing = state.study.setting("share_enabled")?.as_deref() == Some("1");
    let last_publish: i64 = state.study.setting("published_at")?.and_then(|s| s.parse().ok()).unwrap_or(0);
    let publish_due = sharing && (reason == "manual" || now - last_publish >= PUBLISH_EVERY_MS);
    let fetch_due = match reason.as_str() {
        "session" => false,
        "open" => now - cache.fetched_at >= OPEN_FETCH_EVERY_MS,
        _ => true,
    };
    if !publish_due && !fetch_due {
        return friends_data(&state, &cache, false, None);
    }
    let summary = if publish_due { build_summary(&state).ok() } else { None };
    let known = cache.versions();
    let social = state.social.clone();
    let result = blocking(move || {
        // Another sync is talking to GitHub: let it finish, answer from the cache.
        let Ok(_guard) = social.syncing.try_lock() else { return Ok((false, None)) };
        let token = social.token()?;
        let be = social.backend(&token);
        let published = match &summary {
            Some(s) => {
                use social::backend::SocialBackend;
                be.publish(s)?;
                true
            }
            None => false,
        };
        let fetched = if fetch_due {
            use social::backend::SocialBackend;
            Some(be.fetch_all(&known)?)
        } else {
            None
        };
        Ok((published, fetched))
    })
    .await;
    match result {
        Ok((published, fetched)) => {
            if published {
                state.study.set_setting("published_at", Some(&now.to_string()))?;
            }
            if let Some(f) = fetched {
                cache.apply(f, now);
                let _ = cache.save(&state.social_cache);
            }
            friends_data(&state, &cache, false, None)
        }
        Err(AuthError::Network { .. }) => friends_data(&state, &cache, true, None),
        Err(e) => friends_data(&state, &cache, false, Some(e)),
    }
}

/// "Usuń moje dane": deletes the own file from the group and switches sharing off.
#[tauri::command]
async fn social_delete_mine(state: State<'_, AppState>) -> Result<FriendsData, AuthError> {
    let login = state.study.setting("github_login")?.ok_or(AuthError::NotLoggedIn)?;
    let social = state.social.clone();
    let who = login.clone();
    blocking(move || {
        use social::backend::SocialBackend;
        let _guard = social.syncing.lock().unwrap_or_else(|e| e.into_inner());
        let token = social.token()?;
        social.backend(&token).delete_mine(&who)
    })
    .await?;
    state.study.set_setting("share_enabled", None)?;
    state.study.set_setting("published_at", None)?;
    let mut cache = social::backend::Cache::load(&state.social_cache);
    cache.friends.remove(&login);
    let _ = cache.save(&state.social_cache);
    friends_data(&state, &cache, false, None)
}

/// Adds a short activity line (written by the app from pl.ts) for the friends feed.
#[tauri::command]
async fn social_note(state: State<'_, AppState>, text: String) -> Result<(), AuthError> {
    if let Some(t) = social::summary::clean_note(&text) {
        state.study.add_recent(social::now_ms(), &t)?;
    }
    Ok(())
}

fn today() -> String {
    Local::now().date_naive().format("%Y-%m-%d").to_string()
}

// ------------------------------------------------------------------ pack editor (drafts)

#[tauri::command]
async fn list_drafts(state: State<'_, AppState>) -> Result<Vec<DraftSummary>, PackError> {
    state.drafts.list()
}

#[tauri::command]
async fn create_draft(state: State<'_, AppState>, id: String, title: String) -> Result<String, PackError> {
    state.drafts.create(&id, &title, &today())
}

/// Editable copy of an installed pack.
#[tauri::command]
async fn draft_from_pack(state: State<'_, AppState>, pack_id: String) -> Result<String, PackError> {
    let loaded = state.packs.load(&pack_id)?;
    state.drafts.copy_from_dir(&PathBuf::from(loaded.dir))
}

#[tauri::command]
async fn draft_from_file(state: State<'_, AppState>, path: String) -> Result<String, PackError> {
    state.drafts.open_file(&PathBuf::from(path))
}

#[tauri::command]
async fn get_draft(state: State<'_, AppState>, key: String) -> Result<LoadedDraft, PackError> {
    state.drafts.load(&key)
}

/// Saves the draft as it is (even if incomplete) and returns its validation issues.
#[tauri::command]
async fn save_draft(state: State<'_, AppState>, key: String, pack: Value) -> Result<Vec<Issue>, PackError> {
    state.drafts.save(&key, &pack)
}

#[tauri::command]
async fn delete_draft(state: State<'_, AppState>, key: String) -> Result<(), PackError> {
    state.drafts.delete(&key)
}

/// Copies a picked file into the draft's assets; returns its path in the pack.
#[tauri::command]
async fn draft_add_asset(state: State<'_, AppState>, key: String, path: String) -> Result<String, PackError> {
    state.drafts.add_asset(&key, &PathBuf::from(path))
}

#[tauri::command]
async fn draft_read_note(state: State<'_, AppState>, key: String, rel: String) -> Result<String, PackError> {
    state.drafts.read_note(&key, &rel)
}

#[tauri::command]
async fn draft_write_note(state: State<'_, AppState>, key: String, rel: String, text: String) -> Result<(), PackError> {
    state.drafts.write_note(&key, &rel, &text)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportResult {
    pack: PackSummary,
    /// Set when the exported file was also installed in the library.
    installed: bool,
}

/// Writes a `.gnpack` (refused when the draft has errors); optionally installs it in the library.
#[tauri::command]
async fn export_draft(
    state: State<'_, AppState>,
    key: String,
    dest: String,
    bump: Bump,
    install: bool,
) -> Result<ExportResult, PackError> {
    let dest = PathBuf::from(dest);
    let pack = state.drafts.export(&key, &dest, bump, &today())?;
    if install {
        state.packs.import(&dest)?;
    }
    Ok(ExportResult { pack, installed: install })
}

#[tauri::command]
async fn import_pack(state: State<'_, AppState>, path: String) -> Result<PackSummary, PackError> {
    state.packs.import(&PathBuf::from(path))
}

#[tauri::command]
async fn list_packs(state: State<'_, AppState>) -> Result<Vec<PackSummary>, PackError> {
    state.packs.list()
}

/// Removes an installed pack from this computer. With `forget_progress` its Leitner boxes and
/// exam history go too; XP, the streak, the answer history and badges always stay.
#[tauri::command]
async fn delete_pack(state: State<'_, AppState>, id: String, forget_progress: bool) -> Result<(), PackError> {
    state.packs.remove(&id)?;
    if forget_progress {
        state.study.forget_pack(&id)?;
    }
    Ok(())
}

#[tauri::command]
async fn get_pack(state: State<'_, AppState>, id: String) -> Result<LoadedPack, PackError> {
    state.packs.load(&id)
}

#[tauri::command]
async fn load_study_state(state: State<'_, AppState>) -> Result<StudyState, PackError> {
    state.study.state(Local::now().date_naive())
}

/// Facts about a question taken from the installed pack (never from the UI).
struct ItemFacts {
    id: String,
    item_type: String,
    difficulty: Option<u8>,
    section: String,
    section_items: Vec<String>,
}

impl ItemFacts {
    fn answered<'a>(&'a self, pack_id: &'a str) -> AnsweredItem<'a> {
        AnsweredItem {
            pack_id,
            item_id: &self.id,
            item_type: &self.item_type,
            difficulty: self.difficulty,
            section_id: &self.section,
            section_items: &self.section_items,
        }
    }
}

fn item_facts(pack: &Value, item_id: &str) -> Result<ItemFacts, PackError> {
    let items = pack["items"].as_array().ok_or(PackError::NotFound)?;
    let item = items.iter().find(|i| i["id"] == item_id).ok_or(PackError::NotFound)?;
    let section = item["section"].as_str().unwrap_or_default().to_string();
    Ok(ItemFacts {
        id: item_id.to_string(),
        item_type: item["type"].as_str().unwrap_or_default().to_string(),
        difficulty: item["difficulty"].as_u64().and_then(|d| u8::try_from(d).ok()),
        section_items: items
            .iter()
            .filter(|i| i["section"] == section.as_str())
            .filter_map(|i| i["id"].as_str().map(String::from))
            .collect(),
        section,
    })
}

/// Records an answer. `combo` is the number of correct answers in a row right before this one.
#[tauri::command]
async fn record_answer(
    state: State<'_, AppState>,
    pack_id: String,
    item_id: String,
    outcome: Outcome,
    combo: u32,
) -> Result<RecordResult, PackError> {
    let loaded = state.packs.load(&pack_id)?;
    let facts = item_facts(&loaded.pack, &item_id)?;
    let now = Local::now();
    state.study.record(&facts.answered(&pack_id), outcome, combo, now.timestamp_millis(), now.date_naive())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExamPlan {
    item_ids: Vec<String>,
    time_minutes: u32,
    grading: Vec<Threshold>,
    /// How many questions could appear at all.
    eligible: usize,
    /// The pack defines its own exam settings (otherwise defaults are used).
    from_pack: bool,
}

/// Draws a new exam from the pack's `exam` settings.
#[tauri::command]
async fn start_exam(state: State<'_, AppState>, pack_id: String) -> Result<ExamPlan, PackError> {
    let loaded = state.packs.load(&pack_id)?;
    let cfg = exam::config(&loaded.pack);
    let eligible = exam::eligible(&loaded.pack, &cfg);
    let seed = Local::now().timestamp_nanos_opt().unwrap_or_default() as u64;
    let item_ids = exam::draw(&eligible, &cfg, &mut exam::Rng::new(seed));
    Ok(ExamPlan {
        time_minutes: exam::time_minutes(&cfg, item_ids.len()),
        item_ids,
        grading: cfg.grading,
        eligible: eligible.len(),
        from_pack: cfg.from_pack,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExamAnswer {
    item_id: String,
    /// None: not answered (0 points, Leitner state unchanged).
    outcome: Option<Outcome>,
}

/// Stores a finished exam; percent and grade are computed here from the pack's grading scale.
#[tauri::command]
async fn finish_exam(
    state: State<'_, AppState>,
    pack_id: String,
    answers: Vec<ExamAnswer>,
    duration_secs: u32,
) -> Result<ExamResult, PackError> {
    let loaded = state.packs.load(&pack_id)?;
    let cfg = exam::config(&loaded.pack);
    let mut seen = std::collections::HashSet::new();
    let mut facts = Vec::new();
    for a in &answers {
        if seen.insert(a.item_id.as_str()) {
            facts.push((item_facts(&loaded.pack, &a.item_id)?, a.outcome));
        }
    }
    let answered: Vec<(AnsweredItem, Option<Outcome>)> = facts.iter().map(|(f, o)| (f.answered(&pack_id), *o)).collect();
    let now = Local::now();
    state.study.record_exam(&pack_id, &answered, &cfg.grading, duration_secs, now.timestamp_millis(), now.date_naive())
}

#[tauri::command]
async fn list_exams(state: State<'_, AppState>, pack_id: Option<String>, limit: u32) -> Result<Vec<ExamRecord>, PackError> {
    state.study.exams(pack_id.as_deref(), limit.clamp(1, 200))
}

#[tauri::command]
async fn get_activity(state: State<'_, AppState>, days: u32) -> Result<Vec<DayActivity>, PackError> {
    state.study.activity(days.clamp(1, 366), Local::now().date_naive())
}

#[cfg(test)]
mod open_tests {
    use super::gnpack_paths;

    #[test]
    fn only_existing_gnpack_files_are_opened() {
        let tmp = tempfile::tempdir().unwrap();
        let pack = tmp.path().join("Paczka.GNPACK");
        std::fs::write(&pack, b"x").unwrap();
        let other = tmp.path().join("notatki.txt");
        std::fs::write(&other, b"x").unwrap();
        let args = vec![
            "--flag".to_string(),
            pack.to_string_lossy().to_string(),
            other.to_string_lossy().to_string(),
            tmp.path().join("brak.gnpack").to_string_lossy().to_string(),
        ];
        assert_eq!(gnpack_paths(args), vec![pack.to_string_lossy().to_string()]);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must come first: a second launch (Windows: double click on a .gnpack while the app
        // runs) hands its arguments to the running instance instead of opening a new window.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| queue_open(app, gnpack_paths(argv.into_iter().skip(1)))))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::PendingUpdate::default())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let packs = PackStore::new(data.join("packs"))?;
            let drafts = DraftStore::new(data.join("drafts"))?;
            let study = StudyStore::open(&data.join("study.db"), Some(&data.join("progress.json")))
                .map_err(|e| format!("cannot open study database: {e:?}"))?;
            app.manage(AppState {
                packs,
                study,
                drafts,
                social: std::sync::Arc::new(social::Social::new(token_store(&data))),
                social_cache: data.join("social-cache.json"),
                data_dir: data.clone(),
            });
            // Windows (and Linux) pass the double-clicked file as an argument at start.
            queue_open(app.handle(), gnpack_paths(std::env::args().skip(1)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            import_pack,
            list_packs,
            get_pack,
            load_study_state,
            record_answer,
            get_activity,
            start_exam,
            finish_exam,
            list_exams,
            list_drafts,
            create_draft,
            draft_from_pack,
            draft_from_file,
            get_draft,
            save_draft,
            delete_draft,
            draft_add_asset,
            draft_read_note,
            draft_write_note,
            export_draft,
            social_status,
            auth_start,
            auth_wait,
            auth_cancel,
            auth_logout,
            social_settings,
            social_set_sharing,
            social_set_name,
            social_preview,
            social_note,
            social_friends,
            social_sync,
            social_delete_mine,
            catalog_list,
            catalog_download,
            catalog_can_publish,
            catalog_publish,
            catalog_withdraw,
            delete_pack,
            take_pending_opens,
            progress_export,
            progress_import,
            updates::update_check,
            updates::update_install
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // macOS delivers double-clicked / "Open with" files as an event, also while running.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let paths = urls.into_iter().filter_map(|u| u.to_file_path().ok()).map(|p| p.to_string_lossy().to_string());
                queue_open(_app, gnpack_paths(paths));
            }
        });
}
