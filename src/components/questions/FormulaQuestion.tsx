import { useMemo, useRef, useState } from "react";
import { pl } from "../../i18n/pl";
import { gradeFormula, parseSafe, symbolTex, toTex, type MathError } from "../../lib/mathcheck";
import type { ExamResponse, FormulaItem, Outcome } from "../../lib/types";
import { MathTex } from "../MathTex";
import { mathErrorMessage } from "./mathMessages";

interface Props {
  item: FormulaItem;
  answered: Outcome | null;
  /** `response` describes what was answered (used for the exam review). */
  onAnswer: (o: Outcome, response: ExamResponse) => void;
  /** Label of the submit button (default "Sprawdź"). */
  submitLabel?: string;
}

export function FormulaQuestion({ item, answered, onAnswer, submitLabel }: Props) {
  const names = useMemo(() => Object.keys(item.variables), [item]);
  const [text, setText] = useState("");
  const [error, setError] = useState<MathError | null>(null);
  const [broken, setBroken] = useState(false);
  const [studentTex, setStudentTex] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => {
    if (!text.trim()) return null;
    const r = parseSafe(text, names);
    return r.ok ? toTex(r.node) : null;
  }, [text, names]);

  const correctTex = useMemo(() => {
    if (item.display) return item.display;
    const r = parseSafe(item.answer, names);
    const rhs = r.ok ? toTex(r.node) : item.answer;
    return item.lhs ? `${item.lhs} ${rhs}` : rhs;
  }, [item, names]);

  function check() {
    if (answered || broken) return;
    const r = gradeFormula(text, item);
    if (r.kind === "error") {
      setError(r.error);
      return;
    }
    if (r.kind === "broken") {
      setBroken(true);
      return;
    }
    const tex = toTex(r.node);
    setStudentTex(tex);
    inputRef.current?.blur();
    onAnswer(r.correct ? "good" : "bad", { type: "formula", text, tex });
  }

  function insert(name: string) {
    const input = inputRef.current;
    if (!input || answered) return;
    const start = input.selectionStart ?? text.length;
    const end = input.selectionEnd ?? text.length;
    const next = text.slice(0, start) + name + text.slice(end);
    setText(next);
    setError(null);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + name.length, start + name.length);
    });
  }

  return (
    <>
      <p className="hint">{pl.quiz.formulaHint}</p>
      <div className="math-row">
        {item.lhs && <MathTex className="math-lhs" tex={item.lhs} />}
        <input
          ref={inputRef}
          className="math-input"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              check();
            }
          }}
          placeholder={pl.quiz.formulaPlaceholder}
          readOnly={!!answered}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          autoFocus
        />
      </div>
      <div className="math-preview" aria-live="polite">
        {preview !== null && (
          <>
            <span className="muted">{pl.quiz.preview}</span> <MathTex tex={(item.lhs ? `${item.lhs} ` : "") + preview} />
          </>
        )}
      </div>
      {!answered && (
        <>
          <div className="chips">
            <span className="muted">{pl.quiz.variables}</span>
            {names.map((name) => (
              <button key={name} type="button" className="chip" onClick={() => insert(name)}>
                <code>{name}</code>
                {symbolTex(name) !== name && <MathTex className="chip-tex" tex={symbolTex(name)} />}
              </button>
            ))}
          </div>
          <p className="hint">{pl.quiz.functionsHint}</p>
        </>
      )}
      {error && (
        <p className="input-error" role="alert">
          {mathErrorMessage(error, names)}
        </p>
      )}
      {broken && (
        <p className="input-error" role="alert">
          {pl.quiz.mathErrors.broken}
        </p>
      )}
      {!answered && !broken && (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={check} disabled={!text.trim()}>
            {submitLabel ?? pl.quiz.check}
          </button>
        </div>
      )}
      {answered && (
        <div className="model-answer math-compare">
          {studentTex !== null && (
            <div>
              <p className="feedback-label">{pl.quiz.yourFormula}</p>
              <MathTex display tex={(item.lhs ? `${item.lhs} ` : "") + studentTex} />
            </div>
          )}
          <div>
            <p className="feedback-label">{pl.quiz.correctFormula}</p>
            <MathTex display tex={correctTex} />
          </div>
        </div>
      )}
    </>
  );
}
