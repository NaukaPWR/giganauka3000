//! Pack validation: the bundled JSON schema plus the semantic checks the schema cannot express.
//! Mirrors `tools/validate_pack.py` (errors only; warnings are the validator's job).

use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use std::sync::LazyLock;

const SCHEMA_SRC: &str = include_str!("../../schema/pack.schema.json");
const SYMBOLS_SRC: &str = include_str!("../../schema/symbols.json");

/// Ids of the built-in symbol library.
static BUILTIN_SYMBOLS: LazyLock<HashSet<String>> = LazyLock::new(|| {
    let lib: Value = serde_json::from_str(SYMBOLS_SRC).expect("bundled symbols.json is valid JSON");
    lib["symbols"].as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default()
});

static VALIDATOR: LazyLock<jsonschema::Validator> = LazyLock::new(|| {
    let schema: Value = serde_json::from_str(SCHEMA_SRC).expect("bundled schema is valid JSON");
    jsonschema::options()
        .should_validate_formats(true)
        .build(&schema)
        .expect("bundled schema compiles")
});

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum IssueKind {
    /// pack.json does not match the schema; `detail` holds the failing keyword.
    Schema,
    DuplicateSectionId,
    DuplicateItemId,
    UnknownSection,
    CorrectOutOfRange,
    MissingFile,
    UnsafePath,
    /// formula: a variable range `[lo, hi]` with lo >= hi; `detail` is the variable name.
    EmptyRange,
    /// formula: `answer` contains a character outside the allowed set; `detail` is the character.
    FormulaChars,
    /// formula: `answer` uses names that are neither variables nor known functions; `detail` lists them.
    FormulaSymbols,
    /// hotspot: no region is marked correct.
    NoCorrectRegion,
    /// A rectangle region or slot reaches outside the picture.
    OutsidePicture,
    /// fill_schematic: symbol neither built in nor defined in `symbols`; `detail` is the id.
    UnknownSymbol,
    /// fill_schematic: a slot's answer is not offered in the palette; `detail` is the slot id.
    AnswerNotInPalette,
    /// fill_schematic: two slots share an id; `detail` is the id.
    DuplicateSlotId,
    /// exam.grading: the first threshold must start at 0%.
    GradingStart,
    /// exam.grading: thresholds must strictly increase; `detail` is the grade out of order.
    GradingOrder,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub kind: IssueKind,
    /// Readable location, e.g. `items[3].options` or a file name.
    pub at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl Issue {
    pub fn new(kind: IssueKind, at: impl Into<String>, detail: Option<String>) -> Self {
        Self { kind, at: at.into(), detail }
    }
}

/// Turns a JSON pointer (`/items/3/options`) into `pack.json` style notation (`items[3].options`).
fn readable_path(pointer: &str) -> String {
    let mut out = String::new();
    for seg in pointer.split('/').filter(|s| !s.is_empty()) {
        if seg.chars().all(|c| c.is_ascii_digit()) {
            out.push_str(&format!("[{seg}]"));
        } else {
            if !out.is_empty() {
                out.push('.');
            }
            out.push_str(&seg.replace("~1", "/").replace("~0", "~"));
        }
    }
    if out.is_empty() { "pack.json".into() } else { out }
}

/// Functions and constants a formula may use.
/// Keep in sync with `_FUNCS` in tools/validate_pack.py and `FUNCTIONS` in src/lib/mathcheck.ts.
const FORMULA_NAMES: &[&str] = &[
    "sqrt", "exp", "log", "ln", "log10", "sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "abs",
    "pi", "e",
];

/// Static checks of a formula `answer` (the same as `check_formula` in validate_pack.py, minus evaluation).
fn check_formula(expr: &str, variables: &serde_json::Map<String, Value>) -> Option<(IssueKind, String)> {
    if let Some(c) = expr
        .chars()
        .find(|c| !(c.is_ascii_alphanumeric() || c.is_whitespace() || "_+-*/^().,".contains(*c)))
    {
        return Some((IssueKind::FormulaChars, c.to_string()));
    }
    let mut unknown: Vec<String> = Vec::new();
    let mut chars = expr.char_indices().peekable();
    while let Some((start, c)) = chars.next() {
        if !(c.is_ascii_alphabetic() || c == '_') {
            continue;
        }
        let mut end = start + c.len_utf8();
        while let Some(&(i, n)) = chars.peek() {
            if n.is_ascii_alphanumeric() || n == '_' {
                end = i + n.len_utf8();
                chars.next();
            } else {
                break;
            }
        }
        let name = &expr[start..end];
        if !variables.contains_key(name) && !FORMULA_NAMES.contains(&name) && !unknown.iter().any(|u| u == name) {
            unknown.push(name.to_string());
        }
    }
    if unknown.is_empty() {
        None
    } else {
        unknown.sort();
        Some((IssueKind::FormulaSymbols, unknown.join(", ")))
    }
}

/// A rectangle (`x`, `y`, `w`, `h` as fractions) that does not fit in the picture.
fn outside(r: &Value) -> bool {
    let f = |k: &str| r[k].as_f64().unwrap_or_default();
    f("x") + f("w") > 1.0001 || f("y") + f("h") > 1.0001
}

/// Validates `pack.json` against the schema and checks references to `files` (paths inside the pack).
pub fn validate_pack(pack: &Value, files: &HashSet<String>) -> Vec<Issue> {
    let mut issues: Vec<Issue> = Vec::new();
    for err in VALIDATOR.iter_errors(pack) {
        let issue = Issue::new(
            IssueKind::Schema,
            readable_path(err.instance_path().as_str()),
            Some(err.kind().keyword().to_string()),
        );
        if !issues.contains(&issue) {
            issues.push(issue);
        }
    }
    if !issues.is_empty() {
        // The checks below assume a structurally valid pack.
        return issues;
    }

    let need_file = |at: String, rel: Option<&str>, issues: &mut Vec<Issue>| {
        if let Some(rel) = rel {
            if !files.contains(rel) {
                issues.push(Issue::new(IssueKind::MissingFile, at, Some(rel.to_string())));
            }
        }
    };

    need_file("meta.cover".into(), pack["meta"]["cover"].as_str(), &mut issues);

    let mut section_ids = HashSet::new();
    for (i, s) in pack["sections"].as_array().into_iter().flatten().enumerate() {
        let id = s["id"].as_str().unwrap_or_default();
        if !section_ids.insert(id) {
            issues.push(Issue::new(IssueKind::DuplicateSectionId, format!("sections[{i}]"), Some(id.into())));
        }
        need_file(format!("sections[{i}].notes"), s["notes"].as_str(), &mut issues);
    }

    if let Some(symbols) = pack["symbols"].as_object() {
        for (sym_id, sym) in symbols {
            need_file(format!("symbols.{sym_id}"), sym["image"].as_str(), &mut issues);
        }
    }

    let mut item_ids = HashSet::new();
    for (i, it) in pack["items"].as_array().into_iter().flatten().enumerate() {
        let at = format!("items[{i}]");
        let id = it["id"].as_str().unwrap_or_default();
        if !item_ids.insert(id) {
            issues.push(Issue::new(IssueKind::DuplicateItemId, at.clone(), Some(id.into())));
        }
        let section = it["section"].as_str().unwrap_or_default();
        if !section_ids.contains(section) {
            issues.push(Issue::new(IssueKind::UnknownSection, at.clone(), Some(section.into())));
        }
        need_file(format!("{at}.image"), it["image"].as_str(), &mut issues);
        match it["type"].as_str() {
            Some("mcq") => {
                let n = it["options"].as_array().map_or(0, Vec::len) as u64;
                for c in it["correct"].as_array().into_iter().flatten() {
                    if c.as_u64().is_some_and(|c| c >= n) {
                        issues.push(Issue::new(IssueKind::CorrectOutOfRange, at.clone(), Some(c.to_string())));
                    }
                }
            }
            Some("formula") => {
                let empty = serde_json::Map::new();
                let variables = it["variables"].as_object().unwrap_or(&empty);
                for (name, range) in variables {
                    let lo = range[0].as_f64().unwrap_or(f64::NAN);
                    let hi = range[1].as_f64().unwrap_or(f64::NAN);
                    if !(lo < hi) {
                        issues.push(Issue::new(IssueKind::EmptyRange, format!("{at}.variables"), Some(name.clone())));
                    }
                }
                if let Some((kind, detail)) = check_formula(it["answer"].as_str().unwrap_or_default(), variables) {
                    issues.push(Issue::new(kind, format!("{at}.answer"), Some(detail)));
                }
            }
            Some("hotspot") => {
                let regions = it["regions"].as_array().map(Vec::as_slice).unwrap_or_default();
                if !regions.iter().any(|r| r["correct"].as_bool() == Some(true)) {
                    issues.push(Issue::new(IssueKind::NoCorrectRegion, format!("{at}.regions"), None));
                }
                for (j, r) in regions.iter().enumerate() {
                    if r["shape"] == "rect" && outside(r) {
                        issues.push(Issue::new(IssueKind::OutsidePicture, format!("{at}.regions[{j}]"), None));
                    }
                }
            }
            Some("fill_schematic") => {
                let palette: Vec<&str> = it["palette"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
                for p in &palette {
                    if !BUILTIN_SYMBOLS.contains(*p) && pack["symbols"].get(*p).is_none() {
                        issues.push(Issue::new(IssueKind::UnknownSymbol, format!("{at}.palette"), Some((*p).to_string())));
                    }
                }
                let mut slot_ids = HashSet::new();
                for (j, slot) in it["slots"].as_array().into_iter().flatten().enumerate() {
                    let sid = slot["id"].as_str().unwrap_or_default();
                    if !slot_ids.insert(sid) {
                        issues.push(Issue::new(IssueKind::DuplicateSlotId, format!("{at}.slots[{j}]"), Some(sid.to_string())));
                    }
                    if !palette.contains(&slot["answer"].as_str().unwrap_or_default()) {
                        issues.push(Issue::new(IssueKind::AnswerNotInPalette, format!("{at}.slots[{j}]"), Some(sid.to_string())));
                    }
                    if outside(slot) {
                        issues.push(Issue::new(IssueKind::OutsidePicture, format!("{at}.slots[{j}]"), None));
                    }
                }
            }
            Some("sketch") => {
                need_file(format!("{at}.reference"), it["reference"].as_str(), &mut issues);
                need_file(format!("{at}.background"), it["background"].as_str(), &mut issues);
            }
            _ => {}
        }
    }

    if let Some(exam) = pack["exam"].as_object() {
        let grading: Vec<(f64, &str)> = exam["grading"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|t| (t["minPercent"].as_f64().unwrap_or_default(), t["grade"].as_str().unwrap_or_default()))
            .collect();
        if grading.first().is_some_and(|(p, _)| *p != 0.0) {
            issues.push(Issue::new(IssueKind::GradingStart, "exam.grading", None));
        }
        for pair in grading.windows(2) {
            if pair[1].0 <= pair[0].0 {
                issues.push(Issue::new(IssueKind::GradingOrder, "exam.grading", Some(pair[1].1.to_string())));
            }
        }
        for sid in exam.get("sectionWeights").and_then(Value::as_object).into_iter().flat_map(|o| o.keys()) {
            if !section_ids.contains(sid.as_str()) {
                issues.push(Issue::new(IssueKind::UnknownSection, "exam.sectionWeights", Some(sid.clone())));
            }
        }
    }
    issues
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn minimal() -> Value {
        json!({
            "format": "giganauka/1",
            "meta": { "id": "t", "title": "T", "version": "1.0.0", "language": "pl" },
            "sections": [{ "id": "a", "title": "A" }],
            "items": [
                { "id": "q1", "section": "a", "type": "mcq", "q": "?", "options": ["x", "y"], "correct": [1] }
            ]
        })
    }

    #[test]
    fn minimal_pack_is_valid() {
        assert_eq!(validate_pack(&minimal(), &HashSet::new()), vec![]);
    }

    #[test]
    fn schema_errors_have_readable_paths() {
        let mut p = minimal();
        p["items"][0]["options"] = json!(["only one"]);
        let issues = validate_pack(&p, &HashSet::new());
        assert!(issues.iter().any(|i| i.kind == IssueKind::Schema && i.at.starts_with("items[0]")), "{issues:?}");
    }

    #[test]
    fn formula_answers_are_checked() {
        let mut p = minimal();
        let formula = json!({
            "id": "f1", "section": "a", "type": "formula", "q": "?",
            "answer": "sqrt(3)*U*I*cos(phi) + 1e3",
            "variables": { "U": [1, 10], "I": [1, 10], "phi": [0, 1.5], "e3": [1, 2] }
        });
        p["items"].as_array_mut().unwrap().push(formula);
        assert_eq!(validate_pack(&p, &HashSet::new()), vec![]);

        p["items"][1]["answer"] = json!("U*R + foo(I) + R");
        p["items"][1]["variables"]["I"] = json!([5, 5]);
        let issues = validate_pack(&p, &HashSet::new());
        assert!(issues.contains(&Issue::new(IssueKind::FormulaSymbols, "items[1].answer", Some("R, foo".into()))), "{issues:?}");
        assert!(issues.contains(&Issue::new(IssueKind::EmptyRange, "items[1].variables", Some("I".into()))), "{issues:?}");

        p["items"][1]["answer"] = json!("U == I");
        let issues = validate_pack(&p, &HashSet::new());
        assert!(issues.iter().any(|i| i.kind == IssueKind::FormulaChars), "{issues:?}");
    }

    #[test]
    fn picture_questions_are_checked() {
        let mut p = minimal();
        p["symbols"] = json!({ "moj": { "label": "Mój", "image": "assets/moj.svg" } });
        let items = p["items"].as_array_mut().unwrap();
        items.push(json!({ "id": "h", "section": "a", "type": "hotspot", "q": "?", "image": "assets/x.svg",
            "regions": [{ "shape": "rect", "x": 0.9, "y": 0, "w": 0.2, "h": 0.1, "correct": false }] }));
        items.push(json!({ "id": "f", "section": "a", "type": "fill_schematic", "q": "?", "image": "assets/x.svg",
            "palette": ["rezystor", "moj", "nieznany"],
            "slots": [{ "id": "s1", "x": 0, "y": 0, "w": 0.1, "h": 0.1, "answer": "moj" },
                      { "id": "s1", "x": 0, "y": 0, "w": 0.1, "h": 0.1, "answer": "cewka" }] }));
        let files: HashSet<String> = ["assets/x.svg", "assets/moj.svg"].iter().map(|s| s.to_string()).collect();
        let found: Vec<_> = validate_pack(&p, &files).into_iter().map(|i| (i.kind, i.detail)).collect();
        for want in [
            (IssueKind::NoCorrectRegion, None),
            (IssueKind::OutsidePicture, None),
            (IssueKind::UnknownSymbol, Some("nieznany".to_string())),
            (IssueKind::DuplicateSlotId, Some("s1".to_string())),
            (IssueKind::AnswerNotInPalette, Some("s1".to_string())),
        ] {
            assert!(found.contains(&want), "missing {want:?} in {found:?}");
        }
        // "rezystor" (built in) and "moj" (pack) are fine.
        assert!(!found.iter().any(|(k, d)| *k == IssueKind::UnknownSymbol && d.as_deref() != Some("nieznany")));
    }

    #[test]
    fn slots_may_be_marked_vertical() {
        let mut p = minimal();
        p["items"].as_array_mut().unwrap().push(json!({ "id": "f", "section": "a", "type": "fill_schematic", "q": "?",
            "image": "assets/x.svg", "palette": ["rezystor", "cewka"],
            "slots": [{ "id": "s1", "x": 0, "y": 0, "w": 0.1, "h": 0.1, "answer": "cewka", "vertical": true }] }));
        let files: HashSet<String> = HashSet::from(["assets/x.svg".to_string()]);
        assert_eq!(validate_pack(&p, &files), vec![]);
        p["items"][1]["slots"][0]["vertical"] = json!("yes");
        let issues = validate_pack(&p, &files);
        assert!(issues.iter().any(|i| i.kind == IssueKind::Schema), "{issues:?}");
    }

    #[test]
    fn exam_settings_are_checked() {
        let mut p = minimal();
        p["exam"] = json!({ "questions": 1, "timeMinutes": 5, "sectionWeights": { "a": 1, "zz": 2 },
                            "grading": [{ "minPercent": 10, "grade": "2.0" }, { "minPercent": 5, "grade": "3.0" }] });
        let kinds: Vec<_> = validate_pack(&p, &HashSet::new()).into_iter().map(|i| (i.kind, i.detail)).collect();
        assert!(kinds.contains(&(IssueKind::GradingStart, None)), "{kinds:?}");
        assert!(kinds.contains(&(IssueKind::GradingOrder, Some("3.0".into()))), "{kinds:?}");
        assert!(kinds.contains(&(IssueKind::UnknownSection, Some("zz".into()))), "{kinds:?}");
    }

    #[test]
    fn semantic_errors_are_reported() {
        let mut p = minimal();
        p["sections"][0]["notes"] = json!("notes/a.md");
        p["items"][0]["correct"] = json!([5]);
        let dup = p["items"][0].clone();
        p["items"].as_array_mut().unwrap().push(dup);
        p["items"][1]["section"] = json!("zzz");
        let kinds: Vec<_> = validate_pack(&p, &HashSet::new()).into_iter().map(|i| i.kind).collect();
        for k in [IssueKind::MissingFile, IssueKind::CorrectOutOfRange, IssueKind::DuplicateItemId, IssueKind::UnknownSection] {
            assert!(kinds.contains(&k), "missing {k:?} in {kinds:?}");
        }
    }
}
