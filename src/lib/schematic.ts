// Grading for picture questions: hotspot (point in region) and fill_schematic (symbols in slots).
import type { Outcome, Region, Slot } from "./types";

/** Ray casting; works on fractions because scaling x and y does not change inside/outside. */
function inPolygon(points: [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Is the point (fractions of width/height) inside the region? `aspect` = image height / width,
 * needed for circles: their radius is a fraction of the width.
 */
export function inRegion(region: Region, x: number, y: number, aspect: number): boolean {
  switch (region.shape) {
    case "rect":
      return x >= region.x && x <= region.x + region.w && y >= region.y && y <= region.y + region.h;
    case "circle": {
      const dx = x - region.cx;
      const dy = (y - region.cy) * aspect;
      return dx * dx + dy * dy <= region.r * region.r;
    }
    case "polygon":
      return inPolygon(region.points, x, y);
  }
}

export interface HotspotGrade {
  outcome: Outcome;
  /** The region that was hit (a correct one wins when regions overlap), or -1. */
  hit: number;
}

export function gradeHotspot(regions: readonly Region[], x: number, y: number, aspect: number): HotspotGrade {
  const hits = regions.map((r, i) => (inRegion(r, x, y, aspect) ? i : -1)).filter((i) => i >= 0);
  const correct = hits.find((i) => regions[i].correct);
  if (correct !== undefined) return { outcome: "good", hit: correct };
  return { outcome: "bad", hit: hits[0] ?? -1 };
}

export interface FillGrade {
  outcome: Outcome;
  /** Per slot, in item order. */
  correct: boolean[];
}

/** Each slot separately (SPEC): all right → good, at least half → almost, otherwise bad. */
export function gradeFill(slots: readonly Slot[], placed: Record<string, string | null>): FillGrade {
  const correct = slots.map((s) => placed[s.id] === s.answer);
  const right = correct.filter(Boolean).length;
  const outcome: Outcome = right === slots.length ? "good" : right * 2 >= slots.length ? "almost" : "bad";
  return { outcome, correct };
}
