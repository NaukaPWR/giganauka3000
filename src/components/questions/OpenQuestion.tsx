import { useState } from "react";
import { pl } from "../../i18n/pl";
import { keyPointFound } from "../../lib/grading";
import type { OpenItem, Outcome } from "../../lib/types";
import { Markdown } from "../Markdown";
import { RateButtons } from "./RateButtons";

interface Props {
  item: OpenItem;
  packDir: string;
  answered: Outcome | null;
  onAnswer: (o: Outcome) => void;
}

export function OpenQuestion({ item, packDir, answered, onAnswer }: Props) {
  const [text, setText] = useState("");
  const [revealed, setRevealed] = useState(false);
  const keyPoints = item.keywords ?? [];
  const [auto, setAuto] = useState<boolean[]>([]);
  const [checked, setChecked] = useState<boolean[]>([]);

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
        autoFocus
      />
      {!revealed ? (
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
          {!answered && <RateButtons onRate={onAnswer} />}
        </>
      )}
    </>
  );
}
