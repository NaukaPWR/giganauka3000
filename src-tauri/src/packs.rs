//! Installed packs: import of `.gnpack` archives into the app data directory, listing and loading.

use crate::validate::{validate_pack, Issue, IssueKind};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, BufReader, Read};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::ZipArchive;

/// Refuse archives that unpack to more than this (zip bomb guard).
const MAX_UNPACKED_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// Errors returned to the UI. The UI maps `code` to Polish messages (src/i18n/pl.ts).
#[derive(Debug, Serialize)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum PackError {
    CannotRead { detail: String },
    NotZip,
    NoPackJson,
    InvalidJson { detail: String },
    TooLarge,
    Invalid { issues: Vec<Issue> },
    NotFound,
    Io { detail: String },
}

impl From<io::Error> for PackError {
    fn from(e: io::Error) -> Self {
        PackError::Io { detail: e.to_string() }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemRef {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub section: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackSummary {
    pub id: String,
    pub title: String,
    pub course: Option<String>,
    pub version: String,
    pub description: Option<String>,
    pub section_count: usize,
    pub items: Vec<ItemRef>,
}

impl PackSummary {
    pub fn from_value(pack: &Value) -> Self {
        Self::from_pack(pack)
    }

    fn from_pack(pack: &Value) -> Self {
        let s = |v: &Value| v.as_str().map(str::to_string);
        let items = pack["items"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|it| ItemRef {
                id: s(&it["id"]).unwrap_or_default(),
                kind: s(&it["type"]).unwrap_or_default(),
                section: s(&it["section"]).unwrap_or_default(),
            })
            .collect();
        PackSummary {
            id: s(&pack["meta"]["id"]).unwrap_or_default(),
            title: s(&pack["meta"]["title"]).unwrap_or_default(),
            course: s(&pack["meta"]["course"]),
            version: s(&pack["meta"]["version"]).unwrap_or_default(),
            description: s(&pack["meta"]["description"]),
            section_count: pack["sections"].as_array().map_or(0, Vec::len),
            items,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedPack {
    /// Absolute directory of the unpacked pack; the UI resolves asset paths against it.
    pub dir: String,
    pub pack: Value,
}

/// Junk that archivers add; never extracted and not treated as pack content.
pub fn is_junk(name: &str) -> bool {
    name.starts_with("__MACOSX/") || name.rsplit('/').next().is_some_and(|f| f == ".DS_Store" || f == "Thumbs.db")
}

/// Pack ids follow the schema pattern `^[a-z0-9][a-z0-9._-]{0,63}$`, which is also safe as a directory name.
pub fn is_valid_id(id: &str) -> bool {
    let mut chars = id.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_lowercase() || c.is_ascii_digit())
        && id.len() <= 64
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '-'))
}

pub fn unique_suffix() -> String {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    format!("{}-{nanos}", std::process::id())
}

#[derive(Clone)]
pub struct PackStore {
    root: PathBuf,
}

impl PackStore {
    pub fn new(root: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&root)?;
        Ok(Self { root })
    }

    /// Validates a `.gnpack` and installs it as `<root>/<meta.id>/`, replacing an older copy.
    pub fn import(&self, src: &Path) -> Result<PackSummary, PackError> {
        let (mut zip, files, pack) = open_archive(src)?;
        let issues = validate_pack(&pack, &files);
        if !issues.is_empty() {
            return Err(PackError::Invalid { issues });
        }
        let id = pack["meta"]["id"].as_str().unwrap_or_default().to_string();
        if !is_valid_id(&id) {
            // Unreachable after schema validation; kept as a guard for the directory name.
            return Err(PackError::Invalid { issues: vec![Issue::new(IssueKind::Schema, "meta.id", Some("pattern".into()))] });
        }

        let staging = self.root.join(format!(".import-{id}-{}", unique_suffix()));
        let result = extract(&mut zip, &files, &staging).and_then(|()| self.swap_in(&staging, &id));
        if result.is_err() {
            let _ = fs::remove_dir_all(&staging);
        }
        result?;
        Ok(PackSummary::from_pack(&pack))
    }

    fn swap_in(&self, staging: &Path, id: &str) -> Result<(), PackError> {
        let target = self.root.join(id);
        let old = self.root.join(format!(".old-{id}-{}", unique_suffix()));
        let had_old = target.exists();
        if had_old {
            fs::rename(&target, &old)?;
        }
        if let Err(e) = fs::rename(staging, &target) {
            if had_old {
                let _ = fs::rename(&old, &target);
            }
            return Err(e.into());
        }
        if had_old {
            let _ = fs::remove_dir_all(&old);
        }
        Ok(())
    }

    /// Installed packs, sorted by title. Unreadable directories are skipped.
    pub fn list(&self) -> Result<Vec<PackSummary>, PackError> {
        let mut out = Vec::new();
        for entry in fs::read_dir(&self.root)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || !entry.path().is_dir() {
                continue;
            }
            if let Ok(pack) = read_pack_json(&entry.path()) {
                out.push(PackSummary::from_pack(&pack));
            }
        }
        out.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
        Ok(out)
    }

    /// Deletes an installed pack. The directory is renamed first, so a half-deleted pack never
    /// shows up in the library.
    pub fn remove(&self, id: &str) -> Result<(), PackError> {
        let dir = self.root.join(id);
        if !is_valid_id(id) || !dir.is_dir() {
            return Err(PackError::NotFound);
        }
        let trash = self.root.join(format!(".removed-{id}-{}", unique_suffix()));
        fs::rename(&dir, &trash)?;
        let _ = fs::remove_dir_all(&trash);
        Ok(())
    }

    pub fn load(&self, id: &str) -> Result<LoadedPack, PackError> {
        if !is_valid_id(id) {
            return Err(PackError::NotFound);
        }
        let dir = self.root.join(id);
        if !dir.is_dir() {
            return Err(PackError::NotFound);
        }
        let pack = read_pack_json(&dir)?;
        Ok(LoadedPack { dir: dir.to_string_lossy().to_string(), pack })
    }
}

/// An opened `.gnpack`: archive, its file names (checked for unsafe paths and size) and `pack.json`.
/// Not validated against the schema; callers decide.
pub type OpenedArchive = (ZipArchive<BufReader<File>>, HashSet<String>, Value);

pub fn open_archive(src: &Path) -> Result<OpenedArchive, PackError> {
    let file = File::open(src).map_err(|e| PackError::CannotRead { detail: e.to_string() })?;
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|_| PackError::NotZip)?;

