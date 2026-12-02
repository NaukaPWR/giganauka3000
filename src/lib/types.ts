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
export const SUPPORTED_TYPES: ReadonlySet<ItemType> = new Set([
  "mcq",
  "flashcard",
  "open",
  "order",
  "formula",
  "numeric",
  "hotspot",
  "fill_schematic",
  "sketch",
]);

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

/** Coordinates are fractions of the image width (x, w, cx, r) and height (y, h, cy). */
export type Region =
  | { shape: "rect"; correct: boolean; label?: string; x: number; y: number; w: number; h: number }
  | { shape: "circle"; correct: boolean; label?: string; cx: number; cy: number; r: number }
  | { shape: "polygon"; correct: boolean; label?: string; points: [number, number][] };

export interface HotspotItem extends ItemBase {
  type: "hotspot";
  q: string;
  image: string;
  regions: Region[];
}

export interface Slot {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Symbol id */
  answer: string;
  /** The slot sits on a vertical wire: built-in symbols are turned 90°. */
  vertical?: boolean;
}

export interface FillSchematicItem extends ItemBase {
  type: "fill_schematic";
  q: string;
  image: string;
  /** Symbol ids offered to the student */
  palette: string[];
  slots: Slot[];
}

export interface SketchItem extends ItemBase {
  type: "sketch";
  q: string;
  reference: string;
  background?: string;
  checklist?: string[];
}

export type Item =
  | McqItem
  | FlashcardItem
  | OpenItem
  | OrderItem
  | FormulaItem
  | NumericItem
  | HotspotItem
  | FillSchematicItem
  | SketchItem;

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
  language?: "pl";
  description?: string;
  created?: string;
  updated?: string;
  cover?: string;
  source?: string;
}

export interface PackSymbol {
  label: string;
  /** Path inside the pack, e.g. assets/falownik.svg */
  image: string;
}

export interface ExamSettings {
  questions: number;
  timeMinutes: number;
  types?: ItemType[];
  sectionWeights?: Record<string, number>;
  grading: Threshold[];
}

export interface Pack {
  format: "giganauka/1";
  meta: PackMeta;
  exam?: ExamSettings;
  sections: Section[];
  items: Item[];
  /** Pack's own schematic symbols (id → label + image); added to the built-in library. */
  symbols?: Record<string, PackSymbol>;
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
  | { type: "open"; text: string; checked: boolean[] }
  | { type: "hotspot"; x: number; y: number }
  | { type: "fill"; placed: Record<string, string | null> }
  | { type: "sketch"; drawing: string; checked: boolean[] };

export interface DraftSummary {
  key: string;
  id: string;
  title: string;
  version: string;
  items: number;
  sections: number;
  updatedAt: number;
}

export interface LoadedDraft {
  key: string;
  dir: string;
  pack: Pack;
  issues: Issue[];
}

export interface GitHubUser {
  login: string;
  name: string | null;
}

export type GroupAccess = "write" | "read" | "none";

export interface SocialStatus {
  /** owner/repo of the group's progress repository */
  group: string;
  loggedIn: boolean;
  user: GitHubUser | null;
  access: GroupAccess | null;
  /** Signed in, but GitHub could not be reached. */
  offline: boolean;
}

export interface DeviceCode {
  userCode: string;
  verificationUri: string;
  interval: number;
  expiresIn: number;
}

export type AuthError =
  | { code: "network"; detail: string }
  | { code: "denied" }
  | { code: "expired" }
  | { code: "cancelled" }
  | { code: "noPendingLogin" }
  | { code: "gitHub"; status: number; detail: string }
  | { code: "keychain"; detail: string }
  | { code: "notLoggedIn" }
  | { code: "storage"; detail: string };

export interface CatalogEntry {
  id: string;
  title: string;
  course?: string;
  version: string;
  description?: string;
  size: number;
  sha256: string;
  release: string;
  asset: string;
  updated?: string;
}

export interface CatalogList {
  packs: CatalogEntry[];
  fetchedAt: number;
  offline: boolean;
}

export type CatalogError =
  | { code: "notLoggedIn" }
  | { code: "noAccess" }
  | { code: "network"; detail: string }
  | { code: "invalidIndex"; detail: string }
  | { code: "notFound"; what: string }
  | { code: "checksum" }
  | { code: "tooLarge" }
  | { code: "mismatch"; detail: string }
  | { code: "pack"; error: PackError }
  | { code: "gitHub"; status: number; detail: string }
  | { code: "storage"; detail: string }
  | { code: "versionExists"; version: string }
  | { code: "publish"; step: "release" | "asset" | "index" | "tag"; status: number; detail: string };

export interface FriendSummary {
  login: string;
  name: string;
  updated: string;
  level: number;
  xpTotal: number;
  xpWeek: number;
  weekStart: string;
  streak: number;
  bestStreak: number;
  badges: string[];
  /** pack id → mastered 0–1 */
  packs: Record<string, number>;
  /** [ISO time, text] */
  recent: [string, string][];
}

export interface FriendsData {
  me: string | null;
  friends: FriendSummary[];
  fetchedAt: number;
  publishedAt: number | null;
  offline: boolean;
  error: AuthError | null;
}

export interface SocialSettings {
  shareEnabled: boolean;
  displayName: string | null;
  githubLogin: string | null;
  githubName: string | null;
}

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
  | "gradingOrder"
  | "noCorrectRegion"
  | "outsidePicture"
  | "unknownSymbol"
  | "answerNotInPalette"
  | "duplicateSlotId";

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
