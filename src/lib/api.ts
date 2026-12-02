// Thin wrappers around the Rust commands (src-tauri/src/lib.rs).
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  CatalogEntry,
  CatalogList,
  DayActivity,
  DeviceCode,
  FriendsData,
  SocialSettings,
  SocialStatus,
  DraftSummary,
  Issue,
  LoadedDraft,
  Pack,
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
export const deletePack = (id: string, forgetProgress: boolean) => invoke<void>("delete_pack", { id, forgetProgress });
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

// Friends: GitHub sign-in (tokens stay in Rust and the system keychain)
export const socialStatus = () => invoke<SocialStatus>("social_status");
export const authStart = () => invoke<DeviceCode>("auth_start");
export const authWait = () => invoke<SocialStatus>("auth_wait");
export const authCancel = () => invoke<void>("auth_cancel");
export const authLogout = () => invoke<void>("auth_logout");
export const socialSettings = () => invoke<SocialSettings>("social_settings");
export const socialSetSharing = (on: boolean) => invoke<void>("social_set_sharing", { on });
export const socialSetName = (name: string) => invoke<void>("social_set_name", { name });
/** Exactly what sharing would send (nothing is sent). */
export const socialPreview = () => invoke<unknown>("social_preview");
/** Short activity line for the friends feed (kept locally until shared). */
export const socialNote = (text: string) => invoke<void>("social_note", { text }).catch(() => {});
export const socialFriends = () => invoke<FriendsData>("social_friends");
export type SyncReason = "open" | "timer" | "session" | "manual";
export const socialSync = (reason: SyncReason) => invoke<FriendsData>("social_sync", { reason });
/** Background sync: errors are ignored (the screen shows the cached state). */
export const socialSyncQuiet = (reason: SyncReason) => socialSync(reason).catch(() => null);
export const socialDeleteMine = () => invoke<FriendsData>("social_delete_mine");

// Progress backup (.gnpostep)
export const progressExport = (dest: string) => invoke<void>("progress_export", { dest });
export const progressImport = (src: string) => invoke<{ savedAs: string }>("progress_import", { src });

// App self-update (release builds only; the check returns null in dev)
export type UpdateInfo = { version: string; current: string; notes: string | null };
export type UpdateProgress = { received: number; total: number | null };
export const updateCheck = () => invoke<UpdateInfo | null>("update_check");
export const updateInstall = () => invoke<void>("update_install");
export const onUpdateProgress = (cb: (p: UpdateProgress) => void) => listen<UpdateProgress>("update-progress", (e) => cb(e.payload));

// .gnpack files opened from the system (double click / "Open with")
export const takePendingOpens = () => invoke<string[]>("take_pending_opens");
export const onOpenFiles = (cb: () => void) => listen("open-files", () => cb());

// Pack catalog (M7): NaukaPWR/giganauka-paczki
export const catalogList = () => invoke<CatalogList>("catalog_list");
export const catalogDownload = (id: string) => invoke<PackSummary>("catalog_download", { id });
export interface DownloadProgress {
  id: string;
  received: number;
  total: number;
}
export const catalogCanPublish = () => invoke<boolean>("catalog_can_publish").catch(() => false);
/** Owners only: export + release + asset + index.json. Repeat with bump "none" after a failure. */
export const catalogWithdraw = (id: string) => invoke<void>("catalog_withdraw", { id });
export const catalogPublish = (key: string, bump: Bump, install: boolean) => invoke<CatalogEntry>("catalog_publish", { key, bump, install });
export const onCatalogProgress = (cb: (p: DownloadProgress) => void) => listen<DownloadProgress>("catalog-progress", (e) => cb(e.payload));

// Pack editor (drafts)
export const listDrafts = () => invoke<DraftSummary[]>("list_drafts");
export const createDraft = (id: string, title: string) => invoke<string>("create_draft", { id, title });
export const draftFromPack = (packId: string) => invoke<string>("draft_from_pack", { packId });
export const draftFromFile = (path: string) => invoke<string>("draft_from_file", { path });
export const getDraft = (key: string) => invoke<LoadedDraft>("get_draft", { key });
export const saveDraft = (key: string, pack: Pack) => invoke<Issue[]>("save_draft", { key, pack });
export const deleteDraft = (key: string) => invoke<void>("delete_draft", { key });
export const draftAddAsset = (key: string, path: string) => invoke<string>("draft_add_asset", { key, path });
export const draftReadNote = (key: string, rel: string) => invoke<string>("draft_read_note", { key, rel });
export const draftWriteNote = (key: string, rel: string, text: string) => invoke<void>("draft_write_note", { key, rel, text });
export type Bump = "none" | "patch" | "minor" | "major";
export const exportDraft = (key: string, dest: string, bump: Bump, install: boolean) =>
  invoke<{ pack: PackSummary; installed: boolean }>("export_draft", { key, dest, bump, install });

/** URL for a file inside an installed pack (served by Tauri's asset protocol). */
export function packFileUrl(dir: string, relPath: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return convertFileSrc(`${dir}${sep}${relPath.split("/").join(sep)}`);
}

export function isPackError(e: unknown): e is PackError {
  return typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string";
}
