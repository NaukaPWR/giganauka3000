import { describe, expect, it } from "vitest";
import { formatDuration, relativeDay } from "./exam";

describe("exam helpers", () => {
  it("formats durations as m:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(754)).toBe("12:34");
    expect(formatDuration(4500)).toBe("75:00");
    expect(formatDuration(-5)).toBe("0:00");
  });

  it("describes days relative to now", () => {
    const now = new Date(2026, 11, 3, 10).getTime();
    expect(relativeDay(new Date(2026, 11, 3, 8).getTime(), now)).toBe("dziś");
    expect(relativeDay(new Date(2026, 11, 2, 23).getTime(), now)).toBe("wczoraj");
    expect(relativeDay(new Date(2026, 10, 30, 12).getTime(), now)).toBe("3 dni temu");
  });
});
