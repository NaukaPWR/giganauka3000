//! Pure learning rules: Leitner scheduling, XP, levels, day streak and study time.
//! Everything here is deterministic (dates are passed in), so it is unit tested directly.

use chrono::{Datelike, Days, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashSet};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    Good,
    Almost,
    Bad,
}

impl Outcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Outcome::Good => "good",
            Outcome::Almost => "almost",
            Outcome::Bad => "bad",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "good" => Some(Outcome::Good),
            "almost" => Some(Outcome::Almost),
            "bad" => Some(Outcome::Bad),
            _ => None,
        }
    }
}

// ------------------------------------------------------------------ Leitner

/// Review interval in days for boxes 1..=5 (SPEC §4).
pub const INTERVALS: [u64; 5] = [1, 2, 4, 8, 16];
pub const MAX_BOX: u8 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Card {
    /// 1..=5
    pub leitner_box: u8,
    pub due: NaiveDate,
}

pub fn interval(leitner_box: u8) -> u64 {
    INTERVALS[(leitner_box.clamp(1, MAX_BOX) - 1) as usize]
}

fn add_days(day: NaiveDate, n: u64) -> NaiveDate {
    day.checked_add_days(Days::new(n)).unwrap_or(day)
}

/// Next state of a card after an answer.
///
/// - good: one box up, but only when the card is due (or new), so cramming one evening
///   does not jump a card straight to box 5; a card answered early keeps its schedule;
/// - almost: stays in its box and comes back tomorrow;
/// - bad: back to box 1, tomorrow.
pub fn schedule(prev: Option<Card>, outcome: Outcome, today: NaiveDate) -> Card {
    let current = prev.unwrap_or(Card { leitner_box: 1, due: today });
    match outcome {
        Outcome::Good => {
            if current.due > today {
                return current;
            }
            let leitner_box = (current.leitner_box + 1).min(MAX_BOX);
            Card { leitner_box, due: add_days(today, interval(leitner_box)) }
        }
        Outcome::Almost => Card { leitner_box: current.leitner_box, due: add_days(today, 1) },
        Outcome::Bad => Card { leitner_box: 1, due: add_days(today, 1) },
    }
}

// ------------------------------------------------------------------ XP and levels

/// Bonus per previous correct answer in a row within a session, and its cap.
pub const COMBO_STEP: u32 = 2;
pub const COMBO_MAX_STEPS: u32 = 5;

pub fn base_xp(item_type: &str) -> u32 {
    match item_type {
        "flashcard" => 5,
        "formula" | "numeric" => 15,
        _ => 10,
    }
}

