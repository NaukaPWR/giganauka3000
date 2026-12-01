//! Pack editor workspace: drafts are unpacked pack folders under `<app data>/drafts/<key>/`.
//! A draft may be incomplete and is saved as it is; only the export must be a valid pack.

use crate::packs::{self, PackError, PackSummary};
use crate::validate::{validate_pack, Issue, IssueKind};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime, ZipWriter};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftSummary {
    pub key: String,
    pub id: String,
    pub title: String,
    pub version: String,
    pub items: usize,
    pub sections: usize,
    /// Last change of pack.json, unix ms.
    pub updated_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedDraft {
    pub key: String,
    pub dir: String,
    pub pack: Value,
    pub issues: Vec<Issue>,
}

#[derive(Debug, Clone, Copy, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Bump {
    None,
    Patch,
    Minor,
    Major,
}

/// `1.2.3` bumped; anything unparsable becomes `0.1.0`.
pub fn bump_version(version: &str, bump: Bump) -> String {
    let parts: Vec<u64> = version.split('.').filter_map(|p| p.parse().ok()).collect();
    let [major, minor, patch] = parts[..] else { return "0.1.0".into() };
    match bump {
        Bump::None => format!("{major}.{minor}.{patch}"),
        Bump::Patch => format!("{major}.{minor}.{}", patch + 1),
        Bump::Minor => format!("{major}.{}.0", minor + 1),
        Bump::Major => format!("{}.0.0", major + 1),
    }
}

/// Lowercase ASCII file name for an added asset: Polish letters folded, other characters → `-`.
pub fn safe_file_name(name: &str) -> String {
    let name = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, e),
        _ => (name, ""),
    };
    let fold = |c: char| match c {
        'ą' | 'Ą' => 'a',
        'ć' | 'Ć' => 'c',
        'ę' | 'Ę' => 'e',
        'ł' | 'Ł' => 'l',
        'ń' | 'Ń' => 'n',
        'ó' | 'Ó' => 'o',
        'ś' | 'Ś' => 's',
        'ź' | 'Ź' | 'ż' | 'Ż' => 'z',
        c => c.to_ascii_lowercase(),
    };
    let clean = |s: &str| {
        let mut out = String::new();
        for c in s.chars().map(fold) {
            if c.is_ascii_alphanumeric() || c == '_' {
                out.push(c);
            } else if !out.ends_with('-') {
                out.push('-');
            }
        }
        out.trim_matches('-').to_string()
    };
    let stem = clean(stem);
    let stem = if stem.is_empty() { "plik".to_string() } else { stem };
    let ext = clean(ext);
    if ext.is_empty() { stem } else { format!("{stem}.{ext}") }
}

/// A relative path inside a draft: no `..`, no absolute paths, forward slashes only.
fn safe_rel(rel: &str) -> Option<PathBuf> {
    if rel.is_empty() || rel.contains('\\') || rel.starts_with('/') {
        return None;
    }
    let path = Path::new(rel);
    path.components().all(|c| matches!(c, Component::Normal(_))).then(|| path.to_path_buf())
}

fn unsafe_path(rel: &str) -> PackError {
    PackError::Invalid { issues: vec![Issue::new(IssueKind::UnsafePath, rel, None)] }
}

/// All files of a draft as `/`-separated relative paths (pack.json included).
fn list_files(dir: &Path) -> io::Result<HashSet<String>> {
    fn walk(base: &Path, dir: &Path, out: &mut HashSet<String>) -> io::Result<()> {
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || packs::is_junk(&name) {
                continue;
            }
            if path.is_dir() {
                walk(base, &path, out)?;
            } else if let Ok(rel) = path.strip_prefix(base) {
                out.insert(rel.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/"));
            }
        }
        Ok(())
    }
    let mut out = HashSet::new();
    walk(dir, dir, &mut out)?;
    Ok(out)
}

fn copy_dir(src: &Path, dest: &Path) -> io::Result<()> {
    fs::create_dir_all(dest)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let from = entry.path();
        let to = dest.join(&name);
        if from.is_dir() {
            copy_dir(&from, &to)?;
        } else {
            fs::copy(&from, &to)?;
        }
    }
    Ok(())
}

