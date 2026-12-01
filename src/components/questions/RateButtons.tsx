import { pl } from "../../i18n/pl";
import type { Outcome } from "../../lib/types";
import { isTyping, useKeys } from "../../lib/useKeys";

interface Props {
  onRate: (o: Outcome) => void;
  disabled?: boolean;
}

const KEYS: Record<string, Outcome> = { "1": "bad", "2": "almost", "3": "good" };

/** Self-assessment: 1 — nie umiem, 2 — prawie, 3 — umiem. */
export function RateButtons({ onRate, disabled = false }: Props) {
  useKeys((e) => {
    if (disabled || isTyping(e.target)) return;
    const o = KEYS[e.key];
    if (o) {
      onRate(o);
      return true;
    }
  });

  return (
    <div className="rate">
      <p className="feedback-label">{pl.study.rateQuestion}</p>
      <div className="rate-buttons">
        <button type="button" className="btn rate-bad" disabled={disabled} onClick={() => onRate("bad")}>
          <kbd>1</kbd> {pl.study.rateBad}
        </button>
        <button type="button" className="btn rate-almost" disabled={disabled} onClick={() => onRate("almost")}>
          <kbd>2</kbd> {pl.study.rateAlmost}
        </button>
        <button type="button" className="btn rate-good" disabled={disabled} onClick={() => onRate("good")}>
          <kbd>3</kbd> {pl.study.rateGood}
        </button>
      </div>
    </div>
  );
}
