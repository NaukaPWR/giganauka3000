import { pl } from "../../i18n/pl";
import type { Outcome } from "../../lib/types";
import { isTyping, useKeys } from "../../lib/useKeys";

interface Props {
  onRate: (o: Outcome) => void;
  disabled?: boolean;
  /** Small text under each button, e.g. when the card comes back. */
  hints?: Record<Outcome, string>;
}

const KEYS: Record<string, Outcome> = { "1": "bad", "2": "almost", "3": "good" };

const BUTTONS: { outcome: Outcome; key: string; label: string }[] = [
  { outcome: "bad", key: "1", label: pl.study.rateBad },
  { outcome: "almost", key: "2", label: pl.study.rateAlmost },
  { outcome: "good", key: "3", label: pl.study.rateGood },
];

/** Self-assessment: 1 — jeszcze nie, 2 — prawie, 3 — wiem. */
export function RateButtons({ onRate, disabled = false, hints }: Props) {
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
      <p className="rate-question">{pl.study.rateQuestion}</p>
      <div className="rate-buttons">
        {BUTTONS.map((b) => (
          <button key={b.outcome} type="button" className={`rate-btn rate-${b.outcome}`} disabled={disabled} onClick={() => onRate(b.outcome)}>
            <span className="rate-label">{b.label}</span>
            <span className="rate-sub">
              {hints && <span>{hints[b.outcome]}</span>}
              <kbd>{b.key}</kbd>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
