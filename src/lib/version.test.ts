import { describe, expect, it } from "vitest";
import { catalogState, compareVersions, formatBytes } from "./version";

describe("versions", () => {
  it("compares numerically, not as text", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.9.0", "1.0.0")).toBeLessThan(0);
  });

  it("offers download, update or nothing", () => {
    expect(catalogState("1.0.0", undefined)).toBe("new");
    expect(catalogState("1.1.0", "1.0.0")).toBe("update");
    expect(catalogState("1.0.0", "1.0.0")).toBe("installed");
    // A newer local copy (e.g. from the editor) is not "downgraded".
    expect(catalogState("1.0.0", "1.2.0")).toBe("installed");
  });

  it("formats sizes", () => {
    expect(formatBytes(6028)).toBe("6 KB");
    expect(formatBytes(15_400_000)).toBe("14,7 MB");
  });
});
