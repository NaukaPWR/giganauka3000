import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AlertIcon, ArrowRightIcon, CheckIcon, CloseIcon, TildeIcon } from "../components/Icons";
import { Markdown } from "../components/Markdown";
import { FlashcardView } from "../components/questions/FlashcardView";
import { FillSchematicQuestion } from "../components/questions/FillSchematicQuestion";
import { FormulaQuestion } from "../components/questions/FormulaQuestion";
import { HotspotQuestion } from "../components/questions/HotspotQuestion";
import { McqQuestion } from "../components/questions/McqQuestion";
import { NumericQuestion } from "../components/questions/NumericQuestion";
import { OpenQuestion } from "../components/questions/OpenQuestion";
import { OrderQuestion } from "../components/questions/OrderQuestion";
import { SketchQuestion } from "../components/questions/SketchQuestion";
import { pl } from "../i18n/pl";
import { packFileUrl, recordAnswer, socialNote, socialSyncQuiet } from "../lib/api";
import { boxCounts, daysBetween, previewDue, reviewQueue } from "../lib/progress";
import { shuffled } from "../lib/random";
import { SUPPORTED_TYPES, type Item, type ItemState, type LoadedPack, type Outcome, type RecordResult } from "../lib/types";
import { isInteractive, useKeys } from "../lib/useKeys";
import type { StudyMode } from "./PackView";
import { Summary, type SessionResult } from "./Summary";

interface Props {
  loaded: LoadedPack;
  mode: StudyMode;
  sectionId?: string;
  /** Restrict the session to these items (e.g. "repeat wrong answers"). */
  itemIds?: string[];
  /** Leitner state of this pack's questions (kept current by App). */
  progress: Record<string, ItemState> | undefined;
  today: string;
  onRecorded: (packId: string, itemId: string, r: RecordResult) => void;
  onRestart: (itemIds?: string[]) => void;
  onBack: () => void;
}

function selectItems(items: Item[], mode: StudyMode, sectionId?: string, itemIds?: string[]): Item[] {
  const ids = itemIds ? new Set(itemIds) : null;
  return items.filter(
    (it) =>
      (!sectionId || it.section === sectionId) &&
      (ids ? ids.has(it.id) : true) &&
      (mode === "review" || (mode === "flashcards" ? it.type === "flashcard" : it.type !== "flashcard")),
  );
}

function buildQueue(items: Item[], mode: StudyMode, progress: Record<string, ItemState> | undefined, today: string, sectionId?: string, itemIds?: string[]): Item[] {
  // "Repeat wrong ones" in review mode replays exactly those questions, due or not.
  if (mode === "review" && !itemIds) {
    return reviewQueue(items.filter((it) => !sectionId || it.section === sectionId), progress, today);
  }
  return shuffled(selectItems(items, mode, sectionId, itemIds));
}

/** Types that show their picture themselves (as the answer area). */
const PICTURE_TYPES: ReadonlySet<string> = new Set(["hotspot", "fill_schematic"]);

/** Correct answers in a row at the end of the session so far (skips do not break it). */
function goodInARow(results: SessionResult[]): number {
  let n = 0;
  for (let i = results.length - 1; i >= 0; i--) {
    if (results[i].outcome === "skipped") continue;
    if (results[i].outcome !== "good") break;
    n++;
  }
  return n;
}

