import { useMemo, useState } from "react";
import { pl } from "../../i18n/pl";
import { gradeMcq } from "../../lib/grading";
import { shuffled } from "../../lib/random";
import type { ExamResponse, McqItem, Outcome } from "../../lib/types";
import { isInteractive, isTyping, useKeys } from "../../lib/useKeys";
import { Markdown } from "../Markdown";

interface Props {
  item: McqItem;
  packDir: string;
  answered: Outcome | null;
  /** `response` describes what was answered (used for the exam review). */
  onAnswer: (o: Outcome, response: ExamResponse) => void;
  /** Label of the submit button (default "Sprawdź"). */
  submitLabel?: string;
}

export function McqQuestion({ item, packDir, answered, onAnswer, submitLabel }: Props) {
  const order = useMemo(() => {
    const idx = item.options.map((_, i) => i);
    return item.shuffle ? shuffled(idx) : idx;
  }, [item]);
  const multi = item.correct.length > 1;
  const [selected, setSelected] = useState<Set<number>>(new Set());

  function toggle(i: number) {
    if (answered) return;
    setSelected((prev) => {
      if (!multi) return new Set([i]);
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  function check() {
    if (answered || selected.size === 0) return;
    onAnswer(gradeMcq(selected, item.correct) ? "good" : "bad", { type: "mcq", selected: [...selected].sort((a, b) => a - b) });
  }

  useKeys((e) => {
    if (answered || isTyping(e.target)) return;
    const n = Number(e.key);
    if (Number.isInteger(n) && n >= 1 && n <= order.length) {
      toggle(order[n - 1]);
      return true;
    }
    if (e.key === "Enter" && !isInteractive(e.target)) {
      check();
      return true;
    }
  });

  return (
    <>
      <div role="group" className="options">
        {order.map((optIdx, pos) => {
          const isSel = selected.has(optIdx);
          const isCorrect = item.correct.includes(optIdx);
          const cls = [
            "option",
            multi ? "multi" : "",
            isSel ? "selected" : "",
            answered && isCorrect ? "is-correct" : "",
            answered && isSel && !isCorrect ? "is-wrong" : "",
          ].join(" ");
          return (
            <button key={optIdx} type="button" className={cls} onClick={() => toggle(optIdx)} disabled={!!answered} aria-pressed={isSel}>
              <span className="option-key" aria-hidden="true">
                {pos < 9 ? pos + 1 : ""}
              </span>
              <span className="option-text">
                <Markdown source={item.options[optIdx]} packDir={packDir} inline />
              </span>
            </button>
          );
        })}
      </div>
      {!answered && <p className="hint">{multi ? pl.quiz.multiHint : pl.quiz.singleHint(Math.min(order.length, 9))}</p>}
      {!answered && (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={check} disabled={selected.size === 0}>
            {submitLabel ?? pl.quiz.check}
          </button>
        </div>
      )}
    </>
  );
}
