// Symbol lookup for fill_schematic: the built-in library (schema/symbols.json + drawings)
// plus a pack's own symbols (label + image from its assets).
import library from "../../schema/symbols.json";
import type { Pack } from "../lib/types";
import { BUILTIN_SYMBOLS } from "./builtin";

export type SymbolInfo =
  | { id: string; label: string; kind: "builtin"; markup: string }
  | { id: string; label: string; kind: "image"; image: string }
  | { id: string; label: string; kind: "unknown" };

export const BUILTIN_LABELS: Record<string, string> = library.symbols;

/** A pack's own symbol wins over a built-in one with the same id (the validator warns about it). */
export function resolveSymbol(id: string, pack: Pick<Pack, "symbols">): SymbolInfo {
  const own = pack.symbols?.[id];
  if (own) return { id, label: own.label, kind: "image", image: own.image };
  const markup = BUILTIN_SYMBOLS[id];
  if (markup) return { id, label: BUILTIN_LABELS[id] ?? id, kind: "builtin", markup };
  return { id, label: id, kind: "unknown" };
}
