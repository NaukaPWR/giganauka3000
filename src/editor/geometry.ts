// Drawing on pictures: coordinates are fractions of the image width/height, rounded for pack.json.

export interface Pt {
  x: number;
  y: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const round4 = (v: number) => Math.round(v * 10_000) / 10_000;

/** Rectangle spanned by two corners (any order), clamped to the picture. */
export function rectFrom(a: Pt, b: Pt): { x: number; y: number; w: number; h: number } {
  const x1 = clamp01(Math.min(a.x, b.x));
  const y1 = clamp01(Math.min(a.y, b.y));
  const x2 = clamp01(Math.max(a.x, b.x));
  const y2 = clamp01(Math.max(a.y, b.y));
  return { x: round4(x1), y: round4(y1), w: round4(x2 - x1), h: round4(y2 - y1) };
}

/** Circle radius (fraction of the width) from the centre to a point; `aspect` = height / width. */
export function radiusFrom(center: Pt, p: Pt, aspect: number): number {
  const dx = p.x - center.x;
  const dy = (p.y - center.y) * aspect;
  return round4(Math.sqrt(dx * dx + dy * dy));
}

/** Pointer position inside an element as fractions of its size. */
export function relPoint(e: { clientX: number; clientY: number }, el: Element): Pt {
  const box = el.getBoundingClientRect();
  return { x: clamp01((e.clientX - box.left) / box.width), y: clamp01((e.clientY - box.top) / box.height) };
}

/** Big enough to be a deliberate shape rather than a stray click. */
export const MIN_SIZE = 0.01;
