// Pure helpers for the pack editor: new items, ids, moving things around, issue navigation.
import type { ExamSettings, Item, ItemType, Pack, Section, Threshold } from "../lib/types";

export const ITEM_TYPES: ItemType[] = ["mcq", "flashcard", "open", "formula", "numeric", "order", "hotspot", "fill_schematic", "sketch"];

/** Matches the schema pattern for ids. */
export const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

const SHORT: Record<ItemType, string> = {
  mcq: "mcq",
  flashcard: "fc",
  open: "open",
  formula: "wzor",
  numeric: "num",
  order: "kol",
  hotspot: "hot",
  fill_schematic: "schemat",
  sketch: "szkic",
};

/** Readable, never random: `<section>-<type>-NN`, the first number not taken. */
export function nextItemId(sectionId: string, type: ItemType, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const id = `${sectionId}-${SHORT[type]}-${String(n).padStart(2, "0")}`;
    if (!taken.has(id)) return id;
  }
}

export function nextSectionId(taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) if (!taken.has(`dzial-${n}`)) return `dzial-${n}`;
}

/** A new item with the fields its type requires (empty, so the validator points at what to fill). */
export function newItem(type: ItemType, sectionId: string, taken: ReadonlySet<string>): Item {
  const base = { id: nextItemId(sectionId, type, taken), section: sectionId };
  switch (type) {
    case "mcq":
      return { ...base, type, q: "", options: ["", ""], correct: [0] };
    case "flashcard":
      return { ...base, type, front: "", back: "" };
    case "open":
      return { ...base, type, q: "", answer: "", keywords: [] };
    case "formula":
      return { ...base, type, q: "", answer: "", variables: { x: [1, 10] } };
    case "numeric":
      return { ...base, type, q: "", answer: 0 };
    case "order":
      return { ...base, type, q: "", steps: ["", ""] };
    case "hotspot":
      return { ...base, type, q: "", image: "", regions: [] };
    case "fill_schematic":
      return { ...base, type, q: "", image: "", palette: [], slots: [] };
    case "sketch":
      return { ...base, type, q: "", reference: "" };
  }
}

/** Copy of an item with a fresh id. */
export function duplicateItem(item: Item, taken: ReadonlySet<string>): Item {
  return { ...structuredClone(item), id: nextItemId(item.section, item.type, taken) };
}

export function move<T>(list: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list.slice();
  const out = list.slice();
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

/** Moving an item within its section: swaps with the neighbour of the same section in the items array. */
export function moveItemInSection(items: readonly Item[], index: number, delta: -1 | 1): Item[] {
  const section = items[index].section;
  let j = index + delta;
  while (j >= 0 && j < items.length && items[j].section !== section) j += delta;
  if (j < 0 || j >= items.length) return items.slice();
  const out = items.slice();
  [out[index], out[j]] = [out[j], out[index]];
  return out;
}

/** Renames a section and keeps its items (and exam weights) pointing at it. */
export function renameSection(pack: Pack, index: number, newId: string): Pack {
  const oldId = pack.sections[index].id;
  const sections = pack.sections.map((s, i): Section => (i === index ? { ...s, id: newId } : s));
  const items = pack.items.map((it) => (it.section === oldId ? { ...it, section: newId } : it));
  let exam = pack.exam;
  if (exam?.sectionWeights && oldId in exam.sectionWeights) {
    const { [oldId]: w, ...rest } = exam.sectionWeights;
    exam = { ...exam, sectionWeights: { ...rest, [newId]: w } };
  }
  return { ...pack, sections, items, exam };
}

export const PWR_GRADING: Threshold[] = [
  { minPercent: 0, grade: "2.0" },
  { minPercent: 50, grade: "3.0" },
  { minPercent: 60, grade: "3.5" },
  { minPercent: 70, grade: "4.0" },
  { minPercent: 80, grade: "4.5" },
  { minPercent: 90, grade: "5.0" },
  { minPercent: 97, grade: "5.5" },
];

export const DEFAULT_EXAM: ExamSettings = { questions: 20, timeMinutes: 30, grading: PWR_GRADING };

export type Selection =
  | { kind: "meta" }
  | { kind: "exam" }
  | { kind: "symbols" }
  | { kind: "section"; index: number }
  | { kind: "item"; index: number };

/** Where a validation issue points: `items[3].options` → item 3, `sections[1].notes` → section 1, … */
export function issueTarget(at: string): Selection | null {
  const item = /^items\[(\d+)\]/.exec(at);
  if (item) return { kind: "item", index: Number(item[1]) };
  const section = /^sections\[(\d+)\]/.exec(at);
  if (section) return { kind: "section", index: Number(section[1]) };
  if (at.startsWith("meta")) return { kind: "meta" };
  if (at.startsWith("exam")) return { kind: "exam" };
  if (at.startsWith("symbols")) return { kind: "symbols" };
  return null;
}

/** Short label of an item for the tree: its question text without Markdown. */
export function itemLabel(item: Item): string {
  const text = item.type === "flashcard" ? item.front : (item.q ?? "");
  return text.replace(/[#*_`>$\\]/g, "").replace(/\s+/g, " ").trim();
}
