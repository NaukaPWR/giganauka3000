//! Exam simulation: which questions may appear, the weighted draw and grading (SPEC §4).

use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

/// Types that can appear in an exam when the pack does not list `exam.types`
/// (all but flashcard and sketch, as in tools/validate_pack.py).
const DEFAULT_EXAM_TYPES: [&str; 7] = ["mcq", "open", "formula", "numeric", "order", "hotspot", "fill_schematic"];
/// Types the app can grade in an exam (open and sketch are self-graded after it).
/// Keep in sync with SUPPORTED_TYPES in src/lib/types.ts.
const GRADABLE_TYPES: [&str; 8] = ["mcq", "open", "formula", "numeric", "order", "hotspot", "fill_schematic", "sketch"];

/// Used when the pack has no `exam` section.
pub const DEFAULT_QUESTIONS: usize = 20;
pub const DEFAULT_SECONDS_PER_QUESTION: u32 = 90;
const DEFAULT_GRADING: [(f64, &str); 7] =
    [(0.0, "2.0"), (50.0, "3.0"), (60.0, "3.5"), (70.0, "4.0"), (80.0, "4.5"), (90.0, "5.0"), (97.0, "5.5")];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Threshold {
    pub min_percent: f64,
    pub grade: String,
}

#[derive(Debug, Clone)]
pub struct Config {
    pub questions: usize,
    /// None: derived from the number of drawn questions.
    pub time_minutes: Option<u32>,
    pub types: Vec<String>,
    pub section_weights: BTreeMap<String, f64>,
    /// Ascending by `min_percent`; the first one starts at 0.
    pub grading: Vec<Threshold>,
    /// The pack defines its own `exam` settings.
    pub from_pack: bool,
}

pub fn config(pack: &Value) -> Config {
    let exam = &pack["exam"];
    let from_pack = exam.is_object();
    let types = exam["types"]
        .as_array()
        .map(|a| a.iter().filter_map(|t| t.as_str().map(String::from)).collect())
        .unwrap_or_else(|| DEFAULT_EXAM_TYPES.iter().map(|t| t.to_string()).collect());
    let section_weights = exam["sectionWeights"]
        .as_object()
        .map(|o| o.iter().filter_map(|(k, v)| v.as_f64().filter(|w| *w > 0.0).map(|w| (k.clone(), w))).collect())
        .unwrap_or_default();
    let mut grading: Vec<Threshold> = exam["grading"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|t| Some(Threshold { min_percent: t["minPercent"].as_f64()?, grade: t["grade"].as_str()?.to_string() }))
                .collect()
        })
        .unwrap_or_default();
    if grading.is_empty() {
        grading = DEFAULT_GRADING.iter().map(|(p, g)| Threshold { min_percent: *p, grade: (*g).to_string() }).collect();
    }
    grading.sort_by(|a, b| a.min_percent.total_cmp(&b.min_percent));
    Config {
        questions: exam["questions"].as_u64().map_or(DEFAULT_QUESTIONS, |n| n as usize),
        time_minutes: exam["timeMinutes"].as_u64().map(|m| m as u32),
        types,
        section_weights,
        grading,
        from_pack,
    }
}

/// Questions that may appear: not marked `exam: false`, of an allowed and gradable type.
/// Returns (item id, section id) in pack order.
pub fn eligible(pack: &Value, cfg: &Config) -> Vec<(String, String)> {
    pack["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|it| it["exam"].as_bool() != Some(false))
        .filter(|it| {
            let t = it["type"].as_str().unwrap_or_default();
            GRADABLE_TYPES.contains(&t) && cfg.types.iter().any(|x| x == t)
        })
        .filter_map(|it| Some((it["id"].as_str()?.to_string(), it["section"].as_str()?.to_string())))
        .collect()
}

/// Small deterministic PRNG (SplitMix64); seeded from the clock for real exams, fixed in tests.
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }

    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    pub fn below(&mut self, n: usize) -> usize {
        (self.next_u64() % n as u64) as usize
    }

    pub fn shuffle<T>(&mut self, v: &mut [T]) {
        for i in (1..v.len()).rev() {
            v.swap(i, self.below(i + 1));
        }
    }
}

/// Draws the exam questions. Without `sectionWeights` every eligible question has the same
/// chance. With weights, each section gets a share of the questions proportional to its weight
/// (sections not listed weigh 1), capped by how many questions it has; leftovers go to the
/// sections with the largest remainders. The result is shuffled.
pub fn draw(eligible: &[(String, String)], cfg: &Config, rng: &mut Rng) -> Vec<String> {
    let n = cfg.questions.min(eligible.len());
    let mut picked: Vec<String>;
    if cfg.section_weights.is_empty() {
        let mut all: Vec<String> = eligible.iter().map(|(id, _)| id.clone()).collect();
        rng.shuffle(&mut all);
        picked = all.into_iter().take(n).collect();
    } else {
        let mut by_section: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        for (id, section) in eligible {
            by_section.entry(section).or_default().push(id);
        }
        let sections: Vec<&str> = by_section.keys().copied().collect();
        let weight = |s: &str| cfg.section_weights.get(s).copied().unwrap_or(1.0);
        let mut quota: BTreeMap<&str, usize> = sections.iter().map(|s| (*s, 0)).collect();
        let mut left = n;
        // Repeat while questions remain: sections that ran out drop out of the next round.
        while left > 0 {
            let open: Vec<&str> = sections.iter().copied().filter(|s| quota[s] < by_section[s].len()).collect();
            if open.is_empty() {
                break;
            }
            let total: f64 = open.iter().map(|s| weight(s)).sum();
            let mut remainders: Vec<(f64, &str)> = Vec::new();
            let mut given = 0;
            for s in &open {
                let exact = left as f64 * weight(s) / total;
                let room = by_section[s].len() - quota[s];
                let whole = (exact.floor() as usize).min(room);
                *quota.get_mut(s).unwrap() += whole;
                given += whole;
                if whole < room {
                    remainders.push((exact - exact.floor(), s));
                }
            }
            remainders.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(b.1)));
            for (_, s) in remainders {
                if given == left {
                    break;
                }
                *quota.get_mut(s).unwrap() += 1;
                given += 1;
            }
            left -= given;
            if given == 0 {
                break;
            }
        }
        picked = Vec::with_capacity(n);
        for s in &sections {
            let mut ids: Vec<&str> = by_section[s].clone();
            rng.shuffle(&mut ids);
            picked.extend(ids.into_iter().take(quota[s]).map(String::from));
        }
    }
    rng.shuffle(&mut picked);
    picked
}

