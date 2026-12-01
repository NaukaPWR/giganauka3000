import { describe, expect, it } from "vitest";
import type { Item, Pack } from "../lib/types";
import { rectFrom, radiusFrom } from "./geometry";
import { duplicateItem, issueTarget, itemLabel, move, moveItemInSection, newItem, nextItemId, renameSection } from "./model";

describe("ids", () => {
  it("are readable and never collide", () => {
    const taken = new Set(["obwody-mcq-01", "obwody-mcq-02"]);
    expect(nextItemId("obwody", "mcq", taken)).toBe("obwody-mcq-03");
    expect(nextItemId("obwody", "fill_schematic", taken)).toBe("obwody-schemat-01");
    const it = newItem("numeric", "moc", new Set());
    expect(it).toMatchObject({ id: "moc-num-01", section: "moc", type: "numeric", answer: 0 });
    expect(duplicateItem(it, new Set([it.id])).id).toBe("moc-num-02");
  });
});

describe("moving", () => {
  const items = [
    { id: "a1", section: "a" },
    { id: "b1", section: "b" },
    { id: "a2", section: "a" },
  ] as Item[];
  it("moves within a section, skipping other sections", () => {
    expect(moveItemInSection(items, 2, -1).map((i) => i.id)).toEqual(["a2", "b1", "a1"]);
    expect(moveItemInSection(items, 0, -1).map((i) => i.id)).toEqual(["a1", "b1", "a2"]);
    expect(move(["x", "y", "z"], 0, 2)).toEqual(["y", "z", "x"]);
  });

  it("renames a section everywhere", () => {
    const pack = {
      sections: [{ id: "a", title: "A" }],
      items,
      exam: { questions: 1, timeMinutes: 1, grading: [], sectionWeights: { a: 2 } },
    } as unknown as Pack;
    const out = renameSection(pack, 0, "alfa");
    expect(out.sections[0].id).toBe("alfa");
    expect(out.items.filter((i) => i.section === "alfa").length).toBe(2);
    expect(out.exam?.sectionWeights).toEqual({ alfa: 2 });
  });
});

describe("issue navigation", () => {
  it("maps validator paths to editor places", () => {
    expect(issueTarget("items[3].options")).toEqual({ kind: "item", index: 3 });
    expect(issueTarget("sections[1].notes")).toEqual({ kind: "section", index: 1 });
    expect(issueTarget("meta.cover")).toEqual({ kind: "meta" });
    expect(issueTarget("exam.grading")).toEqual({ kind: "exam" });
    expect(issueTarget("symbols.moj")).toEqual({ kind: "symbols" });
    expect(issueTarget("pack.json")).toBeNull();
  });

  it("labels items by their text", () => {
    expect(itemLabel({ type: "mcq", q: "Ile **wynosi** $U$?" } as Item)).toBe("Ile wynosi U?");
  });
});

describe("geometry", () => {
  it("builds rectangles from corners in any order and clamps them", () => {
    expect(rectFrom({ x: 0.5, y: 0.6 }, { x: 0.2, y: 0.1 })).toEqual({ x: 0.2, y: 0.1, w: 0.3, h: 0.5 });
    expect(rectFrom({ x: -0.2, y: 0.5 }, { x: 0.3, y: 1.4 })).toEqual({ x: 0, y: 0.5, w: 0.3, h: 0.5 });
  });

  it("measures radii in width units", () => {
    expect(radiusFrom({ x: 0.5, y: 0.5 }, { x: 0.8, y: 0.5 }, 0.5)).toBe(0.3);
    expect(radiusFrom({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.9 }, 0.5)).toBe(0.2);
  });
});