/// XP for one answer. `combo` = correct answers in a row right before this one.
pub fn answer_xp(item_type: &str, difficulty: Option<u8>, outcome: Outcome, combo: u32) -> u32 {
    // Difficulty multiplier ×1 / ×1.5 / ×2, kept in integers.
    let d = u32::from(difficulty.unwrap_or(1).clamp(1, 3));
    let base = base_xp(item_type) * (d + 1) / 2;
    match outcome {
        Outcome::Good => base + COMBO_STEP * combo.min(COMBO_MAX_STEPS),
        Outcome::Almost => base.div_ceil(2),
        Outcome::Bad => 0,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Level {
    pub level: u32,
    /// XP collected within the current level.
    pub into: u64,
    /// XP needed to finish the current level.
    pub size: u64,
}

/// Level n → n+1 needs 100 + 50·(n−1) XP.
pub fn level_for(total_xp: u64) -> Level {
    let mut level = 1;
    let mut rest = total_xp;
    loop {
        let size = 100 + 50 * u64::from(level - 1);
        if rest < size {
            return Level { level, into: rest, size };
        }
        rest -= size;
        level += 1;
    }
}

// ------------------------------------------------------------------ streak

/// Consecutive study days ending today (or yesterday: today does not break the streak
/// before it is over). One missed day per calendar week (Mon–Sun) is forgiven (SPEC §5).
pub fn streak(days: &BTreeSet<NaiveDate>, today: NaiveDate) -> u32 {
    let Some(&first) = days.iter().next() else { return 0 };
    let mut count = 0;
    let mut forgiven_weeks = HashSet::new();
    let mut day = if days.contains(&today) { today } else { today.pred_opt().unwrap_or(today) };
    while day >= first {
        if days.contains(&day) {
            count += 1;
        } else {
            let week = day.iso_week();
            if !forgiven_weeks.insert((week.year(), week.week())) {
                break;
            }
        }
        match day.pred_opt() {
            Some(d) => day = d,
            None => break,
        }
    }
    count
}

/// Longest streak ever, with the same forgiven-day rule as [`streak`].
pub fn best_streak(days: &BTreeSet<NaiveDate>) -> u32 {
    days.iter().map(|&end| streak(days, end)).max().unwrap_or(0)
}

// ------------------------------------------------------------------ study time

/// Time credited for an answer with no recent predecessor, and the longest gap that still
/// counts as studying (longer means a break).
pub const FIRST_ANSWER_SECS: u64 = 30;
pub const MAX_GAP_SECS: u64 = 120;

/// Estimated study time from answer timestamps (milliseconds, any order).
pub fn active_seconds(times_ms: &[i64]) -> u64 {
    let mut sorted = times_ms.to_vec();
    sorted.sort_unstable();
    let mut total = 0;
    let mut prev: Option<i64> = None;
    for t in sorted {
        total += match prev {
            Some(p) => {
                let gap = u64::try_from((t - p) / 1000).unwrap_or(0);
                if gap > MAX_GAP_SECS { FIRST_ANSWER_SECS } else { gap }
            }
            None => FIRST_ANSWER_SECS,
        };
        prev = Some(t);
    }
    total
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn leitner_moves_cards_between_boxes() {
        let today = d("2026-12-01");
        // New card answered correctly: box 2, back in 2 days.
        let c = schedule(None, Outcome::Good, today);
        assert_eq!(c, Card { leitner_box: 2, due: d("2026-12-03") });
        // Answered again before it is due: nothing changes.
        assert_eq!(schedule(Some(c), Outcome::Good, today), c);
        // Due: promoted, interval of box 3 = 4 days.
        let c = schedule(Some(c), Outcome::Good, d("2026-12-03"));
        assert_eq!(c, Card { leitner_box: 3, due: d("2026-12-07") });
        // Almost: same box, tomorrow.
        assert_eq!(schedule(Some(c), Outcome::Almost, d("2026-12-07")), Card { leitner_box: 3, due: d("2026-12-08") });
        // Bad: box 1, even when not due.
        assert_eq!(schedule(Some(c), Outcome::Bad, d("2026-12-04")), Card { leitner_box: 1, due: d("2026-12-05") });
        // Box 5 stays 5 with a 16-day interval.
        let top = Card { leitner_box: 5, due: today };
        assert_eq!(schedule(Some(top), Outcome::Good, today), Card { leitner_box: 5, due: d("2026-12-17") });
        // New card answered badly or "almost": box 1, tomorrow.
        assert_eq!(schedule(None, Outcome::Almost, today).leitner_box, 1);
        assert_eq!(schedule(None, Outcome::Bad, today).due, d("2026-12-02"));
    }

    #[test]
    fn xp_depends_on_type_difficulty_outcome_and_combo() {
        assert_eq!(answer_xp("flashcard", None, Outcome::Good, 0), 5);
        assert_eq!(answer_xp("mcq", Some(1), Outcome::Good, 0), 10);
        assert_eq!(answer_xp("mcq", Some(2), Outcome::Good, 0), 15);
        assert_eq!(answer_xp("numeric", Some(3), Outcome::Good, 0), 30);
        assert_eq!(answer_xp("mcq", Some(1), Outcome::Good, 3), 16);
        assert_eq!(answer_xp("mcq", Some(1), Outcome::Good, 50), 20);
        assert_eq!(answer_xp("flashcard", None, Outcome::Almost, 4), 3);
        assert_eq!(answer_xp("formula", Some(2), Outcome::Bad, 4), 0);
    }

    #[test]
    fn levels_grow_by_fifty() {
        assert_eq!(level_for(0), Level { level: 1, into: 0, size: 100 });
        assert_eq!(level_for(99), Level { level: 1, into: 99, size: 100 });
        assert_eq!(level_for(100), Level { level: 2, into: 0, size: 150 });
        assert_eq!(level_for(250), Level { level: 3, into: 0, size: 200 });
        assert_eq!(level_for(1240).level, 6);
    }

    #[test]
    fn streak_counts_days_and_forgives_one_gap_per_week() {
        let set = |days: &[&str]| days.iter().map(|s| d(s)).collect::<BTreeSet<_>>();
        let today = d("2026-12-03"); // Thursday
        assert_eq!(streak(&set(&[]), today), 0);
        assert_eq!(streak(&set(&["2026-12-01", "2026-12-02", "2026-12-03"]), today), 3);
        // Today not studied yet: the streak from yesterday still counts.
        assert_eq!(streak(&set(&["2026-12-01", "2026-12-02"]), today), 2);
        // One gap this week (Tue 1.12) is forgiven.
        assert_eq!(streak(&set(&["2026-11-30", "2026-12-02", "2026-12-03"]), today), 3);
        // Two gaps in the same week break it.
        assert_eq!(streak(&set(&["2026-11-30", "2026-12-03"]), today), 1);
        // Gaps in different weeks are both forgiven: Sun 29.11 (week 48) and Tue 1.12 (week 49).
        assert_eq!(streak(&set(&["2026-11-27", "2026-11-28", "2026-11-30", "2026-12-02", "2026-12-03"]), today), 5);
        // Long ago only.
        assert_eq!(streak(&set(&["2026-11-01"]), today), 0);
    }

    #[test]
    fn best_streak_looks_at_the_whole_history() {
        let set = |days: &[&str]| days.iter().map(|s| d(s)).collect::<BTreeSet<_>>();
        assert_eq!(best_streak(&set(&[])), 0);
        // 4 days in November (one forgiven gap), then a break, then 2 days.
        let days = set(&["2026-11-02", "2026-11-03", "2026-11-05", "2026-11-06", "2026-11-20", "2026-11-21"]);
        assert_eq!(best_streak(&days), 4);
        assert_eq!(streak(&days, d("2026-11-21")), 2);
    }

    #[test]
    fn study_time_ignores_breaks() {
        assert_eq!(active_seconds(&[]), 0);
        assert_eq!(active_seconds(&[0]), 30);
        // 30 + 40 + 60
        assert_eq!(active_seconds(&[0, 40_000, 100_000]), 130);
        // A 10-minute break counts as a fresh start.
        assert_eq!(active_seconds(&[0, 600_000]), 60);
    }
}
