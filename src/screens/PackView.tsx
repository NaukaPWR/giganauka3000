import type { CSSProperties } from "react";
import { ProgressBar } from "../components/ProgressBar";
import { pl } from "../i18n/pl";
import { mastery } from "../lib/progress";
import type { Item, LoadedPack, Progress, Section } from "../lib/types";

export type StudyMode = "quiz" | "flashcards";

interface Props {
  loaded: LoadedPack;
  progress: Progress;
  onNotes: (sectionId: string) => void;
  onStudy: (mode: StudyMode, sectionId?: string) => void;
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

export function PackView({ loaded, progress, onNotes, onStudy }: Props) {
  const { pack } = loaded;
  const packProgress = progress[pack.meta.id];
  const groups = groupSections(pack.sections);
  const anyGroup = groups.some((g) => g.title !== null);

  return (
    <main className="screen">
      <div className="screen-head">
        <div>
          <h1 className="screen-title">{pack.meta.title}</h1>
          <p className="screen-subtitle">
            {[pack.meta.course, pl.common.questions(pack.items.length), pl.common.version(pack.meta.version)]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {pack.meta.description && <p className="screen-subtitle">{pack.meta.description}</p>}
        </div>
      </div>

      <div className="card whole-pack">
        <span className="whole-pack-title">{pl.pack.wholePack}</span>
        <ProgressBar mastery={mastery(pack.items, packProgress)} />
        <div className="btn-row">
          <button type="button" className="btn" disabled={!countFlashcards(pack.items)} onClick={() => onStudy("flashcards")}>
            {pl.pack.flashcards}
          </button>
          <button type="button" className="btn btn-primary" disabled={!countQuiz(pack.items)} onClick={() => onStudy("quiz")}>
            {pl.pack.quiz}
          </button>
        </div>
      </div>

      {groups.map((g) => (
        <section className="group" key={g.title ?? "__none"}>
          {(g.title || anyGroup) && (
            <h2 className="group-title">
              {g.color && <span className="group-dot" style={{ background: g.color }} />}
              {g.title ?? pl.pack.ungrouped}
            </h2>
          )}
          <ul className="section-list">
            {g.sections.map((s) => {
              const items = pack.items.filter((i) => i.section === s.id);
              const fc = countFlashcards(items);
              const qz = countQuiz(items);
              return (
                <li
                  key={s.id}
                  className="card section-card"
                  style={s.color ? ({ "--section-color": s.color } as CSSProperties) : undefined}
                >
                  <div>
                    <h3 className="section-card-title">{s.title}</h3>
                    <span className="section-card-meta">
                      {[qz ? pl.common.questions(qz) : null, fc ? pl.common.flashcards(fc) : null].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                  <div className="btn-row">
                    <button type="button" className="btn btn-small" disabled={!s.notes} onClick={() => onNotes(s.id)}>
                      {pl.pack.notes}
                    </button>
                    <button type="button" className="btn btn-small" disabled={!fc} onClick={() => onStudy("flashcards", s.id)}>
                      {pl.pack.flashcards}
                    </button>
                    <button type="button" className="btn btn-small" disabled={!qz} onClick={() => onStudy("quiz", s.id)}>
                      {pl.pack.quiz}
                    </button>
                  </div>
                  <ProgressBar mastery={mastery(items, packProgress)} color={s.color} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </main>
  );
}
