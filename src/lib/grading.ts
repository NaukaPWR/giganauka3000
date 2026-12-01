// Answer checking for the question types supported in M1.
import { shuffled } from "./random";

/** mcq: correct only if exactly the correct options are selected. */
export function gradeMcq(selected: ReadonlySet<number>, correct: readonly number[]): boolean {
  return selected.size === correct.length && correct.every((c) => selected.has(c));
}

/**
 * order: `steps` is the correct order. Compared by content, so identical steps are interchangeable.
 * Returns per-position correctness.
 */
export function gradeOrder(arranged: readonly string[], steps: readonly string[]): boolean[] {
  return arranged.map((s, i) => s === steps[i]);
}

/** Shuffles step indices so that the result differs from the correct order by content (when possible). */
export function shuffleSteps(steps: readonly string[], rand: () => number = Math.random): number[] {
  const idx = steps.map((_, i) => i);
  const allSame = steps.every((s) => s === steps[0]);
  if (steps.length < 2 || allSame) return idx;
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = shuffled(idx, rand);
    if (!gradeOrder(candidate.map((i) => steps[i]), steps).every(Boolean)) return candidate;
  }
  return idx.slice(1).concat(idx[0]);
}

const STOPWORDS = new Set([
  "oraz", "albo", "jest", "przez", "przy", "dla", "się", "nie", "jak", "ten", "tym", "też", "lub", "the",
]);

/** Lowercase, strip diacritics and LaTeX/markup, split into words. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\\[a-z]+/g, " ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Polish is inflected, so a keyword word matches any answer word sharing its stem. */
function stem(word: string): string {
  return word.length > 5 ? word.slice(0, Math.max(4, word.length - 3)) : word;
}

/**
 * open: does the student's answer seem to cover a key point?
 * True when at least 60% of the key point's meaningful words (stems) appear in the answer.
 */
export function keyPointFound(keyPoint: string, answer: string): boolean {
  const words = tokenize(keyPoint).filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
  if (words.length === 0) return false;
  const answerWords = tokenize(answer);
  const hits = words.filter((w) => {
    const s = stem(w);
    return answerWords.some((a) => a.startsWith(s));
  }).length;
  return hits / words.length >= 0.6;
}
