import { useRef, useState } from "react";
import { Markdown } from "../components/Markdown";
import { FlashcardView } from "../components/questions/FlashcardView";
import { FormulaQuestion } from "../components/questions/FormulaQuestion";
import { McqQuestion } from "../components/questions/McqQuestion";
import { NumericQuestion } from "../components/questions/NumericQuestion";
import { OpenQuestion } from "../components/questions/OpenQuestion";
import { OrderQuestion } from "../components/questions/OrderQuestion";
import { pl } from "../i18n/pl";
import { packFileUrl, recordResult } from "../lib/api";
import { shuffled } from "../lib/random";
import { SUPPORTED_TYPES, type Item, type ItemProgress, type LoadedPack, type Outcome } from "../lib/types";
import { isInteractive, useKeys } from "../lib/useKeys";
import type { StudyMode } from "./PackView";
import { Summary, type SessionResult } from "./Summary";

interface Props {
  loaded: LoadedPack;
  mode: StudyMode;
  sectionId?: string;
  /** Restrict the session to these items (e.g. "repeat wrong answers"). */
  itemIds?: string[];
  onRecorded: (packId: string, itemId: string, p: ItemProgress) => void;
  onRestart: (itemIds?: string[]) => void;
  onBack: () => void;
}

function selectItems(items: Item[], mode: StudyMode, sectionId?: string, itemIds?: string[]): Item[] {
  const ids = itemIds ? new Set(itemIds) : null;
  return items.filter(
    (it) =>
      (!sectionId || it.section === sectionId) &&
      (ids ? ids.has(it.id) : true) &&
      (mode === "flashcards" ? it.type === "flashcard" : it.type !== "flashcard"),
  );
}

export function Study({ loaded, mode, sectionId, itemIds, onRecorded, onRestart, onBack }: Props) {
  const { pack, dir } = loaded;
  const [queue] = useState(() => shuffled(selectItems(pack.items, mode, sectionId, itemIds)));
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<SessionResult[]>([]);
  const [finished, setFinished] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const answeredRef = useRef<number | null>(null);

  const item = queue[index] as Item | undefined;
  const current = results.find((r) => r.itemId === item?.id && r.index === index);
  const answered = current && current.outcome !== "skipped" ? current.outcome : null;

  function answer(outcome: Outcome) {
    if (!item || answeredRef.current === index) return;
    answeredRef.current = index;
    setResults((prev) => [...prev, { index, itemId: item.id, outcome }]);
    recordResult(pack.meta.id, item.id, outcome)
      .then((p) => onRecorded(pack.meta.id, item.id, p))
      .catch((e) => {
        console.error("record_result failed", e);
        setSaveFailed(true);
      });
  }

  function next() {
    if (index + 1 >= queue.length) setFinished(true);
    else setIndex(index + 1);
  }

  function skip() {
    if (!item) return;
    setResults((prev) => [...prev, { index, itemId: item.id, outcome: "skipped" }]);
    next();
  }

  function rateFlashcard(o: Outcome) {
    answer(o);
    next();
  }

  useKeys((e) => {
    if (finished || isInteractive(e.target) || e.key !== "Enter") return;
    if (answered) {
      next();
      return true;
    }
    if (item && !SUPPORTED_TYPES.has(item.type)) {
      skip();
      return true;
    }
  });

  if (queue.length === 0) {
    return (
      <main className="screen screen-narrow">
        <div className="empty-state">
          <p>{pl.study.empty}</p>
        </div>
      </main>
    );
  }

  if (finished || !item) {
    return (
      <Summary
        results={results}
        onRetryWrong={(ids) => onRestart(ids)}
        onAgain={() => onRestart(itemIds)}
        onBack={onBack}
      />
    );
  }

  const section = pack.sections.find((s) => s.id === item.section);
  const pct = Math.round((index / queue.length) * 100);

  return (
    <main className="screen screen-narrow">
      <div className="study-head">
        <span className="study-counter">{pl.study.progress(index + 1, queue.length)}</span>
        <div className="progress-track" aria-hidden="true">
          <div className="progress-fill" style={{ width: `${pct}%`, background: section?.color }} />
        </div>
        <button type="button" className="btn btn-small" onClick={() => setFinished(true)}>
          {pl.study.finish}
        </button>
      </div>
      {saveFailed && (
        <div className="error-box" role="alert">
          {pl.study.saveFailed}
        </div>
      )}

      {item.type === "flashcard" ? (
        <FlashcardView key={`${index}-${item.id}`} item={item} packDir={dir} onRate={rateFlashcard} />
      ) : (
        <article className="card question" key={`${index}-${item.id}`}>
          {section && <p className="hint">{section.title}</p>}
          {item.q && (
            <div className="question-text">
              <Markdown source={item.q} packDir={dir} />
            </div>
          )}
          {item.image && SUPPORTED_TYPES.has(item.type) && (
            <img className="question-image" src={packFileUrl(dir, item.image)} alt="" />
          )}

          {item.type === "mcq" && <McqQuestion item={item} packDir={dir} answered={answered} onAnswer={answer} />}
          {item.type === "order" && <OrderQuestion item={item} packDir={dir} answered={answered} onAnswer={answer} />}
          {item.type === "open" && <OpenQuestion item={item} packDir={dir} answered={answered} onAnswer={answer} />}
          {item.type === "formula" && <FormulaQuestion item={item} answered={answered} onAnswer={answer} />}
          {item.type === "numeric" && <NumericQuestion item={item} answered={answered} onAnswer={answer} />}
          {!SUPPORTED_TYPES.has(item.type) && (
            <div className="coming-soon">
              <span className="coming-soon-badge">{pl.quiz.comingSoonTitle}</span>
              <p>{pl.quiz.comingSoon(pl.quiz.typeNames[item.type] ?? item.type, pl.quiz.typeStages[item.type] ?? "")}</p>
              <div className="study-actions" style={{ justifyContent: "center" }}>
                <button type="button" className="btn btn-primary" onClick={skip} autoFocus>
                  {pl.quiz.skip}
                </button>
              </div>
            </div>
          )}

          {answered && (
            <div className={`feedback feedback-${answered}`}>
              <p className="feedback-title">
                {answered === "good" ? pl.quiz.correct : answered === "almost" ? pl.study.rateAlmost : pl.quiz.wrong}
              </p>
              {item.type === "numeric" && item.solution && (
                <>
                  <p className="feedback-label">{pl.quiz.solution}</p>
                  <Markdown source={item.solution} packDir={dir} />
                </>
              )}
              {item.explain && (
                <>
                  <p className="feedback-label">{pl.quiz.explanation}</p>
                  <Markdown source={item.explain} packDir={dir} />
                </>
              )}
            </div>
          )}
          {answered && (
            <div className="study-actions">
              <button type="button" className="btn btn-primary" onClick={next} autoFocus>
                {pl.study.next} <kbd>{pl.study.nextHint}</kbd>
              </button>
            </div>
          )}
        </article>
      )}
    </main>
  );
}
