import { useEffect, useState } from "react";
import { Markdown } from "../components/Markdown";
import { pl } from "../i18n/pl";
import { packFileUrl } from "../lib/api";
import type { LoadedPack } from "../lib/types";
import { countFlashcards, countQuiz, type StudyMode } from "./PackView";

interface Props {
  loaded: LoadedPack;
  sectionId: string;
  onOpenSection: (sectionId: string) => void;
  onStudy: (mode: StudyMode, sectionId: string) => void;
}

type State = { status: "loading" } | { status: "ok"; text: string } | { status: "error" } | { status: "none" };

export function Notes({ loaded, sectionId, onOpenSection, onStudy }: Props) {
  const section = loaded.pack.sections.find((s) => s.id === sectionId);
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    if (!section?.notes) {
      setState({ status: "none" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    fetch(packFileUrl(loaded.dir, section.notes))
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((text) => !cancelled && setState({ status: "ok", text }))
      .catch((e) => {
        console.error("notes fetch failed", e);
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [loaded.dir, section?.notes]);

  const items = loaded.pack.items.filter((i) => i.section === sectionId);
  const quizCount = countQuiz(items);
  const minutes = state.status === "ok" ? Math.max(1, Math.round(state.text.split(/\s+/).length / 200)) : null;

  // Side navigation: sections with notes, grouped like on the pack screen.
  const withNotes = loaded.pack.sections.filter((s) => s.notes);
  const navGroups: { title: string | null; sections: typeof withNotes }[] = [];
  for (const s of withNotes) {
    const title = s.group ?? null;
    const last = navGroups[navGroups.length - 1];
    if (last && last.title === title) last.sections.push(s);
    else navGroups.push({ title, sections: [s] });
  }

  return (
    <main className="screen screen-wide notes-layout">
      <nav className="notes-nav" aria-label={pl.notes.sectionsNav}>
        {navGroups.map((g, gi) => (
          <div key={`${g.title ?? ""}-${gi}`} className="notes-nav-group">
            {g.title && <div className="notes-nav-title">{g.title}</div>}
            {g.sections.map((s) => (
              <button
                key={s.id}
                type="button"
                className="notes-nav-link"
                aria-current={s.id === sectionId ? "page" : undefined}
                onClick={() => s.id !== sectionId && onOpenSection(s.id)}
              >
                {s.title}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <article className="notes-card">
        <div className="notes-meta">
          {section && (
            <span className="tag tag-neutral">
              {section.color && <span className="group-dot" style={{ background: section.color }} />}
              {section.title}
            </span>
          )}
          {minutes !== null && <span className="muted">{pl.notes.readingTime(minutes)}</span>}
        </div>
        {state.status === "loading" && <p className="loading">{pl.common.loading}</p>}
        {state.status === "none" && <p className="muted">{pl.notes.empty}</p>}
        {state.status === "error" && <p className="muted">{pl.notes.loadFailed}</p>}
        {state.status === "ok" && <Markdown source={state.text} packDir={loaded.dir} className="md-notes" />}
        <div className="notes-footer">
          <span className="muted notes-footer-text">{pl.notes.doneReading}</span>
          <button type="button" className="btn btn-outline" disabled={!countFlashcards(items)} onClick={() => onStudy("flashcards", sectionId)}>
            {pl.notes.practiceFlashcards}
          </button>
          <button type="button" className="btn btn-primary" disabled={!quizCount} onClick={() => onStudy("quiz", sectionId)}>
            {pl.notes.practiceQuiz(quizCount)}
          </button>
        </div>
      </article>
    </main>
  );
}
