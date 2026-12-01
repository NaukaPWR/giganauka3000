import { useRef, useState, type CSSProperties } from "react";
import { AlertIcon, ArrowRightIcon, CheckIcon, CloseIcon, TildeIcon } from "../components/Icons";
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
        <div className="empty-card">
          <p>{pl.study.empty}</p>
          <button type="button" className="btn btn-primary" onClick={onBack} autoFocus>
            {pl.study.backToPack}
          </button>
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
  const sectionColor = section?.color ?? "var(--accent)";
  const pct = Math.round((index / queue.length) * 100);
  const scope = sectionId ? section?.title : pack.meta.title;

  // Correct answers in a row in this session (shown as a small encouragement).
  let inARow = 0;
  for (let i = results.length - 1; i >= 0 && results[i].outcome === "good"; i--) inARow++;

  const rated = results.filter((r) => r.outcome !== "skipped");
  const known = rated.filter((r) => r.outcome === "good").length;

  return (
    <main className={mode === "flashcards" ? "study study-wide" : "study"}>
      <header className="study-head">
        <button type="button" className="icon-btn" onClick={() => setFinished(true)} aria-label={pl.study.finish} title={pl.study.finish}>
          <CloseIcon />
        </button>
        {mode === "flashcards" && scope && <span className="study-title">{scope}</span>}
        <div className="track track-lg track-xp" aria-hidden="true">
          <div className="track-fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="study-counter">{pl.study.progress(index + 1, queue.length)}</span>
      </header>
      {saveFailed && (
        <div className="error-box" role="alert">
          {pl.study.saveFailed}
        </div>
      )}

      {item.type === "flashcard" ? (
        <div className="flash-layout">
          <section className="flash-main">
            <FlashcardView key={`${index}-${item.id}`} item={item} packDir={dir} sectionTitle={section?.title} onRate={rateFlashcard} />
          </section>
          <aside className="flash-aside">
            <div className="side-card">
              <div className="side-card-title">{known >= rated.length / 2 && rated.length > 0 ? pl.flashcards.sessionGreat : pl.flashcards.sessionStart}</div>
              <p className="muted">{rated.length ? pl.flashcards.sessionText(known, rated.length) : pl.flashcards.sessionFirst}</p>
            </div>
            <div className="side-card boxes-card" title={pl.flashcards.boxesSoon}>
              <div className="side-card-label">{pl.flashcards.boxesTitle}</div>
              <div className="boxes" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((b) => (
                  <div key={b} className={`box box-${b}`} />
                ))}
              </div>
              <div className="boxes-legend">
                <span>{pl.flashcards.boxesFresh}</span>
                <span>{pl.flashcards.boxesSolid}</span>
              </div>
              <p className="hint">{pl.flashcards.boxesSoon}</p>
            </div>
          </aside>
        </div>
      ) : (
        <article className="question" key={`${index}-${item.id}`}>
          <div className="question-tags">
            {section && (
              <span className="tag tag-section" style={{ "--unit-color": sectionColor } as CSSProperties}>
                {section.title}
              </span>
            )}
            {inARow >= 2 && <span className="tag tag-xp">{pl.study.inARow(inARow)}</span>}
          </div>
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
              <span className="tag tag-xp">{pl.quiz.comingSoonTitle}</span>
              <p>{pl.quiz.comingSoon(pl.quiz.typeNames[item.type] ?? item.type)}</p>
              <button type="button" className="btn btn-primary" onClick={skip} autoFocus>
                {pl.quiz.skip}
              </button>
            </div>
          )}

          {answered && (
            <div className={`feedback feedback-${answered}`}>
              <span className="feedback-icon" aria-hidden="true">
                {answered === "good" ? <CheckIcon /> : answered === "almost" ? <TildeIcon /> : <AlertIcon />}
              </span>
              <div className="feedback-body">
                <p className="feedback-title">
                  {answered === "good" ? pl.quiz.correct : answered === "almost" ? pl.quiz.almost : pl.quiz.wrong}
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
                <div className="feedback-actions">
                  <button type="button" className="btn btn-primary" onClick={next} autoFocus>
                    {pl.study.next} <ArrowRightIcon />
                  </button>
                </div>
              </div>
            </div>
          )}
        </article>
      )}
    </main>
  );
}