    let mut files: HashSet<String> = HashSet::new();
    let mut unsafe_paths = Vec::new();
    let mut total = 0u64;
    for i in 0..zip.len() {
        let f = zip.by_index(i).map_err(|_| PackError::NotZip)?;
        let Ok(name) = f.name().map(|n| n.to_string()) else {
            unsafe_paths.push(Issue::new(IssueKind::UnsafePath, format!("#{i}"), None));
            continue;
        };
        if f.is_dir() || is_junk(&name) {
            continue;
        }
        total = total.saturating_add(f.size());
        if f.enclosed_name().is_none() || name.contains('\\') || name.starts_with('/') {
            unsafe_paths.push(Issue::new(IssueKind::UnsafePath, name, None));
        } else {
            files.insert(name);
        }
    }
    if total > MAX_UNPACKED_BYTES {
        return Err(PackError::TooLarge);
    }
    if !unsafe_paths.is_empty() {
        return Err(PackError::Invalid { issues: unsafe_paths });
    }
    let pack: Value = {
        let mut entry = zip.by_name("pack.json").map_err(|_| PackError::NoPackJson)?;
        let mut buf = Vec::new();
        entry.read_to_end(&mut buf)?;
        serde_json::from_slice(&buf).map_err(|e| PackError::InvalidJson { detail: e.to_string() })?
    };
    Ok((zip, files, pack))
}

pub fn read_pack_json(dir: &Path) -> Result<Value, PackError> {
    let bytes = fs::read(dir.join("pack.json"))?;
    serde_json::from_slice(&bytes).map_err(|e| PackError::InvalidJson { detail: e.to_string() })
}

