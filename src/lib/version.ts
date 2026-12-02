// Semantic versions of packs (MAJOR.MINOR.PATCH), as in pack.json.

/** Negative when a < b, 0 when equal, positive when a > b. Unparsable parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export type CatalogState = "new" | "update" | "installed";

/** What the catalog offers for a pack compared to the installed copy. */
export function catalogState(catalogVersion: string, installedVersion: string | undefined): CatalogState {
  if (installedVersion === undefined) return "new";
  return compareVersions(catalogVersion, installedVersion) > 0 ? "update" : "installed";
}

/** 6028 → "6 KB", 15_400_000 → "14,7 MB". */
export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toLocaleString("pl-PL", { maximumFractionDigits: 1 })} MB`;
}
