// Derived views of the Leitner state: mastery bars, due counts, review queues, next intervals.
// Scheduling itself lives in Rust (src-tauri/src/study/rules.rs); previewDue mirrors it for labels only.
import { shuffled } from "./random";
import { SUPPORTED_TYPES, type ItemState, type ItemType, type Outcome } from "./types";

export const MAX_BOX = 5;
export const INTERVALS = [1, 2, 4, 8, 16];
/** New (never answered) questions added to one review session. */
export const NEW_PER_SESSION = 10;

type ItemLike = { id: string; type: ItemType };
type PackProgress = Record<string, ItemState> | undefined;

export interface Mastery {
  /** Questions in the last box. */
  done: number;
  total: number;
  /** 0–1: average box position (new = 0, box 5 = 1). */
  ratio: number;
}

const studyable = <T extends ItemLike>(items: readonly T[]) => items.filter((it) => SUPPORTED_TYPES.has(it.type));

/** Mastery from Leitner boxes; types not supported yet ("wkrótce") do not count. */
export function mastery(items: readonly ItemLike[], progress: PackProgress): Mastery {
  const counted = studyable(items);
  let points = 0;
  let done = 0;
  for (const it of counted) {
    const box = progress?.[it.id]?.box ?? 0;
    if (box) points += (box - 1) / (MAX_BOX - 1);
    if (box === MAX_BOX) done++;
  }
  return { done, total: counted.length, ratio: counted.length ? points / counted.length : 0 };
}

export const isDue = (s: ItemState, today: string) => s.due <= today;

export interface DueSummary {
  due: number;
  fresh: number;
  /** Size of today's review session: all due + up to NEW_PER_SESSION new. */
  session: number;
}

export function dueSummary(items: readonly ItemLike[], progress: PackProgress, today: string): DueSummary {
  let due = 0;
  let fresh = 0;
  for (const it of studyable(items)) {
    const s = progress?.[it.id];
    if (!s) fresh++;
    else if (isDue(s, today)) due++;
  }
  return { due, fresh, session: due + Math.min(fresh, NEW_PER_SESSION) };
}

/** Today's review: due questions (lowest box first, shuffled within a box), then new ones in pack order. */
export function reviewQueue<T extends ItemLike>(
  items: readonly T[],
  progress: PackProgress,
  today: string,
  rand: () => number = Math.random,
): T[] {
  const candidates = studyable(items);
  const due = shuffled(
    candidates.filter((it) => progress?.[it.id] && isDue(progress[it.id], today)),
    rand,
  ).sort((a, b) => progress![a.id].box - progress![b.id].box);
  const fresh = candidates.filter((it) => !progress?.[it.id]).slice(0, NEW_PER_SESSION);
  return [...due, ...fresh];
}

/** Boxes 1–5 counts (index 0 = box 1) plus never answered questions. */
export function boxCounts(items: readonly ItemLike[], progress: PackProgress): { boxes: number[]; fresh: number } {
  const boxes = [0, 0, 0, 0, 0];
  let fresh = 0;
  for (const it of studyable(items)) {
    const box = progress?.[it.id]?.box;
    if (box) boxes[box - 1]++;
    else fresh++;
  }
  return { boxes, fresh };
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** In how many days the question comes back after this outcome (mirrors rules::schedule). */
export function previewDue(state: ItemState | undefined, outcome: Outcome, today: string): number {
  if (outcome !== "good") return 1;
  if (state && state.due > today) return daysBetween(today, state.due);
  const box = Math.min((state?.box ?? 1) + 1, MAX_BOX);
  return INTERVALS[box - 1];
}

export { daysBetween };
