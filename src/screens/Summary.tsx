import { pl } from "../i18n/pl";
import { badgeTitle } from "../lib/badges";
import type { Outcome, RecordResult } from "../lib/types";

export interface SessionResult {
  index: number;
  itemId: string;
  outcome: Outcome | "skipped";
}

interface Props {
  results: SessionResult[];
  /** Saved answers of the session (XP, level-ups, badges). */
  records: RecordResult[];
  onRetryWrong: (itemIds: string[]) => void;
  onAgain: () => void;
  onBack: () => void;
}

export function Summary({ results, records, onRetryWrong, onAgain, onBack }: Props) {
  const count = (o: SessionResult["outcome"]) => results.filter((r) => r.outcome === o).length;
  const good = count("good");
  const almost = count("almost");
  const bad = count("bad");
  const skipped = count("skipped");
  const answered = good + almost + bad;
  const score = answered ? Math.round(((good + almost / 2) / answered) * 100) : 0;
  const xp = records.reduce((n, r) => n + r.xp, 0);
  const levelUp = records.some((r) => r.levelUp);
  const level = records.length ? Math.max(...records.map((r) => r.stats.level.level)) : null;
  const newBadges = records.flatMap((r) => r.newBadges);
  const wrongIds = [...new Set(results.filter((r) => r.outcome === "bad" || r.outcome === "almost").map((r) => r.itemId))];

  return (
    <main className="screen screen-narrow">
      <section className="summary">
        <h1 className="display-xl">{pl.summary.title}</h1>
        {answered > 0 && (
          <>
            <p className="summary-score-label">{pl.summary.scoreLabel}</p>
            <p className="summary-score">{pl.summary.score(score)}</p>
            <p className="summary-cheer">{pl.summary.cheer(score)}</p>
          </>
        )}
        {(xp > 0 || levelUp) && (
          <div className="summary-rewards">
            {xp > 0 && <span className="tag tag-xp">{pl.summary.xp(xp)}</span>}
            {levelUp && level !== null && <span className="tag tag-accent">{pl.summary.levelUp(level)}</span>}
          </div>
        )}
        {newBadges.length > 0 && (
          <div className="summary-badges">
            <p className="feedback-label">{pl.summary.newBadges}</p>
            <div className="summary-rewards">
              {newBadges.map((b) => (
                <span key={b.id} className="tag tag-good">
                  {badgeTitle(b.id)}
                </span>
              ))}
            </div>
          </div>
        )}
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
        <div className="btn-row btn-row-center">
          {wrongIds.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => onRetryWrong(wrongIds)} autoFocus>
              {pl.summary.retryWrong}
            </button>
          )}
          <button type="button" className="btn btn-outline" onClick={onAgain}>
            {pl.summary.again}
          </button>
          <button type="button" className="btn btn-outline" onClick={onBack} autoFocus={wrongIds.length === 0}>
            {pl.summary.backToPack}
          </button>
        </div>
      </section>
    </main>
  );
}
