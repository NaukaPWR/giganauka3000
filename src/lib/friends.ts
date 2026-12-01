// What the Friends screen shows, computed from the shared summaries (SPEC §5a).
import type { FriendSummary } from "./types";

/** Monday of the week containing `d`, as YYYY-MM-DD (local time). */
export function weekStart(d: Date = new Date()): string {
  const day = (d.getDay() + 6) % 7; // Monday = 0
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-${String(m.getDate()).padStart(2, "0")}`;
}

export interface RankRow {
  login: string;
  name: string;
  xp: number;
  level: number;
  me: boolean;
}

/** Weekly ranking: XP since Monday; a summary from an earlier week counts as 0 this week. */
export function weeklyRanking(friends: readonly FriendSummary[], me: string | null, monday: string): RankRow[] {
  return friends
    .map((f) => ({ login: f.login, name: f.name, xp: f.weekStart === monday ? f.xpWeek : 0, level: f.level, me: f.login === me }))
    .sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name, "pl"));
}

/** Streaks, longest first; people without a current streak are not singled out (they just sort last). */
export function streaks(friends: readonly FriendSummary[], me: string | null) {
  return friends
    .map((f) => ({ login: f.login, name: f.name, streak: f.streak, best: f.bestStreak, me: f.login === me }))
    .sort((a, b) => b.streak - a.streak || b.best - a.best || a.name.localeCompare(b.name, "pl"));
}

export interface SharedPack {
  packId: string;
  /** Everyone with this pack, me first, then by mastery. */
  people: { login: string; name: string; mastered: number; me: boolean }[];
}

/**
 * Packs I have installed that at least one friend studies too.
 * `mine` = my own mastery (from local progress, so it works even with sharing off).
 */
export function sharedPacks(friends: readonly FriendSummary[], me: string | null, mine: Record<string, number>, myName: string): SharedPack[] {
  const out: SharedPack[] = [];
  for (const [packId, myMastery] of Object.entries(mine)) {
    const others = friends
      .filter((f) => f.login !== me && packId in f.packs)
      .map((f) => ({ login: f.login, name: f.name, mastered: f.packs[packId], me: false }))
      .sort((a, b) => b.mastered - a.mastered);
    if (others.length) out.push({ packId, people: [{ login: me ?? "", name: myName, mastered: myMastery, me: true }, ...others] });
  }
  return out;
}

export interface FeedEntry {
  at: string;
  name: string;
  text: string;
  me: boolean;
}

/** Everyone's recent notes, newest first. */
export function feed(friends: readonly FriendSummary[], me: string | null, limit = 15): FeedEntry[] {
  return friends
    .flatMap((f) => f.recent.map(([at, text]) => ({ at, name: f.name, text, me: f.login === me })))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, limit);
}
