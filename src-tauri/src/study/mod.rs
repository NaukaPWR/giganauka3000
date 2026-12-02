//! Learning progress in a local SQLite database: Leitner boxes per question, answer history
//! (for XP, streak, study time and statistics) and earned badges.
//! Replaces the M1 `progress.json`, which is imported once and renamed to `progress.json.migrated`.

pub mod exam;
pub mod rules;

use crate::packs::PackError;
use chrono::{DateTime, Local, NaiveDate};
use rules::{Card, Level, Outcome};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;
use std::sync::Mutex;

/// Daily goal in minutes (the mockups' "Cel dnia").
pub const GOAL_MINUTES: u32 = 20;

const SCHEMA_VERSION: i64 = 1;
const DATE_FMT: &str = "%Y-%m-%d";

impl From<rusqlite::Error> for PackError {
    fn from(e: rusqlite::Error) -> Self {
        PackError::Io { detail: e.to_string() }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ItemState {
    #[serde(rename = "box")]
    pub leitner_box: u8,
    /// Next review day, `YYYY-MM-DD` (local time).
    pub due: String,
    pub attempts: u32,
    pub good: u32,
    pub last_result: Outcome,
    /// Unix time in milliseconds.
    pub last_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub xp: u64,
    pub level: Level,
    pub streak: u32,
    /// Local date the numbers below refer to, `YYYY-MM-DD`.
    pub today: String,
    pub today_minutes: u32,
    pub goal_minutes: u32,
    pub today_answers: u32,
    pub today_xp: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Badge {
    /// `streak7`, `flashcards100`, `xp1000` or `section:<pack>/<section>`.
    pub id: String,
    pub earned_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyState {
    /// pack id → item id → state
    pub items: BTreeMap<String, BTreeMap<String, ItemState>>,
    pub stats: Stats,
    pub badges: Vec<Badge>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordResult {
    pub item: ItemState,
    pub xp: u32,
    pub level_up: bool,
    pub stats: Stats,
    pub new_badges: Vec<Badge>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DayActivity {
    pub day: String,
    pub answers: u32,
    pub good: u32,
    pub xp: u64,
    pub minutes: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamRecord {
    pub id: i64,
    pub pack_id: String,
    pub finished_at: i64,
    pub duration_secs: u32,
    pub questions: u32,
    pub percent: f64,
    pub grade: String,
    pub passed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamResult {
    pub exam: ExamRecord,
    /// Highest grade on the scale.
    pub top: bool,
    /// New Leitner state of the answered questions.
    pub items: BTreeMap<String, ItemState>,
    pub xp: u32,
    pub level_up: bool,
    pub stats: Stats,
    pub new_badges: Vec<Badge>,
}

/// Everything the friends summary needs from the local database (SPEC §5a).
#[derive(Debug, Clone, PartialEq)]
pub struct SocialSnapshot {
    pub xp_total: u64,
    pub level: u32,
    /// XP since Monday (local time).
    pub week_xp: u64,
    pub week_start: NaiveDate,
    pub streak: u32,
    pub best_streak: u32,
    /// Earned badge ids (`streak7`, `section:<pack>/<section>`, …).
    pub badges: Vec<String>,
    /// pack id → item id → Leitner box
    pub boxes: BTreeMap<String, BTreeMap<String, u8>>,
    /// pack id → last day with an answer (YYYY-MM-DD)
    pub last_studied: BTreeMap<String, String>,
    /// Newest first: (unix ms, text)
    pub recent: Vec<(i64, String)>,
}

/// How many recent-activity notes are kept locally (the summary shares at most 5).
const RECENT_KEEP: i64 = 20;

/// What the store needs to know about the answered question (taken from the pack, not the UI).
pub struct AnsweredItem<'a> {
    pub pack_id: &'a str,
    pub item_id: &'a str,
    pub item_type: &'a str,
    pub difficulty: Option<u8>,
    pub section_id: &'a str,
    /// All question ids of the item's section, for the "section mastered" badge.
    pub section_items: &'a [String],
}

pub struct StudyStore {
    conn: Mutex<Connection>,
    db_path: std::path::PathBuf,
}

/// Settings tied to this computer's GitHub sign-in: never written into a backup, kept on restore.
const LOCAL_ONLY_SETTINGS: [&str; 3] = ["setting.github_login", "setting.github_name", "setting.published_at"];

fn fmt_day(d: NaiveDate) -> String {
    d.format(DATE_FMT).to_string()
}

fn parse_day(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, DATE_FMT).ok()
}

fn local_day(ms: i64) -> NaiveDate {
    DateTime::from_timestamp_millis(ms)
        .map(|t| t.with_timezone(&Local).date_naive())
        .unwrap_or_else(|| Local::now().date_naive())
}

impl StudyStore {
    /// Opens (or creates) the database. If `legacy_json` exists and was never imported,
    /// its progress is imported and the file renamed to `*.migrated`.
    pub fn open(db_path: &Path, legacy_json: Option<&Path>) -> Result<Self, PackError> {
        let mut conn = Connection::open(db_path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        init_schema(&conn)?;
        if let Some(json) = legacy_json {
            import_legacy(&mut conn, json)?;
        }
        Ok(Self { conn: Mutex::new(conn), db_path: db_path.to_path_buf() })
    }

    /// Writes a consistent copy of the learning progress to `dest` (an SQLite file, `.gnpostep`).
    /// GitHub identity settings of this computer are left out; tokens are never in the database.
    pub fn export_backup(&self, dest: &Path) -> Result<(), PackError> {
        let tmp = dest.with_extension("gnpostep.tmp");
        let _ = fs::remove_file(&tmp);
        {
            let conn = self.conn();
            conn.execute("VACUUM INTO ?1", params![tmp.to_string_lossy()])?;
        }
        let copy = Connection::open(&tmp)?;
        for key in LOCAL_ONLY_SETTINGS {
            copy.execute("DELETE FROM meta WHERE key = ?1", params![key])?;
        }
        copy.execute("INSERT INTO meta (key, value) VALUES ('backup', '1') ON CONFLICT (key) DO UPDATE SET value = excluded.value", [])?;
        drop(copy);
        fs::rename(&tmp, dest)?;
        Ok(())
    }

    /// Replaces the progress with a backup made by `export_backup`. The current database is first
    /// copied next to it (`study.db.przed-importem-<stamp>`); returns that path.
    pub fn import_backup(&self, src: &Path, stamp: &str) -> Result<std::path::PathBuf, PackError> {
        let bad = |what: &str| PackError::InvalidJson { detail: what.to_string() };
        let backup = Connection::open_with_flags(src, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| bad("notBackup"))?;
        let version: Option<String> = backup
            .query_row("SELECT value FROM meta WHERE key = 'schema_version'", [], |r| r.get(0))
            .optional()
            .map_err(|_| bad("notBackup"))?;
        let Some(version) = version.and_then(|v| v.parse::<i64>().ok()) else { return Err(bad("notBackup")) };
        if version > SCHEMA_VERSION {
            return Err(bad("newerBackup"));
        }
        for table in ["items", "answers"] {
            let ok: i64 = backup
                .query_row("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1", params![table], |r| r.get(0))
                .map_err(|_| bad("notBackup"))?;
            if ok == 0 {
                return Err(bad("notBackup"));
            }
        }

        let mut conn = self.conn();
        let saved = self.db_path.with_file_name(format!(
            "{}.przed-importem-{stamp}",
            self.db_path.file_name().map_or("study.db".into(), |n| n.to_string_lossy().to_string())
        ));
        let _ = fs::remove_file(&saved);
        conn.execute("VACUUM INTO ?1", params![saved.to_string_lossy()])?;
        let keep: Vec<(String, String)> = LOCAL_ONLY_SETTINGS
            .iter()
            .filter_map(|k| conn.query_row("SELECT key, value FROM meta WHERE key = ?1", params![k], |r| Ok((r.get(0)?, r.get(1)?))).ok())
            .collect();
        {
            let b = rusqlite::backup::Backup::new(&backup, &mut conn)?;
            b.run_to_completion(256, std::time::Duration::from_millis(0), None)?;
        }
        // Older backups may lack newer tables; this computer's sign-in stays as it was.
        init_schema(&conn)?;
        conn.execute("DELETE FROM meta WHERE key = 'backup'", [])?;
        for k in LOCAL_ONLY_SETTINGS {
            conn.execute("DELETE FROM meta WHERE key = ?1", params![k])?;
        }
        for (k, v) in keep {
            conn.execute("INSERT INTO meta (key, value) VALUES (?1, ?2)", params![k, v])?;
        }
        Ok(saved)
    }

    fn conn(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn state(&self, today: NaiveDate) -> Result<StudyState, PackError> {
        let conn = self.conn();
        let mut items: BTreeMap<String, BTreeMap<String, ItemState>> = BTreeMap::new();
        let mut stmt = conn.prepare("SELECT pack_id, item_id, box, due, attempts, good, last_result, last_at FROM items")?;
        let rows = stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, row_to_state(r, 2)?))
        })?;
        for row in rows {
            let (pack, item, state) = row?;
            items.entry(pack).or_default().insert(item, state);
        }
        Ok(StudyState { items, stats: stats(&conn, today)?, badges: badges(&conn)? })
    }

    pub fn record(&self, item: &AnsweredItem, outcome: Outcome, combo: u32, at_ms: i64, today: NaiveDate) -> Result<RecordResult, PackError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let level_before = level_of(&tx)?;
        let (state, xp) = record_in(&tx, item, outcome, combo, at_ms, today)?;
        let stats = stats(&tx, today)?;
        let new_badges = award_badges(&tx, Some(item), &stats, at_ms)?;
        tx.commit()?;
        Ok(RecordResult { item: state, xp, level_up: stats.level.level > level_before, stats, new_badges })
    }

    /// Stores a finished exam. Answered questions go through the normal Leitner/XP path (no combo
    /// bonus); unanswered ones only count as 0 points. `points` per answer: good 1, almost ½, bad 0.
    pub fn record_exam(
        &self,
        pack_id: &str,
        answers: &[(AnsweredItem, Option<Outcome>)],
        grading: &[exam::Threshold],
        duration_secs: u32,
        at_ms: i64,
        today: NaiveDate,
    ) -> Result<ExamResult, PackError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let level_before = level_of(&tx)?;
        let mut items = BTreeMap::new();
        let mut xp = 0;
        let mut points = 0.0;
        for (item, outcome) in answers {
            let Some(outcome) = *outcome else { continue };
            points += match outcome {
                Outcome::Good => 1.0,
                Outcome::Almost => 0.5,
                Outcome::Bad => 0.0,
            };
            let (state, gained) = record_in(&tx, item, outcome, 0, at_ms, today)?;
            xp += gained;
            items.insert(item.item_id.to_string(), state);
        }
        let questions = answers.len().max(1);
        let percent = (points * 1000.0 / questions as f64).round() / 10.0;
        let (idx, grade) = exam::grade_for(percent, grading);
        let passed = idx > 0;
        let top = grading.len() > 1 && idx == grading.len() - 1;
        tx.execute(
            "INSERT INTO exams (pack_id, finished_at, duration_secs, questions, percent, grade, passed) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![pack_id, at_ms, duration_secs, answers.len() as u32, percent, grade, passed],
        )?;
        let id = tx.last_insert_rowid();

        let stats = stats(&tx, today)?;
        let mut new_badges = Vec::new();
        for (item, outcome) in answers {
            if outcome.is_some() {
                new_badges.extend(award_badges(&tx, Some(item), &stats, at_ms)?);
            }
        }
        if answers.iter().all(|(_, o)| o.is_none()) {
            new_badges.extend(award_badges(&tx, None, &stats, at_ms)?);
        }
        if passed {
            new_badges.extend(insert_badge(&tx, "examPassed", at_ms)?);
        }
        if top {
            new_badges.extend(insert_badge(&tx, "examTop", at_ms)?);
        }
        tx.commit()?;
        Ok(ExamResult {
            exam: ExamRecord {
                id,
                pack_id: pack_id.to_string(),
                finished_at: at_ms,
                duration_secs,
                questions: answers.len() as u32,
                percent,
                grade,
                passed,
            },
            top,
            items,
            xp,
            level_up: stats.level.level > level_before,
            stats,
            new_badges,
        })
    }

    pub fn social_snapshot(&self, today: NaiveDate) -> Result<SocialSnapshot, PackError> {
        let conn = self.conn();
        let st = stats(&conn, today)?;
        let week_start = today - chrono::Days::new(u64::from(chrono::Datelike::weekday(&today).num_days_from_monday()));
        let week_xp: i64 = conn.query_row("SELECT COALESCE(SUM(xp), 0) FROM answers WHERE day >= ?1", params![fmt_day(week_start)], |r| r.get(0))?;
        let mut stmt = conn.prepare("SELECT DISTINCT day FROM answers")?;
        let days: BTreeSet<NaiveDate> = stmt
            .query_map([], |r| r.get::<_, String>(0))?
            .filter_map(|d| d.ok().and_then(|d| parse_day(&d)))
            .collect();
        let mut boxes: BTreeMap<String, BTreeMap<String, u8>> = BTreeMap::new();
        let mut stmt = conn.prepare("SELECT pack_id, item_id, box FROM items")?;
        for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, u8>(2)?)))? {
            let (pack, item, b) = row?;
            boxes.entry(pack).or_default().insert(item, b);
        }
        let mut stmt = conn.prepare("SELECT pack_id, MAX(day) FROM answers GROUP BY pack_id")?;
        let last_studied = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
            .collect::<Result<BTreeMap<_, _>, _>>()?;
        let mut stmt = conn.prepare("SELECT at, text FROM social_recent ORDER BY at DESC, id DESC LIMIT 5")?;
        let recent = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
        Ok(SocialSnapshot {
            xp_total: st.xp,
            level: st.level.level,
            week_xp: u64::try_from(week_xp).unwrap_or(0),
            week_start,
            streak: st.streak,
            best_streak: rules::best_streak(&days).max(st.streak),
            badges: badges(&conn)?.into_iter().map(|b| b.id).collect(),
            boxes,
            last_studied,
            recent,
        })
    }

    /// Remembers a short activity note for the friends feed (kept locally, last 20).
    pub fn add_recent(&self, at_ms: i64, text: &str) -> Result<(), PackError> {
        let conn = self.conn();
        conn.execute("INSERT INTO social_recent (at, text) VALUES (?1, ?2)", params![at_ms, text])?;
        conn.execute(
            "DELETE FROM social_recent WHERE id NOT IN (SELECT id FROM social_recent ORDER BY at DESC, id DESC LIMIT ?1)",
            params![RECENT_KEEP],
        )?;
        Ok(())
    }

    /// Small local settings (sharing switch, display name, cached GitHub login).
    /// Forgets the learning progress of one pack: Leitner boxes and exam history. Answers stay,
    /// because XP, the streak and the activity chart are counted from them; badges stay too.
    pub fn forget_pack(&self, pack_id: &str) -> Result<(), PackError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM items WHERE pack_id = ?1", params![pack_id])?;
        tx.execute("DELETE FROM exams WHERE pack_id = ?1", params![pack_id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn setting(&self, key: &str) -> Result<Option<String>, PackError> {
        let conn = self.conn();
        Ok(conn.query_row("SELECT value FROM meta WHERE key = ?1", params![format!("setting.{key}")], |r| r.get(0)).optional()?)
    }

    pub fn set_setting(&self, key: &str, value: Option<&str>) -> Result<(), PackError> {
        let conn = self.conn();
        let k = format!("setting.{key}");
        match value {
            Some(v) => conn.execute("INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value", params![k, v])?,
            None => conn.execute("DELETE FROM meta WHERE key = ?1", params![k])?,
        };
        Ok(())
    }

    /// Recent exams, newest first; all packs when `pack_id` is None.
    pub fn exams(&self, pack_id: Option<&str>, limit: u32) -> Result<Vec<ExamRecord>, PackError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, pack_id, finished_at, duration_secs, questions, percent, grade, passed FROM exams
             WHERE ?1 IS NULL OR pack_id = ?1 ORDER BY finished_at DESC, id DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![pack_id, limit], |r| {
            Ok(ExamRecord {
                id: r.get(0)?,
                pack_id: r.get(1)?,
                finished_at: r.get(2)?,
                duration_secs: r.get(3)?,
                questions: r.get(4)?,
                percent: r.get(5)?,
                grade: r.get(6)?,
                passed: r.get(7)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Per-day activity for the last `days` days, oldest first (days without answers included).
    pub fn activity(&self, days: u32, today: NaiveDate) -> Result<Vec<DayActivity>, PackError> {
        let conn = self.conn();
        let start = today - chrono::Days::new(u64::from(days.max(1) - 1));
        let mut by_day: BTreeMap<String, (u32, u32, u64, Vec<i64>)> = BTreeMap::new();
        let mut stmt = conn.prepare("SELECT day, outcome, xp, at FROM answers WHERE day >= ?1 AND day <= ?2")?;
        let rows = stmt.query_map(params![fmt_day(start), fmt_day(today)], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?, r.get::<_, i64>(3)?))
        })?;
        for row in rows {
            let (day, outcome, xp, at) = row?;
            let e = by_day.entry(day).or_default();
            e.0 += 1;
            e.1 += u32::from(outcome == "good");
            e.2 += u64::try_from(xp).unwrap_or(0);
            e.3.push(at);
        }
        Ok(start
            .iter_days()
            .take_while(|d| *d <= today)
            .map(|d| {
                let key = fmt_day(d);
                let (answers, good, xp, times) = by_day.remove(&key).unwrap_or_default();
                DayActivity { day: key, answers, good, xp, minutes: (rules::active_seconds(&times) / 60) as u32 }
            })
            .collect())
    }
}

/// Schedules one answer and stores it in the history. Returns the new state and XP gained.
fn record_in(conn: &Connection, item: &AnsweredItem, outcome: Outcome, combo: u32, at_ms: i64, today: NaiveDate) -> rusqlite::Result<(ItemState, u32)> {
    let prev: Option<ItemState> = conn
        .query_row(
            "SELECT box, due, attempts, good, last_result, last_at FROM items WHERE pack_id = ?1 AND item_id = ?2",
            params![item.pack_id, item.item_id],
            |r| row_to_state(r, 0),
        )
        .optional()?;
    let prev_card = prev.as_ref().and_then(|s| Some(Card { leitner_box: s.leitner_box, due: parse_day(&s.due)? }));
    let card = rules::schedule(prev_card, outcome, today);
    let state = ItemState {
        leitner_box: card.leitner_box,
        due: fmt_day(card.due),
        attempts: prev.as_ref().map_or(0, |p| p.attempts) + 1,
        good: prev.as_ref().map_or(0, |p| p.good) + u32::from(outcome == Outcome::Good),
        last_result: outcome,
        last_at: at_ms,
    };
    conn.execute(
        "INSERT INTO items (pack_id, item_id, box, due, attempts, good, last_result, last_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT (pack_id, item_id) DO UPDATE SET
           box = excluded.box, due = excluded.due, attempts = excluded.attempts, good = excluded.good,
           last_result = excluded.last_result, last_at = excluded.last_at",
        params![item.pack_id, item.item_id, state.leitner_box, state.due, state.attempts, state.good, outcome.as_str(), at_ms],
    )?;
    let xp = rules::answer_xp(item.item_type, item.difficulty, outcome, combo);
    conn.execute(
        "INSERT INTO answers (pack_id, item_id, item_type, outcome, at, day, xp) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![item.pack_id, item.item_id, item.item_type, outcome.as_str(), at_ms, fmt_day(today), xp],
    )?;
    Ok((state, xp))
}

fn init_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS items (
           pack_id TEXT NOT NULL,
           item_id TEXT NOT NULL,
           box INTEGER NOT NULL CHECK (box BETWEEN 1 AND 5),
           due TEXT NOT NULL,
           attempts INTEGER NOT NULL,
           good INTEGER NOT NULL,
           last_result TEXT NOT NULL,
           last_at INTEGER NOT NULL,
           PRIMARY KEY (pack_id, item_id)
         );
         CREATE TABLE IF NOT EXISTS answers (
           id INTEGER PRIMARY KEY,
           pack_id TEXT NOT NULL,
           item_id TEXT NOT NULL,
           item_type TEXT NOT NULL,
           outcome TEXT NOT NULL,
           at INTEGER NOT NULL,
           day TEXT NOT NULL,
           xp INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS answers_day ON answers (day);
         CREATE TABLE IF NOT EXISTS badges (id TEXT PRIMARY KEY, earned_at INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS social_recent (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, text TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS exams (
           id INTEGER PRIMARY KEY,
           pack_id TEXT NOT NULL,
           finished_at INTEGER NOT NULL,
           duration_secs INTEGER NOT NULL,
           questions INTEGER NOT NULL,
           percent REAL NOT NULL,
           grade TEXT NOT NULL,
           passed INTEGER NOT NULL
         );",
    )?;
    conn.execute(
        "INSERT INTO meta (key, value) VALUES ('schema_version', ?1) ON CONFLICT (key) DO NOTHING",
        params![SCHEMA_VERSION.to_string()],
    )?;
    Ok(())
}

fn row_to_state(r: &rusqlite::Row, first: usize) -> rusqlite::Result<ItemState> {
    let last: String = r.get(first + 4)?;
    Ok(ItemState {
        leitner_box: r.get(first)?,
        due: r.get(first + 1)?,
        attempts: r.get(first + 2)?,
        good: r.get(first + 3)?,
        last_result: Outcome::parse(&last).unwrap_or(Outcome::Bad),
        last_at: r.get(first + 5)?,
    })
}

fn total_xp(conn: &Connection) -> rusqlite::Result<u64> {
    let xp: i64 = conn.query_row("SELECT COALESCE(SUM(xp), 0) FROM answers", [], |r| r.get(0))?;
    Ok(u64::try_from(xp).unwrap_or(0))
}

fn level_of(conn: &Connection) -> rusqlite::Result<u32> {
    Ok(rules::level_for(total_xp(conn)?).level)
}

fn stats(conn: &Connection, today: NaiveDate) -> rusqlite::Result<Stats> {
    let xp = total_xp(conn)?;
    let mut stmt = conn.prepare("SELECT DISTINCT day FROM answers")?;
    let days: BTreeSet<NaiveDate> = stmt
        .query_map([], |r| r.get::<_, String>(0))?
        .filter_map(|d| d.ok().and_then(|d| parse_day(&d)))
        .collect();
    let mut stmt = conn.prepare("SELECT at, xp FROM answers WHERE day = ?1")?;
    let today_rows: Vec<(i64, i64)> = stmt
        .query_map(params![fmt_day(today)], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let times: Vec<i64> = today_rows.iter().map(|(t, _)| *t).collect();
    Ok(Stats {
        xp,
        level: rules::level_for(xp),
        streak: rules::streak(&days, today),
        today: fmt_day(today),
        today_minutes: (rules::active_seconds(&times) / 60) as u32,
        goal_minutes: GOAL_MINUTES,
        today_answers: today_rows.len() as u32,
        today_xp: today_rows.iter().map(|(_, x)| u64::try_from(*x).unwrap_or(0)).sum(),
    })
}

fn badges(conn: &Connection) -> rusqlite::Result<Vec<Badge>> {
    let mut stmt = conn.prepare("SELECT id, earned_at FROM badges ORDER BY earned_at, id")?;
    stmt.query_map([], |r| Ok(Badge { id: r.get(0)?, earned_at: r.get(1)? }))?.collect()
}

fn insert_badge(conn: &Connection, id: &str, at_ms: i64) -> rusqlite::Result<Option<Badge>> {
    let inserted = conn.execute("INSERT INTO badges (id, earned_at) VALUES (?1, ?2) ON CONFLICT (id) DO NOTHING", params![id, at_ms])?;
    Ok((inserted > 0).then(|| Badge { id: id.to_string(), earned_at: at_ms }))
}

/// Checks badge conditions after an answer and stores the ones earned now.
fn award_badges(conn: &Connection, item: Option<&AnsweredItem>, stats: &Stats, at_ms: i64) -> rusqlite::Result<Vec<Badge>> {
    let mut candidates: Vec<String> = Vec::new();
    if stats.streak >= 7 {
        candidates.push("streak7".into());
    }
    if stats.xp >= 1000 {
        candidates.push("xp1000".into());
    }
    if item.is_some_and(|i| i.item_type == "flashcard") {
        let n: i64 = conn.query_row("SELECT COUNT(*) FROM answers WHERE item_type = 'flashcard'", [], |r| r.get(0))?;
        if n >= 100 {
            candidates.push("flashcards100".into());
        }
    }
    if let Some(item) = item.filter(|i| !i.section_items.is_empty()) {
        let mut stmt = conn.prepare("SELECT box FROM items WHERE pack_id = ?1 AND item_id = ?2")?;
        let mut all_top = true;
        for id in item.section_items {
            let b: Option<u8> = stmt.query_row(params![item.pack_id, id], |r| r.get(0)).optional()?;
            if b != Some(rules::MAX_BOX) {
                all_top = false;
                break;
            }
        }
        if all_top {
            candidates.push(format!("section:{}/{}", item.pack_id, item.section_id));
        }
    }
    let mut earned = Vec::new();
    for id in candidates {
        earned.extend(insert_badge(conn, &id, at_ms)?);
    }
    Ok(earned)
}

// ------------------------------------------------------------------ M1 progress.json import

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyItem {
    attempts: u32,
    good: u32,
    last_result: Outcome,
    last_at: i64,
}

#[derive(Deserialize)]
struct LegacyFile {
    packs: BTreeMap<String, BTreeMap<String, LegacyItem>>,
}

/// Imports M1 progress once: last answer good → box 2, otherwise box 1; due from the last answer day.
/// No answer history existed, so no XP is granted for it.
fn import_legacy(conn: &mut Connection, json: &Path) -> Result<(), PackError> {
    if !json.exists() {
        return Ok(());
    }
    let done: Option<String> = conn
        .query_row("SELECT value FROM meta WHERE key = 'legacy_imported'", [], |r| r.get(0))
        .optional()?;
    if done.is_some() {
        return Ok(());
    }
    let Ok(file) = serde_json::from_slice::<LegacyFile>(&fs::read(json)?) else {
        // Unreadable legacy file: leave it in place for inspection, start fresh.
        return Ok(());
    };
    let tx = conn.transaction()?;
    for (pack, items) in &file.packs {
        for (item, p) in items {
            let day = local_day(p.last_at);
            let leitner_box: u8 = if p.last_result == Outcome::Good { 2 } else { 1 };
            let due = day + chrono::Days::new(rules::interval(leitner_box));
            tx.execute(
                "INSERT INTO items (pack_id, item_id, box, due, attempts, good, last_result, last_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT (pack_id, item_id) DO NOTHING",
                params![pack, item, leitner_box, fmt_day(due), p.attempts, p.good, p.last_result.as_str(), p.last_at],
            )?;
        }
    }
    tx.execute("INSERT INTO meta (key, value) VALUES ('legacy_imported', '1') ON CONFLICT (key) DO NOTHING", [])?;
    tx.commit()?;
    let _ = fs::rename(json, json.with_extension("json.migrated"));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        parse_day(s).unwrap()
    }

    fn item<'a>(id: &'a str, item_type: &'a str, section: &'a [String]) -> AnsweredItem<'a> {
        AnsweredItem { pack_id: "p", item_id: id, item_type, difficulty: None, section_id: "s", section_items: section }
    }

    #[test]
    fn records_answers_and_reports_state() {
        let tmp = tempfile::tempdir().unwrap();
        let store = StudyStore::open(&tmp.path().join("study.db"), None).unwrap();
        let today = d("2026-12-01");
        let sec = vec!["q1".to_string(), "q2".to_string()];

        let r = store.record(&item("q1", "mcq", &sec), Outcome::Good, 0, 1_000, today).unwrap();
        assert_eq!((r.item.leitner_box, r.item.due.as_str(), r.xp), (2, "2026-12-03", 10));
        assert_eq!((r.stats.streak, r.stats.today_answers, r.stats.xp), (1, 1, 10));
        let r = store.record(&item("q2", "flashcard", &sec), Outcome::Bad, 1, 31_000, today).unwrap();
        assert_eq!((r.item.leitner_box, r.xp), (1, 0));
        assert_eq!(r.stats.today_minutes, 1); // 30 s + 30 s

        // Reopening keeps everything.
        drop(store);
        let store = StudyStore::open(&tmp.path().join("study.db"), None).unwrap();
        let state = store.state(today).unwrap();
        assert_eq!(state.items["p"]["q1"].attempts, 1);
        assert_eq!(state.items["p"]["q2"].last_result, Outcome::Bad);
        assert_eq!(state.stats.xp, 10);

        let act = store.activity(3, today).unwrap();
        assert_eq!(act.len(), 3);
        assert_eq!(act[2], DayActivity { day: "2026-12-01".into(), answers: 2, good: 1, xp: 10, minutes: 1 });
        assert_eq!(act[0].answers, 0);
    }

    #[test]
    fn awards_section_badge_once_when_all_items_reach_box_five() {
        let tmp = tempfile::tempdir().unwrap();
        let store = StudyStore::open(&tmp.path().join("study.db"), None).unwrap();
        let sec = vec!["q1".to_string()];
        let mut day = d("2026-12-01");
        let mut earned = Vec::new();
        // Box 1→2→3→4→5 needs four correct answers on due days.
        for _ in 0..4 {
            let r = store.record(&item("q1", "mcq", &sec), Outcome::Good, 0, 0, day).unwrap();
            earned.extend(r.new_badges);
            day = parse_day(&r.item.due).unwrap();
        }
        assert_eq!(earned.iter().map(|b| b.id.as_str()).collect::<Vec<_>>(), vec!["section:p/s"]);
        let again = store.record(&item("q1", "mcq", &sec), Outcome::Good, 0, 0, day).unwrap();
        assert!(again.new_badges.is_empty());
    }

    #[test]
    fn records_exams_with_grade_badges_and_history() {
        let tmp = tempfile::tempdir().unwrap();
        let store = StudyStore::open(&tmp.path().join("study.db"), None).unwrap();
        let grading = exam::config(&serde_json::Value::Null).grading;
        let none: Vec<String> = Vec::new();
        let today = d("2026-12-01");
        let answers = vec![
            (item("q1", "mcq", &none), Some(Outcome::Good)),
            (item("q2", "numeric", &none), Some(Outcome::Almost)),
            (item("q3", "mcq", &none), Some(Outcome::Bad)),
            (item("q4", "open", &none), None),
        ];
        // 1 + 0.5 of 4 = 37.5% → 2.0, not passed; unanswered q4 not stored.
        let r = store.record_exam("p", &answers, &grading, 600, 1_000, today).unwrap();
        assert_eq!((r.exam.percent, r.exam.grade.as_str(), r.exam.passed, r.top), (37.5, "2.0", false, false));
        assert_eq!(r.items.len(), 3);
        assert_eq!(r.xp, 10 + 8);
        assert!(r.new_badges.is_empty());

        let all_good: Vec<_> = (1..=4).map(|i| (item(["q1", "q2", "q3", "q4"][i - 1], "mcq", &none), Some(Outcome::Good))).collect();
        let r = store.record_exam("p", &all_good, &grading, 300, 2_000, today).unwrap();
        assert_eq!((r.exam.percent, r.exam.grade.as_str(), r.top), (100.0, "5.5", true));
        let ids: Vec<_> = r.new_badges.iter().map(|b| b.id.as_str()).collect();
        assert_eq!(ids, vec!["examPassed", "examTop"]);

        let history = store.exams(Some("p"), 10).unwrap();
        assert_eq!(history.iter().map(|e| e.grade.as_str()).collect::<Vec<_>>(), vec!["5.5", "2.0"]);
        assert!(store.exams(Some("other"), 10).unwrap().is_empty());
        assert_eq!(store.exams(None, 1).unwrap().len(), 1);
    }

    #[test]
    fn snapshot_counts_this_week_and_keeps_recent_notes() {
        let tmp = tempfile::tempdir().unwrap();
        let store = StudyStore::open(&tmp.path().join("study.db"), None).unwrap();
        let none: Vec<String> = Vec::new();
        // Sunday 29.11 (last week) and Tuesday 1.12 (this week, Monday = 30.11).
        store.record(&item("q1", "mcq", &none), Outcome::Good, 0, 1, d("2026-11-29")).unwrap();
        store.record(&item("q2", "mcq", &none), Outcome::Good, 0, 2, d("2026-12-01")).unwrap();
        for i in 0..7 {
            store.add_recent(10 + i, &format!("wpis {i}")).unwrap();
        }
        store.set_setting("share", Some("1")).unwrap();
        let s = store.social_snapshot(d("2026-12-01")).unwrap();
        assert_eq!((s.xp_total, s.week_xp, s.week_start), (20, 10, d("2026-11-30")));
        // 29.11 → (30.11 forgiven) → 1.12
        assert_eq!((s.streak, s.best_streak), (2, 2));
        assert_eq!(s.boxes["p"]["q1"], 2);
        assert_eq!(s.last_studied["p"], "2026-12-01");
        assert_eq!(s.recent.len(), 5);
        assert_eq!(s.recent[0].1, "wpis 6");
        assert_eq!(store.setting("share").unwrap().as_deref(), Some("1"));
        store.set_setting("share", None).unwrap();
        assert_eq!(store.setting("share").unwrap(), None);
    }

    #[test]
    fn forgetting_a_pack_keeps_xp_streak_badges_and_other_packs() {
        let tmp = tempfile::tempdir().unwrap();
        let store = StudyStore::open(&tmp.path().join("study.db"), None).unwrap();
        let today = d("2026-12-01");
        let sec = vec!["q1".to_string()];
        let none: Vec<String> = Vec::new();
        // q1 is the whole section → "section mastered" badge after enough good answers.
        for at in 1..=5 {
            store.record(&item("q1", "mcq", &sec), Outcome::Good, 0, at, today).unwrap();
        }
        let grading = exam::config(&serde_json::Value::Null).grading;
        store.record_exam("p", &[(item("q2", "mcq", &none), Some(Outcome::Good))], &grading, 60, 10, today).unwrap();
        let other = AnsweredItem { pack_id: "inna", item_id: "x1", item_type: "mcq", difficulty: None, section_id: "s", section_items: &none };
        store.record(&other, Outcome::Good, 0, 20, today).unwrap();
        let before = store.state(today).unwrap();

        store.forget_pack("p").unwrap();
        let after = store.state(today).unwrap();
        assert!(!after.items.contains_key("p"));
        assert!(after.items["inna"].contains_key("x1"));
        assert!(store.exams(Some("p"), 10).unwrap().is_empty());
        assert_eq!(after.stats.xp, before.stats.xp);
        assert_eq!(after.stats.streak, before.stats.streak);
        assert_eq!(after.badges.len(), before.badges.len());
        assert!(!after.badges.is_empty());
    }

    #[test]
    fn backups_restore_progress_but_not_the_github_identity() {
        let tmp = tempfile::tempdir().unwrap();
        let none: Vec<String> = Vec::new();
        let a = StudyStore::open(&tmp.path().join("a.db"), None).unwrap();
        a.record(&item("q1", "mcq", &none), Outcome::Good, 0, 1, d("2026-12-01")).unwrap();
        a.set_setting("github_login", Some("oskar")).unwrap();
        a.set_setting("share_enabled", Some("1")).unwrap();
        let file = tmp.path().join("kopia.gnpostep");
        a.export_backup(&file).unwrap();
        // The identity of this computer is not in the file.
        let raw = Connection::open(&file).unwrap();
        let n: i64 = raw.query_row("SELECT COUNT(*) FROM meta WHERE key LIKE 'setting.github%'", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
        drop(raw);

        // Another computer: different progress, its own sign-in.
        let b = StudyStore::open(&tmp.path().join("b.db"), None).unwrap();
        b.record(&item("q9", "mcq", &none), Outcome::Bad, 0, 1, d("2026-11-01")).unwrap();
        b.set_setting("github_login", Some("kuba")).unwrap();
        let saved = b.import_backup(&file, "20261202").unwrap();
        let s = b.state(d("2026-12-01")).unwrap();
        assert!(s.items["p"].contains_key("q1") && !s.items["p"].contains_key("q9"));
        assert_eq!(s.stats.xp, 10);
        assert_eq!(b.setting("github_login").unwrap().as_deref(), Some("kuba"));
        assert_eq!(b.setting("share_enabled").unwrap().as_deref(), Some("1"));
        assert!(saved.exists() && saved.to_string_lossy().ends_with("b.db.przed-importem-20261202"));
        // Writing still works after the restore.
        b.record(&item("q2", "mcq", &none), Outcome::Good, 0, 2, d("2026-12-01")).unwrap();
    }

    #[test]
    fn foreign_files_are_not_restored() {
        let tmp = tempfile::tempdir().unwrap();
        let store = StudyStore::open(&tmp.path().join("s.db"), None).unwrap();
        let junk = tmp.path().join("x.gnpostep");
        fs::write(&junk, b"nie baza").unwrap();
        assert!(store.import_backup(&junk, "1").is_err());
        let other = tmp.path().join("other.db");
        Connection::open(&other).unwrap().execute_batch("CREATE TABLE t (a INTEGER);").unwrap();
        assert!(store.import_backup(&other, "1").is_err());
        let newer = tmp.path().join("newer.db");
        let c = Connection::open(&newer).unwrap();
        c.execute_batch("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); INSERT INTO meta VALUES ('schema_version', '99'); CREATE TABLE items (a); CREATE TABLE answers (a);").unwrap();
        drop(c);
        match store.import_backup(&newer, "1") {
            Err(PackError::InvalidJson { detail }) => assert_eq!(detail, "newerBackup"),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn imports_m1_progress_json_once() {
        let tmp = tempfile::tempdir().unwrap();
        let json = tmp.path().join("progress.json");
        fs::write(
            &json,
            r#"{"version":1,"packs":{"p":{
                "q1":{"attempts":3,"good":2,"lastResult":"good","lastAt":1764583200000},
                "q2":{"attempts":1,"good":0,"lastResult":"bad","lastAt":1764583200000}}}}"#,
        )
        .unwrap();
        let db = tmp.path().join("study.db");
        let store = StudyStore::open(&db, Some(&json)).unwrap();
        let state = store.state(d("2026-12-10")).unwrap();
        assert_eq!(state.items["p"]["q1"].leitner_box, 2);
        assert_eq!(state.items["p"]["q1"].attempts, 3);
        assert_eq!(state.items["p"]["q2"].leitner_box, 1);
        assert_eq!(state.stats.xp, 0);
        assert!(!json.exists());
        assert!(tmp.path().join("progress.json.migrated").exists());

        // A later progress.json (e.g. restored by hand) is not imported again.
        fs::write(&json, r#"{"version":1,"packs":{"p":{"q3":{"attempts":1,"good":1,"lastResult":"good","lastAt":0}}}}"#).unwrap();
        drop(store);
        let store = StudyStore::open(&db, Some(&json)).unwrap();
        assert!(!store.state(d("2026-12-10")).unwrap().items["p"].contains_key("q3"));
    }
}
