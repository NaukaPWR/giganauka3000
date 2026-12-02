import { useEffect, useState, type CSSProperties } from "react";
import { DeletePackDialog } from "./DeletePackDialog";
import { pl } from "../i18n/pl";
import { listExams } from "../lib/api";
import { relativeDay } from "../lib/exam";
import { dueSummary, mastery } from "../lib/progress";
import type { ExamRecord, Item, LoadedPack, Progress, Section } from "../lib/types";

export type StudyMode = "quiz" | "flashcards" | "review";

interface Props {
  loaded: LoadedPack;
  progress: Progress;
  today: string;
  onNotes: (sectionId: string) => void;
  onStudy: (mode: StudyMode, sectionId?: string) => void;
  onExam: () => void;
  onDeleted: (forgotProgress: boolean) => void;
}

interface Group {
  title: string | null;
  color?: string;
  sections: Section[];
}

/** Groups sections by `group`, keeping the order in which groups first appear. */
function groupSections(sections: Section[]): Group[] {
  const groups: Group[] = [];
  const byTitle = new Map<string | null, Group>();
  for (const s of sections) {
    const key = s.group ?? null;
    let g = byTitle.get(key);
    if (!g) {
      g = { title: key, color: s.color, sections: [] };
      byTitle.set(key, g);
      groups.push(g);
    }
    g.sections.push(s);
  }
  return groups;
}

export const countFlashcards = (items: Item[]) => items.filter((i) => i.type === "flashcard").length;
export const countQuiz = (items: Item[]) => items.filter((i) => i.type !== "flashcard").length;

function sectionTag(pct: number, started: boolean): { label: string; cls: string } {
  if (pct >= 100) return { label: pl.pack.tagMastered, cls: "tag-good" };
  if (!started) return { label: pl.pack.tagNew, cls: "tag-neutral" };
  if (pct < 25) return { label: pl.pack.tagBehind, cls: "tag-accent" };
  return { label: `${pct}%`, cls: "tag-neutral" };
}

export function PackView({ loaded, progress, today, onNotes, onStudy, onExam, onDeleted }: Props) {
  const { pack } = loaded;
  const [deleting, setDeleting] = useState(false);
  const packProgress = progress[pack.meta.id];
  const groups = groupSections(pack.sections);
  const anyGroup = groups.some((g) => g.title !== null);
  const total = mastery(pack.items, packProgress);
  const totalPct = Math.round(total.ratio * 100);
  const quizCount = countQuiz(pack.items);
  const flashCount = countFlashcards(pack.items);
  const review = dueSummary(pack.items, packProgress, today);
  const [lastExam, setLastExam] = useState<ExamRecord | null>(null);
  useEffect(() => {
    listExams(pack.meta.id, 1)
      .then((e) => setLastExam(e[0] ?? null))
      .catch((e) => console.error("list_exams failed", e));
  }, [pack.meta.id]);

  return (
    <main className="screen screen-wide">
      <section className="hero">
        <div className="hero-main">
          <h1 className="display-xl">{pack.meta.title}</h1>
          <p className="muted">
            {[pack.meta.course, pl.pack.summary(pack.sections.length, flashCount, quizCount)].filter(Boolean).join(" · ")}
          </p>
          {pack.meta.description && <div className="note-box">{pack.meta.description}</div>}
        </div>
        <div className="hero-actions">
          <button type="button" className="btn btn-primary btn-block btn-lg" disabled={!review.session} onClick={() => onStudy("review")}>
            <span>{review.session ? pl.pack.review : pl.pack.reviewDone}</span>
            {review.session > 0 && <span className="count-badge">{review.session}</span>}
          </button>
          <div className="btn-pair">
            <button type="button" className="btn btn-outline" disabled={!quizCount} onClick={() => onStudy("quiz")}>
              {pl.pack.quizAll}
            </button>
            <button type="button" className="btn btn-outline" disabled={!flashCount} onClick={() => onStudy("flashcards")}>
              {pl.pack.flashcardsAll}
            </button>
          </div>
          <button type="button" className="btn btn-outline btn-block-center" disabled={!quizCount} onClick={onExam}>
            {pl.pack.exam}
          </button>
          {lastExam && (
            <p className="hint hint-center">{pl.pack.lastExam(lastExam.grade, lastExam.percent, relativeDay(lastExam.finishedAt))}</p>
          )}
          <div className="goal-row goal-row-spaced">
            <span>{pl.pack.mastered}</span>
            <span>{totalPct}%</span>
          </div>
          <div className="track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={totalPct} aria-label={pl.common.mastered(totalPct)}>
            <div className="track-fill" style={{ width: `${totalPct}%` }} />
          </div>
        </div>
      </section>

      {groups.map((g) => (
        <section className="block" key={g.title ?? "__none"}>
          {(g.title || anyGroup) && (
            <h2 className="display-md group-title">
              <span className="group-dot" style={{ background: g.color ?? "var(--border-strong)" }} />
              {g.title ?? pl.pack.ungrouped}
            </h2>
          )}
          <ul className="unit-grid">
            {g.sections.map((s) => {
              const items = pack.items.filter((i) => i.section === s.id);
              const fc = countFlashcards(items);
              const qz = countQuiz(items);
              const m = mastery(items, packProgress);
              const pct = Math.round(m.ratio * 100);
              const started = items.some((i) => packProgress?.[i.id]);
              const tag = sectionTag(pct, started);
              const color = s.color ?? g.color ?? "var(--accent)";
              return (
                <li key={s.id} className="unit-card" style={{ "--unit-color": color } as CSSProperties}>
                  <div className="unit-head">
                    <div>
                      <h3 className="unit-title">{s.title}</h3>
                      <span className="unit-meta">
                        {[fc ? pl.common.flashcards(fc) : null, qz ? pl.common.questions(qz) : null].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                    <span className={`tag ${tag.cls}`}>{tag.label}</span>
                  </div>
                  <div className="track track-thin" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={pl.common.mastered(pct)}>
                    <div className="track-fill" style={{ width: `${pct}%`, background: color }} />
                  </div>
                  <div className="unit-actions">
                    <button type="button" className="chip-btn" disabled={!s.notes} onClick={() => onNotes(s.id)}>
                      {pl.pack.notes}
                    </button>
                    <button type="button" className="chip-btn" disabled={!fc} onClick={() => onStudy("flashcards", s.id)}>
                      {pl.pack.flashcards}
                    </button>
                    <button type="button" className="chip-btn chip-btn-accent" disabled={!qz} onClick={() => onStudy("quiz", s.id)}>
                      {pl.pack.quiz}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <footer className="pack-footer">
        <button type="button" className="btn btn-ghost btn-sm btn-quiet-danger" onClick={() => setDeleting(true)}>
          {pl.pack.delete.open}
        </button>
      </footer>
      {deleting && (
        <DeletePackDialog packId={pack.meta.id} title={pack.meta.title} onCancel={() => setDeleting(false)} onDeleted={onDeleted} />
      )}
    </main>
  );
}
