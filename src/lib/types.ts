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

/** Types that M1 can study; the rest are shown as "coming soon". */
export const SUPPORTED_TYPES: ReadonlySet<ItemType> = new Set(["mcq", "flashcard", "open", "order"]);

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

export interface UnsupportedItem extends ItemBase {
  type: "formula" | "numeric" | "hotspot" | "fill_schematic" | "sketch";
}

export type Item = McqItem | FlashcardItem | OpenItem | OrderItem | UnsupportedItem;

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

export interface ItemProgress {
  attempts: number;
  good: number;
  lastResult: Outcome;
  lastAt: number;
}

/** pack id → item id → progress */
export type Progress = Record<string, Record<string, ItemProgress>>;

export type IssueKind =
  | "schema"
  | "duplicateSectionId"
  | "duplicateItemId"
  | "unknownSection"
  | "correctOutOfRange"
  | "missingFile"
  | "unsafePath";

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
