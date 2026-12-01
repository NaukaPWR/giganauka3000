import { ErrorBox } from "../components/ErrorBox";
import { CardsIcon, DeskIllustration, FlameIcon, PackIcon, PackageUploadIcon, PlusIcon, StarIcon, CheckIcon } from "../components/Icons";
import { pl } from "../i18n/pl";
import type { ErrorView } from "../lib/errors";
import { mastery } from "../lib/progress";
import type { PackSummary, Progress } from "../lib/types";

export interface ImportState {
  busy: boolean;
  error: ErrorView | null;
  lastImported: string | null;
}

interface Props {
  packs: PackSummary[] | null;
  loadError: ErrorView | null;
  progress: Progress;
  importState: ImportState;
  onImportClick: () => void;
  onDismissError: () => void;
  onOpenPack: (id: string) => void;
}

// Daily goal is a placeholder until the gamification stage (M3).
const DAILY_GOAL = { done: 0, total: 20 };

/** Stable tile color per pack, so a pack keeps its look between launches. */
function tintIndex(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 4;
}

const BADGE_ICONS = [<FlameIcon size={26} />, <CardsIcon size={26} />, <CheckIcon size={26} />, <StarIcon size={24} />];

export function Library({ packs, loadError, progress, importState, onImportClick, onDismissError, onOpenPack }: Props) {
  const goalPct = Math.round((DAILY_GOAL.done / DAILY_GOAL.total) * 100);
  const hasPacks = !!packs && packs.length > 0;

  return (
    <main className="screen screen-wide">
      <section className="hero">
        <div className="hero-main">
          <h1 className="display-xl">{pl.library.greeting}</h1>
          <p className="hero-lead">{hasPacks ? pl.library.intro : pl.library.introEmpty}</p>
        </div>
        <div className="hero-side" title={pl.topBar.placeholderHint}>
          <DeskIllustration />
          <div className="goal">
            <div className="goal-row">
              <span>{pl.library.dailyGoal}</span>
              <span className="muted">{pl.library.dailyGoalValue(DAILY_GOAL.done, DAILY_GOAL.total)}</span>
            </div>
            <div className="track track-xp" aria-hidden="true">
              <div className="track-fill" style={{ width: `${goalPct}%` }} />
            </div>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="block-head">
          <h2 className="display-lg">{pl.library.subjects}</h2>
          <div className="topbar-spacer" />
          <button type="button" className="btn btn-outline" onClick={onImportClick} disabled={importState.busy}>
            <PlusIcon />
            {importState.busy ? pl.library.importing : pl.library.import}
          </button>
        </div>

        {importState.error && <ErrorBox title={pl.importErrors.title} error={importState.error} onClose={onDismissError} />}
        {importState.lastImported && !importState.error && (
          <div className="notice" role="status">
            {pl.library.imported(importState.lastImported)}
          </div>
        )}
        {loadError && <ErrorBox title={pl.library.loadFailed} error={loadError} />}

        {packs === null ? (
          <p className="loading">{pl.common.loading}</p>
        ) : (
          <ul className="pack-grid">
            {packs.map((p) => {
              const m = mastery(p.items, progress[p.id]);
              const pct = Math.round(m.ratio * 100);
              const started = Object.keys(progress[p.id] ?? {}).length > 0;
              const tint = tintIndex(p.id);
              return (
                <li key={p.id}>
                  <button type="button" className={`pack-card tint-${tint}`} onClick={() => onOpenPack(p.id)} aria-label={pl.library.open(p.title)}>
                    <div className="pack-card-head">
                      <span className="pack-icon">
                        <PackIcon variant={tint} />
                      </span>
                      <span>
                        <span className="pack-card-title">{p.title}</span>
                        <span className="pack-card-meta">
                          {[p.course, pl.common.sections(p.sectionCount), pl.common.questions(p.items.length)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </div>
                    <div className="pack-card-progress">
                      <div className="track" aria-hidden="true">
                        <div className="track-fill" style={{ width: `${pct}%` }} />
                      </div>
                      <span className={started ? "pct" : "pct muted"}>{started ? `${pct}%` : pl.library.packNew}</span>
                    </div>
                    {p.description && <span className="pack-card-note">{p.description}</span>}
                  </button>
                </li>
              );
            })}
            <li>
              <button type="button" className="drop-card" onClick={onImportClick} disabled={importState.busy}>
                <PackageUploadIcon />
                <span className="drop-card-title">{pl.library.dropTitle}</span>
                <span className="drop-card-sub">{hasPacks ? pl.library.dropSubtitle : pl.library.empty}</span>
              </button>
            </li>
          </ul>
        )}
      </section>

      <section className="block" title={pl.topBar.placeholderHint}>
        <h2 className="display-lg">{pl.library.badgesTitle}</h2>
        <ul className="badge-grid">
          {pl.library.badges.map((b, i) => (
            <li key={b.title} className="badge locked">
              <span className="badge-icon">{BADGE_ICONS[i % BADGE_ICONS.length]}</span>
              <span>
                <span className="badge-title">{b.title}</span>
                <span className="badge-text">{b.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
