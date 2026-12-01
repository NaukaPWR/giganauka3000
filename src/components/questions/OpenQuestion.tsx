import { useState } from "react";
import { pl } from "../../i18n/pl";
import { keyPointFound } from "../../lib/grading";
import type { ExamResponse, OpenItem, Outcome } from "../../lib/types";
import { Markdown } from "../Markdown";
import { RateButtons } from "./RateButtons";

interface Props {
  item: OpenItem;
  packDir: string;
  answered: Outcome | null;
  /** `response` describes what was answered (used for the exam review). */
  onAnswer: (o: Outcome, response: ExamResponse) => void;
  /**
   * study: write, reveal the model, rate yourself (default);
   * write: exam, only write and submit (onWrite), no model answer;
   * grade: after an exam, the written answer next to the model, then rate.
   */
  mode?: "study" | "write" | "grade";
  initialText?: string;
  onWrite?: (text: string) => void;
  submitLabel?: string;
}

export function OpenQuestion({ item, packDir, answered, onAnswer, mode = "study", initialText = "", onWrite, submitLabel }: Props) {
  const keyPoints = item.keywords ?? [];
  const [text, setText] = useState(initialText);
  const [revealed, setRevealed] = useState(mode === "grade");
  const [auto, setAuto] = useState<boolean[]>(() => (mode === "grade" ? keyPoints.map((k) => keyPointFound(k, initialText)) : []));
  const [checked, setChecked] = useState<boolean[]>(auto);

  function reveal() {
    const found = keyPoints.map((k) => keyPointFound(k, text));
    setAuto(found);
    setChecked(found);
    setRevealed(true);
    // Leave the textarea so the 1/2/3 rating shortcuts work.
    (document.activeElement as HTMLElement | null)?.blur();
  }

  const done = checked.filter(Boolean).length;

  return (
    <>
      <textarea
        className="open-answer"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={pl.quiz.openPlaceholder}
        readOnly={revealed}
        autoFocus={mode !== "grade"}
      />
      {mode === "write" ? (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={() => onWrite?.(text)}>
            {submitLabel ?? pl.quiz.check}
          </button>
        </div>
      ) : !revealed ? (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={reveal}>
            {pl.quiz.showModel}
          </button>
        </div>
      ) : (
        <>
          <div className="model-answer">
            <p className="feedback-label">{pl.quiz.modelAnswer}</p>
            <Markdown source={item.answer} packDir={packDir} />
          </div>
          {keyPoints.length > 0 && (
            <div className="model-answer">
              <p className="feedback-label">{pl.quiz.keyPoints}</p>
              <ul className="keypoints">
                {keyPoints.map((k, i) => (
                  <li key={i}>
                    <label className="keypoint">
                      <input
                        type="checkbox"
                        checked={checked[i] ?? false}
                        disabled={!!answered}
                        onChange={(e) => setChecked((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))}
                      />
                      <span>
                        <Markdown source={k} packDir={packDir} inline />
                        {auto[i] && <span className="keypoint-auto">({pl.quiz.foundAuto})</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="hint" style={{ marginTop: 8, marginBottom: 0 }}>
                {pl.quiz.keyPointsCount(done, keyPoints.length)}
              </p>
            </div>
          )}
          {!answered && <RateButtons onRate={(o) => onAnswer(o, { type: "open", text, checked })} />}
        </>
      )}
    </>
  );
}
