import { describe, expect, it } from "vitest";
import { feed, sharedPacks, streaks, weekStart, weeklyRanking } from "./friends";
import type { FriendSummary } from "./types";

const f = (login: string, patch: Partial<FriendSummary>): FriendSummary => ({
  login,
  name: login[0].toUpperCase() + login.slice(1),
  updated: "",
  level: 1,
  xpTotal: 0,
  xpWeek: 0,
  weekStart: "2026-11-30",
  streak: 0,
  bestStreak: 0,
  badges: [],
  packs: {},
  recent: [],
  ...patch,
});

describe("friends", () => {
  it("finds Monday", () => {
    expect(weekStart(new Date(2026, 11, 3))).toBe("2026-11-30"); // Thursday
    expect(weekStart(new Date(2026, 10, 30))).toBe("2026-11-30"); // Monday itself
    expect(weekStart(new Date(2026, 11, 6))).toBe("2026-11-30"); // Sunday
  });

  it("ranks this week's XP and zeroes last week's summaries", () => {
    const rows = weeklyRanking(
      [f("ola", { xpWeek: 120 }), f("kuba", { xpWeek: 500, weekStart: "2026-11-23" }), f("oskar", { xpWeek: 310 })],
      "oskar",
      "2026-11-30",
    );
    expect(rows.map((r) => [r.login, r.xp, r.me])).toEqual([
      ["oskar", 310, true],
      ["ola", 120, false],
      ["kuba", 0, false],
    ]);
  });

  it("orders streaks and compares shared packs only", () => {
    expect(streaks([f("a", { streak: 2 }), f("b", { streak: 9 })], null).map((s) => s.login)).toEqual(["b", "a"]);
    const shared = sharedPacks(
      [f("kuba", { packs: { oze: 0.61, inna: 0.2 } }), f("oskar", { packs: { oze: 0.38 } })],
      "oskar",
      { oze: 0.4, demo: 0.1 },
      "Ty",
    );
    expect(shared).toEqual([
      {
        packId: "oze",
        people: [
          { login: "oskar", name: "Ty", mastered: 0.4, me: true },
          { login: "kuba", name: "Kuba", mastered: 0.61, me: false },
        ],
      },
    ]);
  });

  it("merges recent notes newest first", () => {
    const items = feed(
      [f("ola", { recent: [["2026-12-01T10:00:00Z", "quiz"]] }), f("kuba", { recent: [["2026-12-01T18:00:00Z", "fiszki"], ["2026-11-30T09:00:00Z", "kolos"]] })],
      "ola",
    );
    expect(items.map((i) => `${i.name}:${i.text}`)).toEqual(["Kuba:fiszki", "Ola:quiz", "Kuba:kolos"]);
    expect(items[1].me).toBe(true);
  });
});