fn mtime_ms(path: &Path) -> i64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as i64)
}

pub struct DraftStore {
    root: PathBuf,
}

impl DraftStore {
    pub fn new(root: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&root)?;
        Ok(Self { root })
    }

    fn dir(&self, key: &str) -> Result<PathBuf, PackError> {
        // Keys are generated here ("d" + digits/dashes); anything else is not ours.
        if !key.starts_with('d') || !key[1..].chars().all(|c| c.is_ascii_digit() || c == '-') || key.len() < 2 {
            return Err(PackError::NotFound);
        }
        let dir = self.root.join(key);
        if dir.is_dir() { Ok(dir) } else { Err(PackError::NotFound) }
    }

    fn new_key(&self) -> String {
        format!("d{}", packs::unique_suffix())
    }

    fn write_pack(dir: &Path, pack: &Value) -> Result<(), PackError> {
        let tmp = dir.join(".pack.json.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(pack).map_err(|e| PackError::Io { detail: e.to_string() })?)?;
        fs::rename(&tmp, dir.join("pack.json"))?;
        Ok(())
    }

    /// New pack with one empty section, version 0.1.0.
    pub fn create(&self, id: &str, title: &str, today: &str) -> Result<String, PackError> {
        let key = self.new_key();
        let dir = self.root.join(&key);
        fs::create_dir_all(dir.join("assets"))?;
        fs::create_dir_all(dir.join("notes"))?;
        let pack = json!({
            "format": "giganauka/1",
            "meta": { "id": id, "title": title, "version": "0.1.0", "language": "pl", "created": today },
            "sections": [{ "id": "dzial-1", "title": "Dział 1" }],
            "items": []
        });
        Self::write_pack(&dir, &pack)?;
        Ok(key)
    }

    /// Copy of an installed pack (its directory).
    pub fn copy_from_dir(&self, src: &Path) -> Result<String, PackError> {
        let key = self.new_key();
        let dir = self.root.join(&key);
        if let Err(e) = copy_dir(src, &dir) {
            let _ = fs::remove_dir_all(&dir);
            return Err(e.into());
        }
        Ok(key)
    }

    /// Unpacks a `.gnpack` (unsafe paths and size checked; the content may be invalid).
    pub fn open_file(&self, src: &Path) -> Result<String, PackError> {
        let (mut zip, files, _pack) = packs::open_archive(src)?;
        let key = self.new_key();
        let dir = self.root.join(&key);
        if let Err(e) = packs::extract(&mut zip, &files, &dir) {
            let _ = fs::remove_dir_all(&dir);
            return Err(e);
        }
        Ok(key)
    }

    pub fn list(&self) -> Result<Vec<DraftSummary>, PackError> {
        let mut out = Vec::new();
        for entry in fs::read_dir(&self.root)? {
            let entry = entry?;
            let key = entry.file_name().to_string_lossy().to_string();
            let Ok(dir) = self.dir(&key) else { continue };
            let Ok(pack) = packs::read_pack_json(&dir) else { continue };
            let s = PackSummary::from_value(&pack);
            out.push(DraftSummary {
                key,
                id: s.id,
                title: s.title,
                version: s.version,
                items: s.items.len(),
                sections: s.section_count,
                updated_at: mtime_ms(&dir.join("pack.json")),
            });
        }
        out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        Ok(out)
    }

    pub fn load(&self, key: &str) -> Result<LoadedDraft, PackError> {
        let dir = self.dir(key)?;
        let pack = packs::read_pack_json(&dir)?;
        let issues = validate_pack(&pack, &list_files(&dir)?);
        Ok(LoadedDraft { key: key.to_string(), dir: dir.to_string_lossy().to_string(), pack, issues })
    }

    /// Saves pack.json as it is and returns the validation issues.
    pub fn save(&self, key: &str, pack: &Value) -> Result<Vec<Issue>, PackError> {
        let dir = self.dir(key)?;
        Self::write_pack(&dir, pack)?;
        Ok(validate_pack(pack, &list_files(&dir)?))
    }

    pub fn delete(&self, key: &str) -> Result<(), PackError> {
        let dir = self.dir(key)?;
        fs::remove_dir_all(dir)?;
        Ok(())
    }

    /// Copies a file into `assets/` under a safe, unused name; returns its pack path (`assets/x.png`).
    pub fn add_asset(&self, key: &str, src: &Path) -> Result<String, PackError> {
        let dir = self.dir(key)?;
        let name = src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let name = safe_file_name(&name);
        let assets = dir.join("assets");
        fs::create_dir_all(&assets)?;
        let (stem, ext) = name.rsplit_once('.').map_or((name.as_str(), ""), |(s, e)| (s, e));
        let mut candidate = name.clone();
        let mut n = 2;
        while assets.join(&candidate).exists() {
            candidate = if ext.is_empty() { format!("{stem}-{n}") } else { format!("{stem}-{n}.{ext}") };
            n += 1;
        }
        fs::copy(src, assets.join(&candidate)).map_err(|e| PackError::CannotRead { detail: e.to_string() })?;
        Ok(format!("assets/{candidate}"))
    }

    /// Notes are the only text files the editor writes.
    pub fn write_note(&self, key: &str, rel: &str, text: &str) -> Result<(), PackError> {
        let dir = self.dir(key)?;
        let path = safe_rel(rel).filter(|_| rel.ends_with(".md")).ok_or_else(|| unsafe_path(rel))?;
        let full = dir.join(path);
        if let Some(parent) = full.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(full, text)?;
        Ok(())
    }

    pub fn read_note(&self, key: &str, rel: &str) -> Result<String, PackError> {
        let dir = self.dir(key)?;
        let path = safe_rel(rel).ok_or_else(|| unsafe_path(rel))?;
        match fs::read_to_string(dir.join(path)) {
            Ok(s) => Ok(s),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(String::new()),
            Err(e) => Err(e.into()),
        }
    }

    /// Validates, bumps the version, sets `meta.updated` and writes a deterministic `.gnpack`
    /// (sorted entries, fixed timestamps), like tools/build_pack.py. Refuses an invalid pack.
    pub fn export(&self, key: &str, dest: &Path, bump: Bump, today: &str) -> Result<PackSummary, PackError> {
        let dir = self.dir(key)?;
        let mut pack = packs::read_pack_json(&dir)?;
        let version = pack["meta"]["version"].as_str().unwrap_or("0.0.0").to_string();
        pack["meta"]["version"] = json!(bump_version(&version, bump));
        if bump != Bump::None {
            pack["meta"]["updated"] = json!(today);
        }
        let files = list_files(&dir)?;
        let issues = validate_pack(&pack, &files);
        if !issues.is_empty() {
            return Err(PackError::Invalid { issues });
        }
        Self::write_pack(&dir, &pack)?;

        let mut names: Vec<&String> = files.iter().collect();
        names.sort();
        let tmp = dest.with_extension("gnpack.tmp");
        let result = (|| -> Result<(), PackError> {
            let mut zip = ZipWriter::new(File::create(&tmp).map_err(|e| PackError::CannotRead { detail: e.to_string() })?);
            let stamp = DateTime::from_date_and_time(2020, 1, 1, 0, 0, 0).map_err(|e| PackError::Io { detail: e.to_string() })?;
            let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated).last_modified_time(stamp);
            for name in names {
                zip.start_file(name.as_str(), options).map_err(|e| PackError::Io { detail: e.to_string() })?;
                zip.write_all(&fs::read(dir.join(name))?)?;
            }
            zip.finish().map_err(|e| PackError::Io { detail: e.to_string() })?;
            fs::rename(&tmp, dest)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        result?;
        Ok(PackSummary::from_value(&pack))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::packs::PackStore;

    fn demo_dir() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("examples/demo")
    }

    #[test]
    fn versions_and_file_names() {
        assert_eq!(bump_version("1.2.3", Bump::Patch), "1.2.4");
        assert_eq!(bump_version("1.2.3", Bump::Minor), "1.3.0");
        assert_eq!(bump_version("1.2.3", Bump::Major), "2.0.0");
        assert_eq!(bump_version("1.2.3", Bump::None), "1.2.3");
        assert_eq!(bump_version("nonsense", Bump::Patch), "0.1.0");
        assert_eq!(safe_file_name("Schemat Łącznika (v2).PNG"), "schemat-lacznika-v2.png");
        assert_eq!(safe_file_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_file_name(".hidden"), "hidden");
        assert_eq!(safe_file_name("żółw"), "zolw");
        assert!(safe_rel("notes/a.md").is_some());
        for bad in ["../x.md", "/abs.md", "notes/../../x.md", "a\\b.md", ""] {
            assert!(safe_rel(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn draft_round_trip_exports_an_importable_deterministic_pack() {
        let tmp = tempfile::tempdir().unwrap();
        let drafts = DraftStore::new(tmp.path().join("drafts")).unwrap();
        let key = drafts.copy_from_dir(&demo_dir()).unwrap();
        let loaded = drafts.load(&key).unwrap();
        assert!(loaded.issues.is_empty(), "{:?}", loaded.issues);

        // Edit: change the title, add a note and an asset.
        let mut pack = loaded.pack.clone();
        pack["meta"]["title"] = json!("Zmieniony tytuł");
        drafts.write_note(&key, "notes/nowy.md", "# Nowy").unwrap();
        pack["sections"][0]["notes"] = json!("notes/nowy.md");
        let src = tmp.path().join("Mój Obrazek.SVG");
        fs::write(&src, b"<svg xmlns='http://www.w3.org/2000/svg'/>").unwrap();
        let asset = drafts.add_asset(&key, &src).unwrap();
        assert_eq!(asset, "assets/moj-obrazek.svg");
        assert_eq!(drafts.add_asset(&key, &src).unwrap(), "assets/moj-obrazek-2.svg");
        pack["meta"]["cover"] = json!(asset);
        assert!(drafts.save(&key, &pack).unwrap().is_empty());
        assert_eq!(drafts.read_note(&key, "notes/nowy.md").unwrap(), "# Nowy");
        assert!(drafts.write_note(&key, "../evil.md", "x").is_err());
        assert!(drafts.write_note(&key, "notes/x.txt", "x").is_err());

        let out = tmp.path().join("out.gnpack");
        let version = pack["meta"]["version"].as_str().unwrap().to_string();
        let summary = drafts.export(&key, &out, Bump::Minor, "2026-12-01").unwrap();
        assert_eq!(summary.version, bump_version(&version, Bump::Minor));

        // The exported file imports cleanly and keeps the edits.
        let store = PackStore::new(tmp.path().join("packs")).unwrap();
        let imported = store.import(&out).unwrap();
        assert_eq!(imported.title, "Zmieniony tytuł");

        // Same content → identical archive.
        let first = fs::read(&out).unwrap();
        drafts.export(&key, &out, Bump::None, "2026-12-01").unwrap();
        assert_eq!(first, fs::read(&out).unwrap());

        // Drafts are listed, can be deleted, and unknown keys are refused.
        assert_eq!(drafts.list().unwrap().len(), 1);
        assert!(drafts.load("../packs").is_err());
        drafts.delete(&key).unwrap();
        assert!(drafts.list().unwrap().is_empty());
    }

    #[test]
    fn invalid_drafts_save_but_do_not_export() {
        let tmp = tempfile::tempdir().unwrap();
        let drafts = DraftStore::new(tmp.path().join("drafts")).unwrap();
        let key = drafts.create("nowa-paczka", "Nowa", "2026-12-01").unwrap();
        let mut pack = drafts.load(&key).unwrap().pack;
        pack["items"] = json!([{ "id": "q1", "section": "brak", "type": "mcq", "q": "?", "options": ["a", "b"], "correct": [5] }]);
        let issues = drafts.save(&key, &pack).unwrap();
        assert!(issues.iter().any(|i| i.kind == IssueKind::UnknownSection), "{issues:?}");
        let out = tmp.path().join("x.gnpack");
        assert!(matches!(drafts.export(&key, &out, Bump::Patch, "2026-12-01"), Err(PackError::Invalid { .. })));
        assert!(!out.exists());
        // Opening the exported demo file as a draft works too.
        let key2 = drafts.open_file(&Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("examples/demo-elektrotechnika.gnpack")).unwrap();
        assert!(drafts.load(&key2).unwrap().issues.is_empty());
    }
}