pub fn extract<R: io::Read + io::Seek>(zip: &mut ZipArchive<R>, files: &HashSet<String>, dest: &Path) -> Result<(), PackError> {
    fs::create_dir_all(dest)?;
    for name in files {
        let mut entry = zip.by_name(name).map_err(|_| PackError::NotZip)?;
        let rel = entry.enclosed_name().ok_or(PackError::NotZip)?;
        let out_path = dest.join(rel);
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let declared = entry.size();
        let mut out = File::create(&out_path)?;
        // Never write more than the archive declares, whatever the compressed stream claims.
        let written = io::copy(&mut (&mut entry).take(declared + 1), &mut out)?;
        if written > declared {
            return Err(PackError::TooLarge);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    fn repo_root() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf()
    }

    fn make_zip(dir: &Path, entries: &[(&str, &[u8])]) -> PathBuf {
        let path = dir.join("test.gnpack");
        let mut w = zip::ZipWriter::new(File::create(&path).unwrap());
        for (name, data) in entries {
            w.start_file(*name, SimpleFileOptions::default()).unwrap();
            w.write_all(data).unwrap();
        }
        w.finish().unwrap();
        path
    }

    #[test]
    fn removes_an_installed_pack_and_nothing_else() {
        let tmp = tempfile::tempdir().unwrap();
        let store = PackStore::new(tmp.path().join("packs")).unwrap();
        store.import(&repo_root().join("examples/demo-elektrotechnika.gnpack")).unwrap();
        assert!(matches!(store.remove("../packs"), Err(PackError::NotFound)));
        assert!(matches!(store.remove("brak"), Err(PackError::NotFound)));
        store.remove("demo-elektrotechnika").unwrap();
        assert!(store.list().unwrap().is_empty());
        assert_eq!(fs::read_dir(tmp.path().join("packs")).unwrap().count(), 0);
        assert!(matches!(store.load("demo-elektrotechnika"), Err(PackError::NotFound)));
    }

    #[test]
    fn imports_demo_pack_and_reimports_over_it() {
        let tmp = tempfile::tempdir().unwrap();
        let store = PackStore::new(tmp.path().join("packs")).unwrap();
        let demo = repo_root().join("examples/demo-elektrotechnika.gnpack");
        let s = store.import(&demo).unwrap_or_else(|e| panic!("{e:?}"));
        assert_eq!(s.id, "demo-elektrotechnika");
        assert_eq!(s.items.len(), 16);
        store.import(&demo).unwrap();
        let listed = store.list().unwrap();
        assert_eq!(listed.len(), 1);
        let loaded = store.load("demo-elektrotechnika").unwrap();
        assert!(Path::new(&loaded.dir).join("notes/obwody.md").is_file());
        // No staging or backup directories are left behind.
        assert_eq!(fs::read_dir(tmp.path().join("packs")).unwrap().count(), 1);
    }

    /// Real course pack lives outside the repo; skipped when absent (e.g. in CI).
    #[test]
    fn imports_private_oze_pack_if_present() {
        let Some(home) = std::env::var_os("HOME") else { return };
        let oze = Path::new(&home).join("Projekty/giganauka-paczki/pwr-w5-oze-1.0.0.gnpack");
        if !oze.exists() {
            return;
        }
        let tmp = tempfile::tempdir().unwrap();
        let store = PackStore::new(tmp.path().to_path_buf()).unwrap();
        let s = store.import(&oze).unwrap_or_else(|e| panic!("{e:?}"));
        assert_eq!(s.items.len(), 242);
    }

    #[test]
    fn rejects_non_zip_missing_pack_json_and_unsafe_paths() {
        let tmp = tempfile::tempdir().unwrap();
        let store = PackStore::new(tmp.path().join("packs")).unwrap();

        let txt = tmp.path().join("x.gnpack");
        fs::write(&txt, b"hello").unwrap();
        assert!(matches!(store.import(&txt), Err(PackError::NotZip)));

        let z = make_zip(tmp.path(), &[("notes/a.md", b"# a")]);
        assert!(matches!(store.import(&z), Err(PackError::NoPackJson)));

        let z = make_zip(tmp.path(), &[("pack.json", b"{}"), ("../evil.txt", b"x")]);
        match store.import(&z) {
            Err(PackError::Invalid { issues }) => assert_eq!(issues[0].kind, IssueKind::UnsafePath),
            other => panic!("{other:?}"),
        }
        assert!(!tmp.path().join("evil.txt").exists());
        assert!(store.list().unwrap().is_empty());
    }

    #[test]
    fn invalid_pack_is_not_installed() {
        let tmp = tempfile::tempdir().unwrap();
        let store = PackStore::new(tmp.path().join("packs")).unwrap();
        let z = make_zip(tmp.path(), &[("pack.json", br#"{"format":"giganauka/1"}"#)]);
        assert!(matches!(store.import(&z), Err(PackError::Invalid { .. })));
        assert!(matches!(store.load("anything"), Err(PackError::NotFound)));
        assert!(matches!(store.load("../etc"), Err(PackError::NotFound)));
    }
}
