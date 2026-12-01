// Thin wrappers around the Rust commands (src-tauri/src/lib.rs).
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { DayActivity, LoadedPack, Outcome, PackError, PackSummary, RecordResult, StudyState } from "./types";

export const importPack = (path: string) => invoke<PackSummary>("import_pack", { path });
export const listPacks = () => invoke<PackSummary[]>("list_packs");
export const getPack = (id: string) => invoke<LoadedPack>("get_pack", { id });
export const loadStudyState = () => invoke<StudyState>("load_study_state");
/** `combo` = correct answers in a row right before this one in the session. */
export const recordAnswer = (packId: string, itemId: string, outcome: Outcome, combo: number) =>
  invoke<RecordResult>("record_answer", { packId, itemId, outcome, combo });
export const getActivity = (days: number) => invoke<DayActivity[]>("get_activity", { days });

/** URL for a file inside an installed pack (served by Tauri's asset protocol). */
export function packFileUrl(dir: string, relPath: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return convertFileSrc(`${dir}${sep}${relPath.split("/").join(sep)}`);
}

export function isPackError(e: unknown): e is PackError {
  return typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string";
}
