import { pl } from "../i18n/pl";
import type { Stats } from "../lib/types";
import { ChevronLeftIcon, FlameIcon, LogoMark } from "./Icons";

export type NavTarget = "library" | "stats" | "friends" | "editor";

interface Props {
  stats: Stats | null;
  /** Main navigation (library / stats); shown when there is no back button. */
  nav?: NavTarget;
  onNavigate: (to: NavTarget) => void;
  onBack?: () => void;
  backLabel?: string;
}

/** Top bar: logo + navigation or a back pill on the left, streak and XP on the right. */
export function TopBar({ stats, nav, onNavigate, onBack, backLabel }: Props) {
  const level = stats?.level ?? { level: 1, into: 0, size: 100 };
  return (
    <header className="topbar">
      {onBack ? (
        <button type="button" className="pill-link" onClick={onBack}>
          <ChevronLeftIcon />
          {backLabel ?? pl.topBar.back}
        </button>
      ) : (
        <>
          <span className="brand">
            <LogoMark />
            <span className="brand-name">
              {pl.app.title}
              <span className="brand-accent">{pl.app.titleAccent}</span>
            </span>
          </span>
          {nav && (
            <nav className="main-nav" aria-label={pl.topBar.navLabel}>
              {(["library", "stats", "friends", "editor"] as const).map((to) => (
                <button
                  key={to}
                  type="button"
                  className="nav-pill"
                  aria-current={nav === to ? "page" : undefined}
                  onClick={() => onNavigate(to)}
                >
                  {pl.topBar.nav[to]}
                </button>
              ))}
            </nav>
          )}
        </>
      )}
      <div className="topbar-spacer" />
      <div className="topbar-stats">
        <span className="streak-pill" title={pl.topBar.streakHint}>
          <FlameIcon />
          {pl.topBar.streak(stats?.streak ?? 0)}
        </span>
        <span className="level-pill" title={pl.topBar.levelHint(level.level, level.into, level.size)}>
          <span className="level-badge" aria-label={pl.topBar.level(level.level)}>
            {level.level}
          </span>
          {pl.topBar.xp(level.into, level.size)}
        </span>
      </div>
    </header>
  );
}
