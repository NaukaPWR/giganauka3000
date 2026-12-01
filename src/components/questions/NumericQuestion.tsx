import { useMemo, useRef, useState } from "react";
import { pl } from "../../i18n/pl";
import { formatNumber, gradeNumeric, readNumber, type MathError, type NumericResult } from "../../lib/mathcheck";
import type { ExamResponse, NumericItem, Outcome } from "../../lib/types";
import { mathErrorMessage } from "./mathMessages";

interface Props {
  item: NumericItem;
  answered: Outcome | null;
  /** `response` describes what was answered (used for the exam review). */
  onAnswer: (o: Outcome, response: ExamResponse) => void;
  /** Label of the submit button (default "Sprawdź"). */
  submitLabel?: string;
}

function percent(x: number): string {
  return `${formatNumber(Math.round(x * 1000) / 10)}%`;
}

export function NumericQuestion({ item, answered, onAnswer, submitLabel }: Props) {
  const [text, setText] = useState("");
  const [error, setError] = useState<MathError | null>(null);
  const [result, setResult] = useState<{ value: number; grade: NumericResult } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const computed = useMemo(() => {
    const r = readNumber(text);
    return r.ok && r.isExpression ? r.value : null;
  }, [text]);

  function check() {
    if (answered) return;
    const r = readNumber(text);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const grade = gradeNumeric(r.value, item);
    setResult({ value: r.value, grade });
    inputRef.current?.blur();
    onAnswer(grade.outcome, { type: "numeric", text, value: r.value });
  }

  const unit = item.unit ? ` ${item.unit}` : "";
  const tolerances = [
    item.answer !== 0 ? percent(item.tolerance ?? 0.01) : null,
    item.absTolerance ? `${formatNumber(item.absTolerance)}${unit}` : null,
  ].filter(Boolean);

  return (
    <>
      <p className="hint">{pl.quiz.numericHint}</p>
      <div className="math-row">
        <input
          ref={inputRef}
          className="math-input math-input-number"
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
          placeholder={pl.quiz.numericPlaceholder}
          readOnly={!!answered}
          inputMode="decimal"
          spellCheck={false}
          autoComplete="off"
          autoFocus
        />
        {item.unit && <span className="math-unit">{item.unit}</span>}
      </div>
      <div className="math-preview" aria-live="polite">
        {computed !== null && <span className="muted">= {formatNumber(computed)}{unit}</span>}
      </div>
      {error && (
        <p className="input-error" role="alert">
          {mathErrorMessage(error, null)}
        </p>
      )}
      {!answered && (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={check} disabled={!text.trim()}>
            {submitLabel ?? pl.quiz.check}
          </button>
        </div>
      )}
      {answered && (
        <div className="model-answer math-compare">
          {result && (
            <div>
              <p className="feedback-label">{pl.quiz.yourAnswer}</p>
              <p className="math-value">
                {formatNumber(result.value)}
                {unit}
              </p>
              {result.grade.deviation !== null && result.grade.outcome !== "good" && !result.grade.prefixHint && (
                <p className="hint">{pl.quiz.deviation((result.grade.deviation > 0 ? "+" : "") + percent(result.grade.deviation))}</p>
              )}
            </div>
          )}
          <div>
            <p className="feedback-label">{pl.quiz.correctAnswer}</p>
            <p className="math-value">
              {formatNumber(item.answer)}
              {unit}
            </p>
            {tolerances.length > 0 && <p className="hint">{pl.quiz.tolerance(tolerances.join(" / "))}</p>}
          </div>
          {result?.grade.prefixHint && <p className="math-note">{pl.quiz.prefixHint}</p>}
        </div>
      )}
    </>
  );
}
