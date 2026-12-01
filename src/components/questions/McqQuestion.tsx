import { useMemo, useState } from "react";
import { pl } from "../../i18n/pl";
import { gradeMcq } from "../../lib/grading";
import { shuffled } from "../../lib/random";
import type { McqItem, Outcome } from "../../lib/types";
import { isInteractive, isTyping, useKeys } from "../../lib/useKeys";
import { Markdown } from "../Markdown";

interface Props {
  item: McqItem;
  packDir: string;
  answered: Outcome | null;
  onAnswer: (o: Outcome) => void;
}

export function McqQuestion({ item, packDir, answered, onAnswer }: Props) {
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
    onAnswer(gradeMcq(selected, item.correct) ? "good" : "bad");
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
      <p className="hint">{multi ? pl.quiz.multiHint : pl.quiz.singleHint}</p>
      <ul className="options">
        {order.map((optIdx, pos) => {
          const isSel = selected.has(optIdx);
          const isCorrect = item.correct.includes(optIdx);
          const cls = [
            "option",
            isSel ? "selected" : "",
            answered && isCorrect ? "is-correct" : "",
            answered && isSel && !isCorrect ? "is-wrong" : "",
          ].join(" ");
          return (
            <li key={optIdx}>
              <button type="button" className={cls} onClick={() => toggle(optIdx)} disabled={!!answered} aria-pressed={isSel}>
                <span className={multi ? "option-mark square" : "option-mark"} aria-hidden="true" />
                <span className="md-inline-wrap">
                  <Markdown source={item.options[optIdx]} packDir={packDir} inline />
                </span>
                {pos < 9 && <kbd className="option-key">{pos + 1}</kbd>}
              </button>
            </li>
          );
        })}
      </ul>
      {!answered && (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={check} disabled={selected.size === 0}>
            {pl.quiz.check}
          </button>
        </div>
      )}
    </>
  );
}
