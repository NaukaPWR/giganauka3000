import { describe, expect, it } from "vitest";
import { boxCounts, dueSummary, mastery, previewDue, reviewQueue } from "./progress";
import type { ItemState, ItemType } from "./types";

const st = (box: number, due: string): ItemState => ({ box, due, attempts: 1, good: 1, lastResult: "good", lastAt: 0 });
const items = (n: number, type: ItemType = "mcq") => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, type }));

describe("mastery", () => {
  it("averages box positions and skips unsupported types", () => {
    const list = [...items(2), { id: "h", type: "hotspot" as ItemType }];
    expect(mastery(list, undefined)).toEqual({ done: 0, total: 2, ratio: 0 });
    expect(mastery(list, { q0: st(5, "2026-12-20"), q1: st(3, "2026-12-05") })).toEqual({ done: 1, total: 2, ratio: 0.75 });
  });
});

describe("review", () => {
  const today = "2026-12-01";
  const progress = { q0: st(2, "2026-12-01"), q1: st(1, "2026-11-30"), q2: st(3, "2026-12-04") };
  const list = items(15);

  it("counts due and new questions", () => {
    expect(dueSummary(list, progress, today)).toEqual({ due: 2, fresh: 12, session: 12 });
  });

  it("puts due questions first (lowest box first), then at most 10 new ones in order", () => {
    const q = reviewQueue(list, progress, today, () => 0.5).map((i) => i.id);
    expect(q.slice(0, 2)).toEqual(["q1", "q0"]);
    expect(q.slice(2)).toEqual(["q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10", "q11", "q12"]);
    expect(q).not.toContain("q2");
  });

  it("counts boxes", () => {
    expect(boxCounts(list, progress)).toEqual({ boxes: [1, 1, 1, 0, 0], fresh: 12 });
  });
});

describe("previewDue", () => {
  const today = "2026-12-01";
  it("mirrors the Rust scheduling rules", () => {
    expect(previewDue(undefined, "good", today)).toBe(2);
    expect(previewDue(st(2, today), "good", today)).toBe(4);
    expect(previewDue(st(5, today), "good", today)).toBe(16);
    expect(previewDue(st(3, "2026-12-05"), "good", today)).toBe(4);
    expect(previewDue(st(4, today), "almost", today)).toBe(1);
    expect(previewDue(st(4, today), "bad", today)).toBe(1);
  });
});
