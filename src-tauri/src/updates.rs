//! App self-update (M7): Tauri updater with signed artifacts from the public GitHub Releases.
//! The check runs only in release builds; dev and `--debug` builds never look for updates.

use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Update found by the last check, kept until the user installs it.
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current: String,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum UpdateError {
    /// Could not reach or read the update feed.
    Check { detail: String },
    /// Download, signature check or installation failed.
    Install { detail: String },
    /// `update_install` without a pending update.
    NoUpdate,
}

#[derive(Clone, Serialize)]
struct Progress {
    received: u64,
    total: Option<u64>,
}

#[tauri::command]
pub async fn update_check(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<Option<UpdateInfo>, UpdateError> {
    if cfg!(debug_assertions) {
        return Ok(None);
    }
    let check = |e: tauri_plugin_updater::Error| UpdateError::Check { detail: e.to_string() };
    let found = app.updater().map_err(check)?.check().await.map_err(check)?;
    let info = found.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        current: u.current_version.clone(),
        notes: u.body.clone().filter(|b| !b.trim().is_empty()),
    });
    *pending.0.lock().unwrap() = found;
    Ok(info)
}

/// Downloads the update (signature verified by the plugin), installs it and restarts the app.
/// On Windows the installer closes the app itself.
#[tauri::command]
pub async fn update_install(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<(), UpdateError> {
    let update = pending.0.lock().unwrap().take().ok_or(UpdateError::NoUpdate)?;
    let mut received = 0u64;
    let emitter = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                received += chunk as u64;
                let _ = emitter.emit("update-progress", Progress { received, total });
            },
            || {},
        )
        .await
        .map_err(|e| UpdateError::Install { detail: e.to_string() })?;
    app.restart();
}
