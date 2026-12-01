import { pl } from "../i18n/pl";
import type { Mastery } from "../lib/progress";

interface Props {
  mastery: Mastery;
  color?: string;
  showLabel?: boolean;
}

export function ProgressBar({ mastery, color, showLabel = true }: Props) {
  const pct = Math.round(mastery.ratio * 100);
  return (
    <div className="progress">
      <div
        className="progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={pl.common.mastered(pct)}
      >
        <div className="progress-fill" style={{ width: `${pct}%`, ...(color ? { background: color } : {}) }} />
      </div>
      {showLabel && <span className="progress-label">{pl.common.mastered(pct)}</span>}
    </div>
  );
}
