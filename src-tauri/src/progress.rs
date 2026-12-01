//! Learning progress per question id, stored as a JSON file (SQLite replaces this in M3).

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    Good,
    Almost,
    Bad,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ItemProgress {
    pub attempts: u32,
    pub good: u32,
    pub last_result: Outcome,
    /// Unix time in milliseconds.
    pub last_at: u64,
}

/// pack id → item id → progress
pub type Progress = BTreeMap<String, BTreeMap<String, ItemProgress>>;

#[derive(Debug, Default, Serialize, Deserialize)]
struct ProgressFile {
    version: u32,
    packs: Progress,
}

pub struct ProgressStore {
    path: PathBuf,
    lock: Mutex<()>,
}

impl ProgressStore {
    pub fn new(path: PathBuf) -> Self {
        Self { path, lock: Mutex::new(()) }
    }

    fn read(&self) -> ProgressFile {
        match fs::read(&self.path) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|_| {
                // Keep a corrupt file for inspection instead of silently overwriting it.
                let _ = fs::rename(&self.path, self.path.with_extension(format!("corrupt-{}.json", now_ms())));
                ProgressFile::default()
            }),
            Err(_) => ProgressFile::default(),
        }
    }

    pub fn load(&self) -> Progress {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        self.read().packs
    }

    pub fn record(&self, pack_id: &str, item_id: &str, outcome: Outcome) -> io::Result<ItemProgress> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut file = self.read();
        file.version = 1;
        let entry = file
            .packs
            .entry(pack_id.to_string())
            .or_default()
            .entry(item_id.to_string())
            .or_insert(ItemProgress { attempts: 0, good: 0, last_result: outcome, last_at: 0 });
        entry.attempts += 1;
        if outcome == Outcome::Good {
            entry.good += 1;
        }
        entry.last_result = outcome;
        entry.last_at = now_ms();
        let updated = entry.clone();

        // Atomic write: a crash mid-write must not destroy existing progress.
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(&file)?)?;
        fs::rename(&tmp, &self.path)?;
        Ok(updated)
    }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_and_persists_results() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("progress.json");
        let store = ProgressStore::new(path.clone());
        assert!(store.load().is_empty());
        store.record("p", "q1", Outcome::Bad).unwrap();
        let p = store.record("p", "q1", Outcome::Good).unwrap();
        assert_eq!((p.attempts, p.good, p.last_result), (2, 1, Outcome::Good));

        let reopened = ProgressStore::new(path);
        assert_eq!(reopened.load()["p"]["q1"], p);
    }

    #[test]
    fn corrupt_file_is_kept_aside() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("progress.json");
        fs::write(&path, b"{not json").unwrap();
        let store = ProgressStore::new(path);
        assert!(store.load().is_empty());
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1); // the renamed corrupt copy
    }
}
