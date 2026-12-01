import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ExamReview } from "../components/ExamReview";
import { CloseIcon } from "../components/Icons";
import { Markdown } from "../components/Markdown";
import { FillSchematicQuestion } from "../components/questions/FillSchematicQuestion";
import { FormulaQuestion } from "../components/questions/FormulaQuestion";
import { HotspotQuestion } from "../components/questions/HotspotQuestion";
import { McqQuestion } from "../components/questions/McqQuestion";
import { NumericQuestion } from "../components/questions/NumericQuestion";
import { OpenQuestion } from "../components/questions/OpenQuestion";
import { OrderQuestion } from "../components/questions/OrderQuestion";
import { SketchQuestion } from "../components/questions/SketchQuestion";
import { pl } from "../i18n/pl";
import { finishExam, packFileUrl, socialNote, socialSyncQuiet, startExam } from "../lib/api";
import { badgeTitle } from "../lib/badges";
import { formatDuration } from "../lib/exam";
import type { ExamPlan, ExamResponse, ExamResult, Item, LoadedPack, OpenItem, Outcome, SketchItem } from "../lib/types";

interface Props {
  loaded: LoadedPack;
  onFinished: (packId: string, result: ExamResult) => void;
  onRetryWrong: (itemIds: string[]) => void;
  onAgain: () => void;
  onBack: () => void;
}

export interface ExamAnswer {
  outcome: Outcome | null;
  response: ExamResponse | null;
}

type Phase = "loading" | "intro" | "running" | "grading" | "saving" | "result";
type Confirm = "finish" | "abort" | null;

/** Warn (red timer) in the last minute. */
const WARN_SECS = 60;

