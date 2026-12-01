// Small helpers for the exam screens (drawing and grading live in Rust: src-tauri/src/study/exam.rs).
import { pl } from "../i18n/pl";

/** 754 → "12:34"; hours roll into minutes ("75:00"). */
export function formatDuration(totalSecs: number): string {
  const s = Math.max(0, Math.floor(totalSecs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "dziś", "wczoraj", "3 dni temu" or a date (texts from pl.ts). */
export function relativeDay(ms: number, now: number = Date.now()): string {
  const day = (t: number) => {
    const d = new Date(t);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  };
  const diff = day(now) - day(ms);
  if (diff <= 0) return pl.common.today;
  if (diff === 1) return pl.common.yesterday;
  if (diff < 7) return pl.common.daysAgo(diff);
  return new Date(ms).toLocaleDateString("pl-PL", { day: "numeric", month: "long" });
}
