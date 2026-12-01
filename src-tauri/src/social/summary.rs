//! The shared progress file `uzytkownicy/<login>.json`, format `giganauka-postep/1` (SPEC §5a).
//! Only a summary: no answers, notes, question texts or pack content ever leave the computer.

use crate::study::SocialSnapshot;
use chrono::{DateTime, SecondsFormat};
use serde::Serialize;
use std::collections::BTreeMap;

pub const FORMAT: &str = "giganauka-postep/1";
/// At most this many feed entries are shared.
pub const RECENT_MAX: usize = 5;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Xp {
    pub total: u64,
    pub week: u64,
    pub week_start: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Streak {
    pub current: u32,
    pub best: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PackProgress {
    pub version: String,
    /// 0–1, same formula as `mastery()` in src/lib/progress.ts.
    pub mastered: f64,
    pub last_studied: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Recent {
    pub at: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Summary {
    pub format: &'static str,
    pub login: String,
    pub name: String,
    pub updated: String,
    pub level: u32,
    pub xp: Xp,
    pub streak: Streak,
    pub badges: Vec<String>,
    pub packs: BTreeMap<String, PackProgress>,
    pub recent: Vec<Recent>,
}

/// An installed pack as the summary needs it.
pub struct PackInfo {
    pub id: String,
    pub version: String,
    pub item_ids: Vec<String>,
}

/// Stable public slugs for our badge ids (the file format must not change with internal ids).
pub fn badge_slug(id: &str) -> Option<&'static str> {
    Some(match id {
        "streak7" => "tydzien-bez-przerwy",
        "flashcards100" => "setka-fiszek",
        "xp1000" => "tysiac-xp",
        "examPassed" => "kolos-zdany",
        "examTop" => "celujacy",
        id if id.starts_with("section:") => "dzial-opanowany",
        _ => return None,
    })
}

fn iso(ms: i64) -> String {
    DateTime::from_timestamp_millis(ms).unwrap_or_default().to_rfc3339_opts(SecondsFormat::Secs, true)
}

/// Mastery = average Leitner position (new 0, box 5 = 1), rounded to two decimals.
fn mastered(item_ids: &[String], boxes: Option<&BTreeMap<String, u8>>) -> f64 {
    if item_ids.is_empty() {
        return 0.0;
    }
    let points: f64 = item_ids
        .iter()
        .filter_map(|id| boxes.and_then(|b| b.get(id)))
        .map(|&b| f64::from(b.clamp(1, 5) - 1) / 4.0)
        .sum();
    (points / item_ids.len() as f64 * 100.0).round() / 100.0
}

/// Builds the summary. Packs without any answers are left out.
pub fn build(snap: &SocialSnapshot, packs: &[PackInfo], login: &str, name: &str, now_ms: i64) -> Summary {
    let mut badges: Vec<String> = Vec::new();
    for slug in snap.badges.iter().filter_map(|b| badge_slug(b)) {
        if !badges.iter().any(|b| b == slug) {
            badges.push(slug.to_string());
        }
    }
    let packs = packs
        .iter()
        .filter(|p| snap.boxes.contains_key(&p.id))
        .map(|p| {
            (
                p.id.clone(),
                PackProgress {
                    version: p.version.clone(),
                    mastered: mastered(&p.item_ids, snap.boxes.get(&p.id)),
                    last_studied: snap.last_studied.get(&p.id).cloned(),
                },
            )
        })
        .collect();
    Summary {
        format: FORMAT,
        login: login.to_string(),
        name: name.to_string(),
        updated: iso(now_ms),
        level: snap.level,
        xp: Xp { total: snap.xp_total, week: snap.week_xp, week_start: snap.week_start.format("%Y-%m-%d").to_string() },
        streak: Streak { current: snap.streak, best: snap.best_streak },
        badges,
        packs,
        recent: snap.recent.iter().take(RECENT_MAX).map(|(at, text)| Recent { at: iso(*at), text: text.clone() }).collect(),
    }
}

/// A feed note from the app: one line, short.
pub fn clean_note(text: &str) -> Option<String> {
    let one_line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed: String = one_line.chars().take(120).collect();
    (!trimmed.is_empty()).then_some(trimmed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;
    use serde_json::Value;

    fn snapshot() -> SocialSnapshot {
        SocialSnapshot {
            xp_total: 1240,
            level: 7,
            week_xp: 310,
            week_start: NaiveDate::from_ymd_opt(2026, 11, 30).unwrap(),
            streak: 12,
            best_streak: 15,
            badges: vec!["streak7".into(), "section:p/a".into(), "section:p/b".into(), "unknown".into()],
            boxes: BTreeMap::from([("pwr-w5-oze".to_string(), BTreeMap::from([("q1".to_string(), 5u8), ("q2".to_string(), 3u8)]))]),
            last_studied: BTreeMap::from([("pwr-w5-oze".to_string(), "2026-12-01".to_string())]),
            recent: (0..7).map(|i| (1_764_612_300_000 + i, format!("wpis {i}"))).collect(),
        }
    }

    fn packs() -> Vec<PackInfo> {
        vec![
            PackInfo { id: "pwr-w5-oze".into(), version: "1.0.0".into(), item_ids: vec!["q1".into(), "q2".into(), "q3".into(), "q4".into()] },
            PackInfo { id: "nieuczona".into(), version: "2.0.0".into(), item_ids: vec!["x".into()] },
        ]
    }

    #[test]
    fn builds_the_shared_format() {
        let s = build(&snapshot(), &packs(), "oskar", "Oskar", 1_764_613_200_000);
        assert_eq!(s.format, "giganauka-postep/1");
        assert_eq!(s.updated, "2025-12-01T18:20:00Z");
        assert_eq!((s.level, s.xp.total, s.xp.week, s.xp.week_start.as_str()), (7, 1240, 310, "2026-11-30"));
        assert_eq!((s.streak.current, s.streak.best), (12, 15));
        // Section badges collapse to one slug; unknown ids are not shared.
        assert_eq!(s.badges, vec!["tydzien-bez-przerwy", "dzial-opanowany"]);
        // (1 + 0.5 + 0 + 0) / 4 = 0.375 → 0.38; packs never studied are left out.
        assert_eq!(s.packs.len(), 1);
        assert_eq!(s.packs["pwr-w5-oze"], PackProgress { version: "1.0.0".into(), mastered: 0.38, last_studied: Some("2026-12-01".into()) });
        assert_eq!(s.recent.len(), 5);
    }

    #[test]
    fn shares_nothing_but_the_format_fields() {
        let v = serde_json::to_value(build(&snapshot(), &packs(), "oskar", "Oskar", 0)).unwrap();
        let keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(keys, vec!["badges", "format", "level", "login", "name", "packs", "recent", "streak", "updated", "xp"]);
        let nested = |k: &str| -> Vec<String> { v[k].as_object().unwrap().keys().cloned().collect() };
        assert_eq!(nested("xp"), vec!["total", "week", "weekStart"]);
        assert_eq!(nested("streak"), vec!["best", "current"]);
        let pack: Vec<String> = v["packs"]["pwr-w5-oze"].as_object().unwrap().keys().cloned().collect();
        assert_eq!(pack, vec!["lastStudied", "mastered", "version"]);
        let rec: Vec<String> = v["recent"][0].as_object().unwrap().keys().cloned().collect();
        assert_eq!(rec, vec!["at", "text"]);
        // No item ids or question data anywhere.
        let text = v.to_string();
        assert!(!text.contains("\"q1\"") && !text.contains("q2"), "{text}");
        assert!(matches!(v["packs"]["pwr-w5-oze"]["mastered"], Value::Number(_)));
    }

    #[test]
    fn notes_are_single_short_lines() {
        assert_eq!(clean_note("  30 fiszek\n z  działu "), Some("30 fiszek z działu".into()));
        assert_eq!(clean_note("   "), None);
        assert_eq!(clean_note(&"x".repeat(300)).unwrap().chars().count(), 120);
    }
}
