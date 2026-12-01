import { useEffect, useState } from "react";
import { Markdown } from "../components/Markdown";
import { pl } from "../i18n/pl";
import { packFileUrl } from "../lib/api";
import type { LoadedPack } from "../lib/types";
import { countFlashcards, countQuiz, type StudyMode } from "./PackView";

interface Props {
  loaded: LoadedPack;
  sectionId: string;
  onStudy: (mode: StudyMode, sectionId: string) => void;
}

type State = { status: "loading" } | { status: "ok"; text: string } | { status: "error" } | { status: "none" };

export function Notes({ loaded, sectionId, onStudy }: Props) {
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

  return (
    <main className="screen screen-narrow">
      <article className="card notes" style={section?.color ? { borderTop: `5px solid ${section.color}` } : undefined}>
        {state.status === "loading" && <p className="loading">{pl.common.loading}</p>}
        {state.status === "none" && <p className="muted">{pl.notes.empty}</p>}
        {state.status === "error" && <p className="muted">{pl.notes.loadFailed}</p>}
        {state.status === "ok" && <Markdown source={state.text} packDir={loaded.dir} />}
      </article>
      <div className="btn-row notes-actions">
        <button type="button" className="btn btn-primary" disabled={!countQuiz(items)} onClick={() => onStudy("quiz", sectionId)}>
          {pl.notes.practiceQuiz}
        </button>
        <button type="button" className="btn" disabled={!countFlashcards(items)} onClick={() => onStudy("flashcards", sectionId)}>
          {pl.notes.practiceFlashcards}
        </button>
      </div>
    </main>
  );
}