export function Exam({ loaded, onFinished, onRetryWrong, onAgain, onBack }: Props) {
  const { pack, dir } = loaded;
  const byId = useMemo(() => new Map(pack.items.map((i) => [i.id, i])), [pack]);
  const [plan, setPlan] = useState<ExamPlan | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [failed, setFailed] = useState(false);
  // Linear order; skipped questions are appended to the end again.
  const [queue, setQueue] = useState<string[]>([]);
  const [pos, setPos] = useState(0);
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>({});
  const [written, setWritten] = useState<Record<string, string>>({});
  const [gradeIdx, setGradeIdx] = useState(0);
  // Open answers and sketches made during the exam, self-graded before saving.
  const [toGrade, setToGrade] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [timeUp, setTimeUp] = useState(false);
  const [result, setResult] = useState<ExamResult | null>(null);
  const [saveError, setSaveError] = useState(false);
  const finishedAtRef = useRef(0);

  useEffect(() => {
    startExam(pack.meta.id)
      .then((p) => {
        setPlan(p);
        setQueue(p.itemIds);
        setPhase("intro");
      })
      .catch((e) => {
        console.error("start_exam failed", e);
        setFailed(true);
      });
  }, [pack.meta.id]);

  const limitSecs = (plan?.timeMinutes ?? 0) * 60;
  const elapsed = phase === "running" ? Math.floor((now - startedAt) / 1000) : 0;
  const remaining = Math.max(0, limitSecs - elapsed);

  const save = useCallback(
    (final: Record<string, ExamAnswer>) => {
      if (!plan) return;
      setPhase("saving");
      setSaveError(false);
      const duration = Math.min(limitSecs, Math.round((finishedAtRef.current - startedAt) / 1000));
      finishExam(
        pack.meta.id,
        plan.itemIds.map((itemId) => ({ itemId, outcome: final[itemId]?.outcome ?? null })),
        duration,
      )
        .then((r) => {
          setResult(r);
          setPhase("result");
          onFinished(pack.meta.id, r);
          void socialNote(pl.friends.notes.exam(pack.meta.title, r.exam.grade, r.exam.percent)).then(() => socialSyncQuiet("session"));
        })
        .catch((e) => {
          console.error("finish_exam failed", e);
          setSaveError(true);
        });
    },
    [plan, limitSecs, startedAt, pack.meta.id, onFinished],
  );

  /** Ends the writing part; takes the latest answers explicitly (state updates may be pending). */
  const endWriting = useCallback(
    (finalAnswers: Record<string, ExamAnswer>, finalWritten: Record<string, string>) => {
      finishedAtRef.current = Date.now();
      setConfirm(null);
      const open = (plan?.itemIds ?? []).filter((id) => finalWritten[id] !== undefined);
      if (open.length > 0) {
        setToGrade(open);
        setGradeIdx(0);
        setPhase("grading");
      } else {
        save(finalAnswers);
      }
    },
    [plan, save],
  );

  // Clock; hands the exam in when the time is up.
  useEffect(() => {
    if (phase !== "running") return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [phase]);

  useEffect(() => {
    if (phase === "running" && limitSecs > 0 && remaining <= 0) {
      setTimeUp(true);
      endWriting(answers, written);
    }
  }, [phase, remaining, limitSecs, endWriting, answers, written]);

  function begin() {
    setStartedAt(Date.now());
    setNow(Date.now());
    setPhase("running");
  }

  function advance(nextAnswers: Record<string, ExamAnswer>, nextWritten: Record<string, string>) {
    if (pos + 1 >= queue.length) endWriting(nextAnswers, nextWritten);
    else setPos(pos + 1);
  }

  function submit(id: string, outcome: Outcome, response: ExamResponse) {
    const next = { ...answers, [id]: { outcome, response } };
    setAnswers(next);
    advance(next, written);
  }

  /** Open answer (text) or sketch (PNG data URL): stored now, self-graded after the exam. */
  function submitWritten(id: string, value: string, response: ExamResponse) {
    const nextWritten = { ...written, [id]: value };
    const next = { ...answers, [id]: { outcome: null, response } };
    setWritten(nextWritten);
    setAnswers(next);
    advance(next, nextWritten);
  }

  function skip(id: string) {
    setQueue((prev) => [...prev, id]);
    setPos(pos + 1);
  }

  function gradeOpen(id: string, outcome: Outcome, response: ExamResponse) {
    const next = { ...answers, [id]: { outcome, response } };
    setAnswers(next);
    if (gradeIdx + 1 >= toGrade.length) save(next);
    else setGradeIdx(gradeIdx + 1);
  }

  // ---------------------------------------------------------------- render

  if (failed) {
    return (
      <main className="screen screen-narrow">
        <div className="empty-card">
          <p>{pl.pack.loadFailed}</p>
          <button type="button" className="btn btn-primary" onClick={onBack}>
            {pl.exam.back}
          </button>
        </div>
      </main>
    );
  }

  if (phase === "loading" || !plan) return <p className="loading">{pl.exam.preparing}</p>;

  if (phase === "intro") {
    return (
      <main className="screen screen-narrow">
        <section className="summary exam-intro">
          <h1 className="display-xl">{pl.exam.title}</h1>
          <p className="summary-cheer">{pack.meta.title}</p>
          {plan.itemIds.length === 0 ? (
            <p className="hero-lead">{pl.exam.tooFew}</p>
          ) : (
            <>
              <p className="exam-intro-size">{pl.exam.intro(plan.itemIds.length, plan.timeMinutes)}</p>
              <ul className="exam-rules">
                {pl.exam.rules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              {!plan.fromPack && <p className="hint">{pl.exam.defaults}</p>}
            </>
          )}
          <div className="btn-row btn-row-center">
            <button type="button" className="btn btn-outline" onClick={onBack}>
              {pl.exam.back}
            </button>
            {plan.itemIds.length > 0 && (
              <button type="button" className="btn btn-primary btn-lg" onClick={begin} autoFocus>
                {pl.exam.start}
              </button>
            )}
          </div>
        </section>
      </main>
    );
  }

  if (phase === "saving") {
    return (
      <main className="screen screen-narrow">
        <div className="empty-card">
          {timeUp && <p className="exam-timeup">{pl.exam.timeUp}</p>}
          <p>{saveError ? pl.exam.saveFailed : pl.exam.saving}</p>
          {saveError && (
            <button type="button" className="btn btn-primary" onClick={() => save(answers)}>
              {pl.exam.retrySave}
            </button>
          )}
        </div>
      </main>
    );
  }

  if (phase === "result" && result) {
    const wrong = plan.itemIds.filter((id) => answers[id]?.outcome !== "good");
    const counts = { good: 0, almost: 0, bad: 0, none: 0 };
    for (const id of plan.itemIds) counts[answers[id]?.outcome ?? "none"]++;
    return (
      <main className="screen screen-narrow">
        <section className="summary">
          <p className="summary-score-label">{pl.exam.resultTitle}</p>
          <p className={result.exam.passed ? "exam-grade passed" : "exam-grade"}>{result.exam.grade}</p>
          <p className="exam-percent">{pl.exam.percent(result.exam.percent)}</p>
          <p className="summary-cheer">{result.top ? pl.exam.top : result.exam.passed ? pl.exam.passed : pl.exam.failed}</p>
          <p className="hint hint-center">{pl.exam.time(formatDuration(result.exam.durationSecs), formatDuration(limitSecs))}</p>
          {(result.xp > 0 || result.levelUp || result.newBadges.length > 0) && (
            <div className="summary-rewards">
              {result.xp > 0 && <span className="tag tag-xp">{pl.summary.xp(result.xp)}</span>}
              {result.levelUp && <span className="tag tag-accent">{pl.summary.levelUp(result.stats.level.level)}</span>}
              {result.newBadges.map((b) => (
                <span key={b.id} className="tag tag-good">
                  {badgeTitle(b.id)}
                </span>
              ))}
            </div>
          )}
          <div className="summary-stats">
            <div className="summary-stat good">
              <strong>{counts.good}</strong>
              {pl.summary.good}
            </div>
            <div className="summary-stat almost">
              <strong>{counts.almost}</strong>
              {pl.summary.almost}
            </div>
            <div className="summary-stat bad">
              <strong>{counts.bad}</strong>
              {pl.summary.bad}
            </div>
            {counts.none > 0 && (
              <div className="summary-stat">
                <strong>{counts.none}</strong>
                {pl.exam.unanswered}
              </div>
            )}
          </div>
          <div className="btn-row btn-row-center">
            {wrong.length > 0 && (
              <button type="button" className="btn btn-primary" onClick={() => onRetryWrong(wrong)} autoFocus>
                {pl.exam.retryWrong}
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={onAgain}>
              {pl.exam.again}
            </button>
            <button type="button" className="btn btn-outline" onClick={onBack}>
              {pl.exam.backToPack}
            </button>
          </div>
        </section>
        <ExamReview pack={pack} packDir={dir} itemIds={plan.itemIds} answers={answers} />
      </main>
    );
  }

  if (phase === "grading") {
    const id = toGrade[gradeIdx];
    const item = byId.get(id) as OpenItem | SketchItem;
    return (
      <main className="study">
        <header className="study-head">
          <span className="study-title">{pl.exam.gradingTitle}</span>
          <div className="track track-lg track-xp" aria-hidden="true">
            <div className="track-fill" style={{ width: `${(gradeIdx / toGrade.length) * 100}%` }} />
          </div>
          <span className="study-counter">{pl.exam.gradingProgress(gradeIdx + 1, toGrade.length)}</span>
        </header>
        {timeUp && gradeIdx === 0 && <div className="notice notice-warn">{pl.exam.timeUp}</div>}
        <article className="question" key={id}>
          <div className="question-text">
            <Markdown source={item.q} packDir={dir} />
          </div>
          {item.type === "sketch" ? (
            <SketchQuestion item={item} packDir={dir} answered={null} mode="grade" initialDrawing={written[id]} onAnswer={(o, r) => gradeOpen(id, o, r)} />
          ) : (
            <OpenQuestion item={item} packDir={dir} answered={null} mode="grade" initialText={written[id] ?? ""} onAnswer={(o, r) => gradeOpen(id, o, r)} />
          )}
        </article>
      </main>
    );
  }

  // ---------------------------------------------------------------- running
  const id = queue[pos];
  const item = byId.get(id) as Item;
  const section = pack.sections.find((s) => s.id === item.section);
  const answeredCount = Object.keys(answers).length;
  const total = plan.itemIds.length;
  const isRepeat = pos >= total;
  const common = { answered: null, submitLabel: pl.exam.submit };

  return (
    <main className="study">
      <header className="study-head">
        <button type="button" className="icon-btn" onClick={() => setConfirm("abort")} aria-label={pl.exam.abort} title={pl.exam.abort}>
          <CloseIcon />
        </button>
        <span className="study-title">{pl.exam.title}</span>
        <div className="track track-lg" aria-hidden="true">
          <div className="track-fill" style={{ width: `${(answeredCount / total) * 100}%` }} />
        </div>
        <span className="study-counter">{pl.exam.answered(answeredCount, total)}</span>
        <span className={remaining <= WARN_SECS ? "exam-timer warn" : "exam-timer"} aria-label={pl.exam.timeLeft} role="timer">
          {formatDuration(remaining)}
        </span>
      </header>

      {confirm && (
        <div className="confirm" role="alertdialog" aria-live="assertive">
          <p>{confirm === "abort" ? pl.exam.confirmAbort : pl.exam.confirmFinish(total - answeredCount)}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-outline" onClick={() => setConfirm(null)} autoFocus>
              {pl.exam.confirmNo}
            </button>
            <button type="button" className="btn btn-primary" onClick={confirm === "abort" ? onBack : () => endWriting(answers, written)}>
              {pl.exam.confirmYes}
            </button>
          </div>
        </div>
      )}

      <article className="question" key={`${pos}-${id}`}>
        <div className="question-tags">
          <span className="tag tag-neutral">{pl.exam.questionOf(plan.itemIds.indexOf(id) + 1, total)}</span>
          {section && (
            <span className="tag tag-section" style={{ "--unit-color": section.color ?? "var(--accent)" } as CSSProperties}>
              {section.title}
            </span>
          )}
          {isRepeat && <span className="tag tag-xp">{pl.exam.skippedTag}</span>}
        </div>
        {item.q && (
          <div className="question-text">
            <Markdown source={item.q} packDir={dir} />
          </div>
        )}
        {item.image && item.type !== "hotspot" && item.type !== "fill_schematic" && (
          <img className="question-image" src={packFileUrl(dir, item.image)} alt="" />
        )}

        {item.type === "mcq" && <McqQuestion item={item} packDir={dir} {...common} onAnswer={(o, r) => submit(id, o, r)} />}
        {item.type === "order" && <OrderQuestion item={item} packDir={dir} {...common} onAnswer={(o, r) => submit(id, o, r)} />}
        {item.type === "formula" && <FormulaQuestion item={item} {...common} onAnswer={(o, r) => submit(id, o, r)} />}
        {item.type === "numeric" && <NumericQuestion item={item} {...common} onAnswer={(o, r) => submit(id, o, r)} />}
        {item.type === "open" && (
          <OpenQuestion
            item={item}
            packDir={dir}
            {...common}
            mode="write"
            initialText={written[id] ?? ""}
            onAnswer={() => {}}
            onWrite={(text) => submitWritten(id, text, { type: "open", text, checked: [] })}
          />
        )}
        {item.type === "hotspot" && <HotspotQuestion item={item} packDir={dir} {...common} onAnswer={(o, r) => submit(id, o, r)} />}
        {item.type === "fill_schematic" && (
          <FillSchematicQuestion item={item} pack={pack} packDir={dir} {...common} onAnswer={(o, r) => submit(id, o, r)} />
        )}
        {item.type === "sketch" && (
          <SketchQuestion
            item={item}
            packDir={dir}
            {...common}
            mode="write"
            onAnswer={() => {}}
            onWrite={(drawing) => submitWritten(id, drawing, { type: "sketch", drawing, checked: [] })}
          />
        )}

        <div className="exam-actions">
          <button type="button" className="btn btn-ghost" onClick={() => skip(id)}>
            {pl.exam.skip}
          </button>
          <div className="topbar-spacer" />
          <button type="button" className="btn btn-outline" onClick={() => (answeredCount < total ? setConfirm("finish") : endWriting(answers, written))}>
            {pl.exam.finish}
          </button>
        </div>
      </article>
    </main>
  );
}
