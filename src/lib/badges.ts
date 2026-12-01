// Badge catalog for display. Earning rules live in Rust (src-tauri/src/study/mod.rs).
import { pl } from "../i18n/pl";
import type { Badge } from "./types";

/** Display order; exam badges unlock with the exam simulation (M4). */
export const BADGE_KEYS = ["streak7", "flashcards100", "section", "xp1000", "examPassed", "examTop"] as const;
export type BadgeKey = (typeof BADGE_KEYS)[number];
const NOT_YET_AVAILABLE: ReadonlySet<BadgeKey> = new Set(["examPassed", "examTop"]);

export interface BadgeView {
  key: BadgeKey;
  title: string;
  text: string;
  earnedAt: number | null;
  /** How many times earned (sections). */
  count: number;
  comingSoon: boolean;
}

export const badgeKey = (id: string): BadgeKey => (id.startsWith("section:") ? "section" : (id as BadgeKey));

export function badgeTitle(id: string): string {
  return pl.badges.items[badgeKey(id)]?.title ?? id;
}

/** One entry per badge kind, earned ones first (most recent first). */
export function badgeViews(badges: readonly Badge[]): BadgeView[] {
  const views = BADGE_KEYS.map((key): BadgeView => {
    const earned = badges.filter((b) => badgeKey(b.id) === key);
    const info = pl.badges.items[key];
    return {
      key,
      title: info.title,
      text: info.text,
      earnedAt: earned.length ? Math.max(...earned.map((b) => b.earnedAt)) : null,
      count: earned.length,
      comingSoon: NOT_YET_AVAILABLE.has(key),
    };
  });
  return views.sort((a, b) => (b.earnedAt ?? 0) - (a.earnedAt ?? 0));
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("pl-PL", { day: "numeric", month: "long" });
}