export function Study({ loaded, mode, sectionId, itemIds, progress, today, onRecorded, onRestart, onBack }: Props) {
  const { pack, dir } = loaded;
  const [queue] = useState(() => buildQueue(pack.items, mode, progress, today, sectionId, itemIds));
  const [records, setRecords] = useState<Record<number, RecordResult>>({});
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<SessionResult[]>([]);
  const [finished, setFinished] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const answeredRef = useRef<number | null>(null);
  // When the current question was answered; the Enter that submits an answer must not also
  // activate the auto-focused "Dalej" button that appears in its place.
  const answeredAtRef = useRef(0);

  const item = queue[index] as Item | undefined;
  const current = results.find((r) => r.itemId === item?.id && r.index === index);
  const answered = current && current.outcome !== "skipped" ? current.outcome : null;

  function answer(outcome: Outcome) {
    if (!item || answeredRef.current === index) return;
    answeredRef.current = index;
    answeredAtRef.current = performance.now();
    const at = index;
    const combo = goodInARow(results);
    setResults((prev) => [...prev, { index, itemId: item.id, outcome }]);
    recordAnswer(pack.meta.id, item.id, outcome, combo)
      .then((r) => {
        setRecords((prev) => ({ ...prev, [at]: r }));
        onRecorded(pack.meta.id, item.id, r);
      })
      .catch((e) => {
        console.error("record_answer failed", e);
        setSaveFailed(true);
      });
  }

  function next() {
    if (index + 1 >= queue.length) setFinished(true);
    else setIndex(index + 1);
  }

  /** "Dalej" after feedback; ignores the keypress that submitted the answer. */
  function advance() {
    if (performance.now() - answeredAtRef.current < 300) return;
    next();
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
      advance();
      return true;
    }
    if (item && !SUPPORTED_TYPES.has(item.type)) {
      skip();
      return true;
    }
  });

  // One feed line per finished session (kept locally; shared only if the person opts in).
  const notedRef = useRef(false);
  useEffect(() => {
    if (!finished || notedRef.current) return;
    const rated = results.filter((r) => r.outcome !== "skipped");
    if (!rated.length) return;
    notedRef.current = true;
    const scope = (sectionId && pack.sections.find((s) => s.id === sectionId)?.title) || pack.meta.title;
    const good = rated.filter((r) => r.outcome === "good").length;
    const almost = rated.filter((r) => r.outcome === "almost").length;
    const pct = Math.round(((good + almost / 2) / rated.length) * 100);
    const n = pl.friends.notes;
    void socialNote(mode === "flashcards" ? n.flashcards(rated.length, scope) : mode === "review" ? n.review(rated.length, scope) : n.quiz(rated.length, scope, pct)).then(
      () => socialSyncQuiet("session"),
    );
  }, [finished, results, mode, sectionId, pack]);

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
        records={Object.values(records)}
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

  const inARow = goodInARow(results);
  const rated = results.filter((r) => r.outcome !== "skipped");
  const known = rated.filter((r) => r.outcome === "good").length;
  const sessionXp = Object.values(records).reduce((n, r) => n + r.xp, 0);
  const record = records[index];
  const itemState = progress?.[item.id];
  const rateHints = {
    bad: pl.study.dueHint(previewDue(itemState, "bad", today)),
    almost: pl.study.dueHint(previewDue(itemState, "almost", today)),
    good: pl.study.dueHint(previewDue(itemState, "good", today)),
  };
  const boxes = boxCounts(queue, progress);
  const maxBox = Math.max(1, ...boxes.boxes);
  const wide = mode === "flashcards" || item.type === "flashcard";
  const title = mode === "review" ? pl.study.reviewTitle : mode === "flashcards" ? scope : null;

  return (
    <main className={wide ? "study study-wide" : "study"}>
      <header className="study-head">
        <button type="button" className="icon-btn" onClick={() => setFinished(true)} aria-label={pl.study.finish} title={pl.study.finish}>
          <CloseIcon />
        </button>
        {title && <span className="study-title">{title}</span>}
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
            <FlashcardView
              key={`${index}-${item.id}`}
              item={item}
              packDir={dir}
              sectionTitle={section?.title}
              rateHints={rateHints}
              onRate={rateFlashcard}
            />
          </section>
          <aside className="flash-aside">
            <div className="side-card">
              <div className="side-card-title">{known >= rated.length / 2 && rated.length > 0 ? pl.flashcards.sessionGreat : pl.flashcards.sessionStart}</div>
              <p className="muted">{rated.length ? pl.flashcards.sessionText(known, rated.length) : pl.flashcards.sessionFirst}</p>
              {sessionXp > 0 && <span className="tag tag-xp side-card-xp">{pl.flashcards.sessionXp(sessionXp)}</span>}
            </div>
            <div className="side-card boxes-card">
              <div className="side-card-label">{pl.flashcards.boxesTitle}</div>
              <div className="boxes">
                {boxes.boxes.map((n, i) => (
                  <div key={i} className={`box box-${i + 1}`} style={{ height: `${Math.max(6, (n / maxBox) * 100)}%` }} title={`${pl.stats.box(i + 1)}: ${n}`} />
                ))}
              </div>
              <div className="boxes-legend">
                <span>{pl.flashcards.boxesFresh}</span>
                <span>{pl.flashcards.boxesSolid}</span>
              </div>
              {boxes.fresh > 0 && <p className="hint">{pl.flashcards.boxesNew(boxes.fresh)}</p>}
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
          {item.image && !PICTURE_TYPES.has(item.type) && (
            <img className="question-image" src={packFileUrl(dir, item.image)} alt="" />
          )}

          {item.type === "mcq" && <McqQuestion item={item} packDir={dir} answered={answered} onAnswer={answer} />}
          {item.type === "order" && <OrderQuestion item={item} packDir={dir} answered={answered} onAnswer={answer} />}
          {item.type === "open" && <OpenQuestion item={item} packDir={dir} answered={answered} onAnswer={answer} />}
          {item.type === "formula" && <FormulaQuestion item={item} answered={answered} onAnswer={answer} />}
          {item.type === "numeric" && <NumericQuestion item={item} answered={answered} onAnswer={answer} />}
          {item.type === "hotspot" && <HotspotQuestion item={item} packDir={dir} answered={answered} onAnswer={answer} />}
          {item.type === "fill_schematic" && (
            <FillSchematicQuestion item={item} pack={pack} packDir={dir} answered={answered} onAnswer={answer} />
          )}
          {item.type === "sketch" && <SketchQuestion item={item} packDir={dir} answered={answered} onAnswer={answer} />}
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
                {record && (
                  <p className="feedback-meta">
                    {record.xp > 0 && <span className="tag tag-xp">{pl.study.xpGained(record.xp)}</span>}
                    <span>{pl.study.comesBack(daysBetween(today, record.item.due))}</span>
                  </p>
                )}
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
                  <button type="button" className="btn btn-primary" onClick={advance} autoFocus>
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
