mod packs;
mod study;
mod validate;

use chrono::Local;
use packs::{LoadedPack, PackError, PackStore, PackSummary};
use std::path::PathBuf;
use study::rules::Outcome;
use study::{AnsweredItem, DayActivity, RecordResult, StudyState, StudyStore};
use tauri::{Manager, State};

struct AppState {
    packs: PackStore,
    study: StudyStore,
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
async fn load_study_state(state: State<'_, AppState>) -> Result<StudyState, PackError> {
    state.study.state(Local::now().date_naive())
}

/// Records an answer. Type, difficulty and section come from the installed pack, not the UI.
/// `combo` is the number of correct answers in a row right before this one (session bonus).
#[tauri::command]
async fn record_answer(
    state: State<'_, AppState>,
    pack_id: String,
    item_id: String,
    outcome: Outcome,
    combo: u32,
) -> Result<RecordResult, PackError> {
    let loaded = state.packs.load(&pack_id)?;
    let items = loaded.pack["items"].as_array().ok_or(PackError::NotFound)?;
    let item = items.iter().find(|i| i["id"] == item_id.as_str()).ok_or(PackError::NotFound)?;
    let section_id = item["section"].as_str().unwrap_or_default();
    let section_items: Vec<String> = items
        .iter()
        .filter(|i| i["section"] == section_id)
        .filter_map(|i| i["id"].as_str().map(String::from))
        .collect();
    let now = Local::now();
    state.study.record(
        &AnsweredItem {
            pack_id: &pack_id,
            item_id: &item_id,
            item_type: item["type"].as_str().unwrap_or_default(),
            difficulty: item["difficulty"].as_u64().and_then(|d| u8::try_from(d).ok()),
            section_id,
            section_items: &section_items,
        },
        outcome,
        combo,
        now.timestamp_millis(),
        now.date_naive(),
    )
}

#[tauri::command]
async fn get_activity(state: State<'_, AppState>, days: u32) -> Result<Vec<DayActivity>, PackError> {
    state.study.activity(days.clamp(1, 366), Local::now().date_naive())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let packs = PackStore::new(data.join("packs"))?;
            let study = StudyStore::open(&data.join("study.db"), Some(&data.join("progress.json")))
                .map_err(|e| format!("cannot open study database: {e:?}"))?;
            app.manage(AppState { packs, study });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![import_pack, list_packs, get_pack, load_study_state, record_answer, get_activity])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
