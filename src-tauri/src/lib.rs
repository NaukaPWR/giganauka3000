mod packs;
mod progress;
mod validate;

use packs::{LoadedPack, PackError, PackStore, PackSummary};
use progress::{ItemProgress, Outcome, Progress, ProgressStore};
use std::path::PathBuf;
use tauri::{Manager, State};

struct AppState {
    packs: PackStore,
    progress: ProgressStore,
}

#[tauri::command]
async fn import_pack(state: State<'_, AppState>, path: String) -> Result<PackSummary, PackError> {
    state.packs.import(&PathBuf::from(path))
}

#[tauri::command]
async fn list_packs(state: State<'_, AppState>) -> Result<Vec<PackSummary>, PackError> {
    state.packs.list()
}

#[tauri::command]
async fn get_pack(state: State<'_, AppState>, id: String) -> Result<LoadedPack, PackError> {
    state.packs.load(&id)
}

#[tauri::command]
async fn load_progress(state: State<'_, AppState>) -> Result<Progress, PackError> {
    Ok(state.progress.load())
}

#[tauri::command]
async fn record_result(
    state: State<'_, AppState>,
    pack_id: String,
    item_id: String,
    outcome: Outcome,
) -> Result<ItemProgress, PackError> {
    Ok(state.progress.record(&pack_id, &item_id, outcome)?)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let packs = PackStore::new(data.join("packs"))?;
            let progress = ProgressStore::new(data.join("progress.json"));
            app.manage(AppState { packs, progress });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![import_pack, list_packs, get_pack, load_progress, record_result])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
