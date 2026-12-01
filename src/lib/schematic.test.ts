import { describe, expect, it } from "vitest";
import { BUILTIN_SYMBOLS } from "../symbols/builtin";
import { BUILTIN_LABELS, resolveSymbol } from "../symbols/symbols";
import { gradeFill, gradeHotspot, inRegion } from "./schematic";
import type { Region, Slot } from "./types";

describe("inRegion", () => {
  it("handles rectangles", () => {
    const r: Region = { shape: "rect", correct: true, x: 0.2, y: 0.2, w: 0.2, h: 0.1 };
    expect(inRegion(r, 0.3, 0.25, 1)).toBe(true);
    expect(inRegion(r, 0.3, 0.35, 1)).toBe(false);
  });

  it("measures circles in width units, so a wide image keeps them round", () => {
    const c: Region = { shape: "circle", correct: true, cx: 0.5, cy: 0.5, r: 0.1 };
    // Image 2:1 (aspect 0.5): 0.15 of the height is 0.075 of the width → inside.
    expect(inRegion(c, 0.5, 0.65, 0.5)).toBe(true);
    // Same point on a square image: 0.15 > 0.1 → outside.
    expect(inRegion(c, 0.5, 0.65, 1)).toBe(false);
  });

  it("handles concave polygons", () => {
    // An L shape: the notch at the top right is outside.
    const l: Region = { shape: "polygon", correct: true, points: [[0, 0], [0.5, 0], [0.5, 0.5], [1, 0.5], [1, 1], [0, 1]] };
    expect(inRegion(l, 0.25, 0.25, 1)).toBe(true);
    expect(inRegion(l, 0.75, 0.75, 1)).toBe(true);
    expect(inRegion(l, 0.75, 0.25, 1)).toBe(false);
  });
});

describe("gradeHotspot", () => {
  const regions: Region[] = [
    { shape: "rect", correct: false, label: "R", x: 0, y: 0, w: 0.5, h: 0.5 },
    { shape: "rect", correct: true, label: "C", x: 0.4, y: 0.4, w: 0.5, h: 0.5 },
  ];
  it("prefers a correct region where regions overlap", () => {
    expect(gradeHotspot(regions, 0.45, 0.45, 1)).toEqual({ outcome: "good", hit: 1 });
    expect(gradeHotspot(regions, 0.1, 0.1, 1)).toEqual({ outcome: "bad", hit: 0 });
    expect(gradeHotspot(regions, 0.99, 0.01, 1)).toEqual({ outcome: "bad", hit: -1 });
  });
});

describe("gradeFill", () => {
  const slots: Slot[] = ["a", "b", "c", "d"].map((id) => ({ id, x: 0, y: 0, w: 0.1, h: 0.1, answer: `sym_${id}` }));
  it("grades each slot and maps the share to an outcome", () => {
    const all = { a: "sym_a", b: "sym_b", c: "sym_c", d: "sym_d" };
    expect(gradeFill(slots, all).outcome).toBe("good");
    expect(gradeFill(slots, { ...all, c: "sym_x", d: null })).toEqual({ outcome: "almost", correct: [true, true, false, false] });
    expect(gradeFill(slots, { a: "sym_a" }).outcome).toBe("bad");
  });
});

describe("symbols", () => {
  it("has a drawing for every built-in symbol id", () => {
    const missing = Object.keys(BUILTIN_LABELS).filter((id) => !BUILTIN_SYMBOLS[id]);
    expect(missing).toEqual([]);
    expect(Object.keys(BUILTIN_SYMBOLS).filter((id) => !(id in BUILTIN_LABELS))).toEqual([]);
  });

  it("resolves pack symbols first, then built-in ones", () => {
    const pack = { symbols: { rezystor: { label: "Mój rezystor", image: "assets/r.svg" }, wlasny: { label: "Własny", image: "assets/w.svg" } } };
    expect(resolveSymbol("rezystor", pack)).toMatchObject({ kind: "image", label: "Mój rezystor" });
    expect(resolveSymbol("cewka", pack)).toMatchObject({ kind: "builtin", label: "Cewka (indukcyjność)" });
    expect(resolveSymbol("nie_ma", pack)).toMatchObject({ kind: "unknown" });
  });
});
