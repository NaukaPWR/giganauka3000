import { SUPPORTED_TYPES, type ItemProgress, type ItemType } from "./types";

export interface Mastery {
  done: number;
  total: number;
  /** 0–1 */
  ratio: number;
}

/**
 * Share of studyable questions whose last answer was "good" ("umiem").
 * Types not supported yet ("wkrótce") do not count.
 */
export function mastery(
  items: readonly { id: string; type: ItemType }[],
  progress: Record<string, ItemProgress> | undefined,
): Mastery {
  const counted = items.filter((it) => SUPPORTED_TYPES.has(it.type));
  const done = counted.filter((it) => progress?.[it.id]?.lastResult === "good").length;
  return { done, total: counted.length, ratio: counted.length ? done / counted.length : 0 };
}