/// Time limit: from the pack, or 1.5 minutes per drawn question.
pub fn time_minutes(cfg: &Config, drawn: usize) -> u32 {
    cfg.time_minutes
        .unwrap_or_else(|| ((drawn as u32 * DEFAULT_SECONDS_PER_QUESTION).div_ceil(60)).max(1))
}

/// Grade for a percentage: the highest threshold reached. Returns (threshold index, grade).
pub fn grade_for(percent: f64, grading: &[Threshold]) -> (usize, String) {
    let mut idx = 0;
    for (i, t) in grading.iter().enumerate() {
        if percent + 1e-9 >= t.min_percent {
            idx = i;
        }
    }
    (idx, grading.get(idx).map(|t| t.grade.clone()).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn pack(exam: Value) -> Value {
        let mut items = Vec::new();
        for i in 0..10 {
            items.push(json!({ "id": format!("a{i}"), "section": "a", "type": "mcq" }));
        }
        for i in 0..4 {
            items.push(json!({ "id": format!("b{i}"), "section": "b", "type": "numeric" }));
        }
        items.push(json!({ "id": "f", "section": "a", "type": "flashcard" }));
        items.push(json!({ "id": "h", "section": "a", "type": "hotspot" }));
        items.push(json!({ "id": "x", "section": "b", "type": "mcq", "exam": false }));
        json!({ "items": items, "exam": exam })
    }

    #[test]
    fn eligibility_skips_flashcards_and_excluded_items() {
        let p = pack(Value::Null);
        let cfg = config(&p);
        assert!(!cfg.from_pack);
        let ids: Vec<String> = eligible(&p, &cfg).into_iter().map(|(id, _)| id).collect();
        // Default types: everything but flashcards and sketches; the hotspot counts now.
        assert_eq!(ids.len(), 15);
        assert!(ids.iter().any(|i| i == "h"));
        assert!(!ids.iter().any(|i| i == "f" || i == "x"));

        let p = pack(json!({ "questions": 5, "timeMinutes": 10, "types": ["numeric"], "grading": [{ "minPercent": 0, "grade": "2.0" }] }));
        let cfg = config(&p);
        assert!(eligible(&p, &cfg).iter().all(|(id, _)| id.starts_with('b')));
    }

    #[test]
    fn draw_without_weights_is_a_sample_without_repeats() {
        let p = pack(json!({ "questions": 8, "timeMinutes": 10, "grading": [{ "minPercent": 0, "grade": "2.0" }] }));
        let cfg = config(&p);
        let el = eligible(&p, &cfg);
        let ids = draw(&el, &cfg, &mut Rng::new(1));
        assert_eq!(ids.len(), 8);
        let mut uniq = ids.clone();
        uniq.sort();
        uniq.dedup();
        assert_eq!(uniq.len(), 8);
        // Asking for more than exists returns all of them.
        let cfg = Config { questions: 99, ..cfg };
        assert_eq!(draw(&el, &cfg, &mut Rng::new(2)).len(), el.len());
    }

    #[test]
    fn draw_follows_section_weights_and_caps_small_sections() {
        let p = pack(json!({ "questions": 6, "timeMinutes": 10, "sectionWeights": { "a": 1, "b": 2 },
                             "grading": [{ "minPercent": 0, "grade": "2.0" }] }));
        let cfg = config(&p);
        let el = eligible(&p, &cfg);
        for seed in 0..20 {
            let ids = draw(&el, &cfg, &mut Rng::new(seed));
            let b = ids.iter().filter(|i| i.starts_with('b')).count();
            assert_eq!((ids.len(), b), (6, 4), "seed {seed}: {ids:?}");
        }
        // Section b has only 4 questions: with weight 9 it gets all 4 and a fills the rest.
        let cfg = Config { section_weights: BTreeMap::from([("b".to_string(), 9.0)]), questions: 10, ..cfg };
        let ids = draw(&el, &cfg, &mut Rng::new(3));
        assert_eq!(ids.len(), 10);
        assert_eq!(ids.iter().filter(|i| i.starts_with('b')).count(), 4);
    }

    #[test]
    fn grades_use_the_highest_threshold_reached() {
        let cfg = config(&pack(Value::Null));
        assert_eq!(grade_for(0.0, &cfg.grading), (0, "2.0".into()));
        assert_eq!(grade_for(49.9, &cfg.grading), (0, "2.0".into()));
        assert_eq!(grade_for(50.0, &cfg.grading), (1, "3.0".into()));
        assert_eq!(grade_for(72.5, &cfg.grading), (3, "4.0".into()));
        assert_eq!(grade_for(97.0, &cfg.grading), (6, "5.5".into()));
        assert_eq!(grade_for(100.0, &cfg.grading), (6, "5.5".into()));
        assert_eq!(time_minutes(&cfg, 20), 30);
        assert_eq!(time_minutes(&cfg, 1), 2);
    }
}
