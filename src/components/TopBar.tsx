import { pl } from "../i18n/pl";
import { ChevronLeftIcon, FlameIcon, LogoMark } from "./Icons";

interface Props {
  onBack?: () => void;
  backLabel?: string;
  /** Right-hand extra content (e.g. reading time on the notes screen). */
  extra?: React.ReactNode;
}

// XP, level and streak are placeholders until the gamification stage (M3).
const PLACEHOLDER = { streak: 0, level: 1, xp: 0, nextLevelXp: 100 };

/** Top bar: logo or back pill on the left, streak and XP on the right. */
export function TopBar({ onBack, backLabel, extra }: Props) {
  return (
    <header className="topbar">
      {onBack ? (
        <button type="button" className="pill-link" onClick={onBack}>
          <ChevronLeftIcon />
          {backLabel ?? pl.topBar.back}
        </button>
      ) : (
        <span className="brand">
          <LogoMark />
          <span className="brand-name">
            {pl.app.title}
            <span className="brand-accent">{pl.app.titleAccent}</span>
          </span>
        </span>
      )}
      <div className="topbar-spacer" />
      {extra}
      <div className="topbar-stats" title={pl.topBar.placeholderHint}>
        <span className="streak-pill">
          <FlameIcon />
          {pl.topBar.streak(PLACEHOLDER.streak)}
        </span>
        <span className="level-pill" aria-label={pl.topBar.level(PLACEHOLDER.level)}>
          <span className="level-badge" aria-hidden="true">
            {PLACEHOLDER.level}
          </span>
          {pl.topBar.xp(PLACEHOLDER.xp, PLACEHOLDER.nextLevelXp)}
        </span>
      </div>
    </header>
  );
}
