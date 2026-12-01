// Types mirroring schema/pack.schema.json (format giganauka/1) and the Rust commands.

export type ItemType =
  | "mcq"
  | "flashcard"
  | "open"
  | "formula"
  | "numeric"
  | "order"
  | "hotspot"
  | "fill_schematic"
  | "sketch";

/** Types the app can study so far; the rest are shown as "coming soon". */
export const SUPPORTED_TYPES: ReadonlySet<ItemType> = new Set(["mcq", "flashcard", "open", "order", "formula", "numeric"]);

interface ItemBase {
  id: string;
  section: string;
  q?: string;
  image?: string;
  explain?: string;
  tags?: string[];
  difficulty?: 1 | 2 | 3;
  exam?: boolean;
}

export interface McqItem extends ItemBase {
  type: "mcq";
  q: string;
  options: string[];
  correct: number[];
  shuffle?: boolean;
}

export interface FlashcardItem extends ItemBase {
  type: "flashcard";
  front: string;
  back: string;
}

export interface OpenItem extends ItemBase {
  type: "open";
  q: string;
  answer: string;
  keywords?: string[];
}

export interface OrderItem extends ItemBase {
  type: "order";
  q: string;
  steps: string[];
}

export interface FormulaItem extends ItemBase {
  type: "formula";
  q: string;
  /** Expression in math.js syntax. */
  answer: string;
  /** Variable name → [min, max] range used for equivalence checking. */
  variables: Record<string, [number, number]>;
  display?: string;
  lhs?: string;
  tolerance?: number;
}

export interface NumericItem extends ItemBase {
  type: "numeric";
  q: string;
  answer: number;
  unit?: string;
  tolerance?: number;
  absTolerance?: number;
  solution?: string;
}

export interface UnsupportedItem extends ItemBase {
  type: "hotspot" | "fill_schematic" | "sketch";
}

export type Item = McqItem | FlashcardItem | OpenItem | OrderItem | FormulaItem | NumericItem | UnsupportedItem;

export interface Section {
  id: string;
  title: string;
  group?: string;
  notes?: string;
  color?: string;
}

export interface PackMeta {
  id: string;
  title: string;
  course?: string;
  author?: string;
  version: string;
  description?: string;
}

export interface Pack {
  format: "giganauka/1";
  meta: PackMeta;
  sections: Section[];
  items: Item[];
}

export interface ItemRef {
  id: string;
  type: ItemType;
  section: string;
}

export interface PackSummary {
  id: string;
  title: string;
  course: string | null;
  version: string;
  description: string | null;
  sectionCount: number;
  items: ItemRef[];
}

export interface LoadedPack {
  /** Absolute directory of the unpacked pack. */
  dir: string;
  pack: Pack;
}

export type Outcome = "good" | "almost" | "bad";

/** Leitner state of one question (src-tauri/src/study). */
export interface ItemState {
  /** 1–5 */
  box: number;
  /** Next review day, YYYY-MM-DD (local). */
  due: string;
  attempts: number;
  good: number;
  lastResult: Outcome;
  lastAt: number;
}

/** pack id → item id → state */
export type Progress = Record<string, Record<string, ItemState>>;

export interface Level {
  level: number;
  /** XP collected within the current level. */
  into: number;
  /** XP needed to finish the current level. */
  size: number;
}

export interface Stats {
  xp: number;
  level: Level;
  streak: number;
  /** Local date, YYYY-MM-DD. */
  today: string;
  todayMinutes: number;
  goalMinutes: number;
  todayAnswers: number;
  todayXp: number;
}

export interface Badge {
  /** streak7, flashcards100, xp1000 or section:<pack>/<section> */
  id: string;
  earnedAt: number;
}

export interface StudyState {
  items: Progress;
  stats: Stats;
  badges: Badge[];
}

export interface RecordResult {
  item: ItemState;
  xp: number;
  levelUp: boolean;
  stats: Stats;
  newBadges: Badge[];
}

export interface Threshold {
  minPercent: number;
  grade: string;
}

export interface ExamPlan {
  itemIds: string[];
  timeMinutes: number;
  grading: Threshold[];
  /** How many questions could appear at all. */
  eligible: number;
  /** The pack defines its own exam settings. */
  fromPack: boolean;
}

export interface ExamRecord {
  id: number;
  packId: string;
  finishedAt: number;
  durationSecs: number;
  questions: number;
  percent: number;
  grade: string;
  passed: boolean;
}

export interface ExamResult {
  exam: ExamRecord;
  top: boolean;
  items: Record<string, ItemState>;
  xp: number;
  levelUp: boolean;
  stats: Stats;
  newBadges: Badge[];
}

/** What the student answered, kept for the review after an exam. */
export type ExamResponse =
  | { type: "mcq"; selected: number[] }
  | { type: "order"; arranged: string[] }
  | { type: "formula"; text: string; tex: string | null }
  | { type: "numeric"; text: string; value: number }
  | { type: "open"; text: string; checked: boolean[] };

export interface DayActivity {
  day: string;
  answers: number;
  good: number;
  xp: number;
  minutes: number;
}

export type IssueKind =
  | "schema"
  | "duplicateSectionId"
  | "duplicateItemId"
  | "unknownSection"
  | "correctOutOfRange"
  | "missingFile"
  | "unsafePath"
  | "emptyRange"
  | "formulaChars"
  | "formulaSymbols"
  | "gradingStart"
  | "gradingOrder";

export interface Issue {
  kind: IssueKind;
  at: string;
  detail?: string;
}

export type PackError =
  | { code: "cannotRead"; detail: string }
  | { code: "notZip" }
  | { code: "noPackJson" }
  | { code: "invalidJson"; detail: string }
  | { code: "tooLarge" }
  | { code: "invalid"; issues: Issue[] }
  | { code: "notFound" }
  | { code: "io"; detail: string };
