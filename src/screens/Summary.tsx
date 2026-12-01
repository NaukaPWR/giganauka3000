import { pl } from "../i18n/pl";
import type { Outcome } from "../lib/types";

export interface SessionResult {
  index: number;
  itemId: string;
  outcome: Outcome | "skipped";
}

interface Props {
  results: SessionResult[];
  onRetryWrong: (itemIds: string[]) => void;
  onAgain: () => void;
  onBack: () => void;
}

export function Summary({ results, onRetryWrong, onAgain, onBack }: Props) {
  const count = (o: SessionResult["outcome"]) => results.filter((r) => r.outcome === o).length;
  const good = count("good");
  const almost = count("almost");
  const bad = count("bad");
  const skipped = count("skipped");
  const answered = good + almost + bad;
  const score = answered ? Math.round(((good + almost / 2) / answered) * 100) : 0;
  const wrongIds = [...new Set(results.filter((r) => r.outcome === "bad" || r.outcome === "almost").map((r) => r.itemId))];

  return (
    <main className="screen screen-narrow">
      <section className="card summary">
        <h1 className="screen-title">{pl.summary.title}</h1>
        {answered > 0 && <p className="summary-score">{pl.summary.score(score)}</p>}
        <div className="summary-stats">
          <div className="summary-stat good">
            <strong>{good}</strong>
            {pl.summary.good}
          </div>
          <div className="summary-stat almost">
            <strong>{almost}</strong>
            {pl.summary.almost}
          </div>
          <div className="summary-stat bad">
            <strong>{bad}</strong>
            {pl.summary.bad}
          </div>
          {skipped > 0 && (
            <div className="summary-stat">
              <strong>{skipped}</strong>
              {pl.summary.skipped}
            </div>
          )}
        </div>
        <div className="btn-row">
          {wrongIds.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => onRetryWrong(wrongIds)} autoFocus>
              {pl.summary.retryWrong}
            </button>
          )}
          <button type="button" className="btn" onClick={onAgain}>
            {pl.summary.again}
          </button>
          <button type="button" className="btn" onClick={onBack} autoFocus={wrongIds.length === 0}>
            {pl.summary.backToPack}
          </button>
        </div>
      </section>
    </main>
  );
}
