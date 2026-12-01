import { pl } from "../i18n/pl";

interface Props {
  onBack?: () => void;
  backLabel?: string;
  title?: string;
}

/** Top bar with navigation and the XP / streak area (placeholder until M3). */
export function TopBar({ onBack, backLabel, title }: Props) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        {onBack ? (
          <button type="button" className="btn btn-ghost" onClick={onBack}>
            ← {backLabel ?? pl.topBar.back}
          </button>
        ) : (
          <span className="topbar-brand">{pl.app.title}</span>
        )}
        {title && <span className="topbar-title">{title}</span>}
      </div>
      <div className="topbar-stats" title={pl.topBar.placeholderHint} aria-label={pl.topBar.placeholderHint}>
        <span className="stat-level">{pl.topBar.level(1)}</span>
        <div className="xp-track" aria-hidden="true">
          <div className="xp-fill" style={{ width: "0%" }} />
        </div>
        <span className="stat-xp">{pl.topBar.xp(0)}</span>
        <span className="stat-streak">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              fill="currentColor"
              d="M8 1c.5 2.2 3.5 3.8 3.5 7.2A3.5 3.5 0 0 1 8 15a3.5 3.5 0 0 1-3.5-3.6c0-1.6.8-2.6 1.6-3.4.1 1 .6 1.7 1.3 2 0-2.4.6-4.7.6-9z"
            />
          </svg>
          {pl.topBar.streak(0)}
        </span>
      </div>
    </header>
  );
}
