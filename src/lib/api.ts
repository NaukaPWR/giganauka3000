// Thin wrappers around the Rust commands (src-tauri/src/lib.rs).
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { ItemProgress, LoadedPack, Outcome, PackError, PackSummary, Progress } from "./types";

export const importPack = (path: string) => invoke<PackSummary>("import_pack", { path });
export const listPacks = () => invoke<PackSummary[]>("list_packs");
export const getPack = (id: string) => invoke<LoadedPack>("get_pack", { id });
export const loadProgress = () => invoke<Progress>("load_progress");
export const recordResult = (packId: string, itemId: string, outcome: Outcome) =>
  invoke<ItemProgress>("record_result", { packId, itemId, outcome });

/** URL for a file inside an installed pack (served by Tauri's asset protocol). */
export function packFileUrl(dir: string, relPath: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return convertFileSrc(`${dir}${sep}${relPath.split("/").join(sep)}`);
}

export function isPackError(e: unknown): e is PackError {
  return typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string";
}
