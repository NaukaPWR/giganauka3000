// Thin wrappers around the Rust commands (src-tauri/src/lib.rs).
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type {
  DayActivity,
  ExamPlan,
  ExamRecord,
  ExamResult,
  LoadedPack,
  Outcome,
  PackError,
  PackSummary,
  RecordResult,
  StudyState,
} from "./types";

export const importPack = (path: string) => invoke<PackSummary>("import_pack", { path });
export const listPacks = () => invoke<PackSummary[]>("list_packs");
export const getPack = (id: string) => invoke<LoadedPack>("get_pack", { id });
export const loadStudyState = () => invoke<StudyState>("load_study_state");
/** `combo` = correct answers in a row right before this one in the session. */
export const recordAnswer = (packId: string, itemId: string, outcome: Outcome, combo: number) =>
  invoke<RecordResult>("record_answer", { packId, itemId, outcome, combo });
export const getActivity = (days: number) => invoke<DayActivity[]>("get_activity", { days });
export const startExam = (packId: string) => invoke<ExamPlan>("start_exam", { packId });
/** `outcome: null` = not answered. Percent and grade are computed by the core. */
export const finishExam = (packId: string, answers: { itemId: string; outcome: Outcome | null }[], durationSecs: number) =>
  invoke<ExamResult>("finish_exam", { packId, answers, durationSecs });
export const listExams = (packId: string | null, limit: number) => invoke<ExamRecord[]>("list_exams", { packId, limit });

/** URL for a file inside an installed pack (served by Tauri's asset protocol). */
export function packFileUrl(dir: string, relPath: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return convertFileSrc(`${dir}${sep}${relPath.split("/").join(sep)}`);
}

export function isPackError(e: unknown): e is PackError {
  return typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string";
}
