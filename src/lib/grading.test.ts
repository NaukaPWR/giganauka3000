import { describe, expect, it } from "vitest";
import { gradeMcq, gradeOrder, keyPointFound, shuffleSteps } from "./grading";

describe("gradeMcq", () => {
  it("requires exactly the correct set", () => {
    expect(gradeMcq(new Set([2]), [2])).toBe(true);
    expect(gradeMcq(new Set([0, 1, 3]), [0, 1, 3])).toBe(true);
    expect(gradeMcq(new Set([0, 1]), [0, 1, 3])).toBe(false);
    expect(gradeMcq(new Set([0, 1, 2, 3]), [0, 1, 3])).toBe(false);
    expect(gradeMcq(new Set(), [1])).toBe(false);
  });
});

describe("gradeOrder", () => {
  it("compares by content so identical steps are interchangeable", () => {
    const steps = ["a", "x", "b", "x"];
    expect(gradeOrder(["a", "x", "b", "x"], steps)).toEqual([true, true, true, true]);
    expect(gradeOrder(["x", "a", "b", "x"], steps)).toEqual([false, false, true, true]);
  });
});

describe("shuffleSteps", () => {
  it("returns a permutation that is not already correct", () => {
    const steps = ["a", "b", "c", "d"];
    for (let i = 0; i < 50; i++) {
      const order = shuffleSteps(steps);
      expect([...order].sort()).toEqual([0, 1, 2, 3]);
      expect(gradeOrder(order.map((j) => steps[j]), steps).every(Boolean)).toBe(false);
    }
  });

  it("handles duplicates and trivial cases", () => {
    const dup = ["x", "x", "y"];
    const order = shuffleSteps(dup, () => 0.99);
    expect(gradeOrder(order.map((j) => dup[j]), dup).every(Boolean)).toBe(false);
    expect(shuffleSteps(["same", "same"])).toEqual([0, 1]);
  });
});

describe("keyPointFound", () => {
  it("matches inflected Polish words without diacritics", () => {
    expect(keyPointFound("równolegle: wspólne napięcie", "Przy połączeniu równoległym napięcie jest wspólne")).toBe(true);
    expect(keyPointFound("szeregowo: wspólny prąd", "w szeregowym płynie ten sam prad, wspolny dla wszystkich")).toBe(true);
  });

  it("does not match unrelated answers", () => {
    expect(keyPointFound("Biogaz sterowalny, praca w podstawie", "PV zależy od pogody")).toBe(false);
    expect(keyPointFound("PV i wiatr niesterowalne", "")).toBe(false);
  });
});
