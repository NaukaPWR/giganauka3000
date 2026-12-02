import { ErrorBox } from "../components/ErrorBox";
import { BadgeGrid } from "../components/BadgeGrid";
import { ArrowRightIcon, DeskIllustration, PackIcon, PackageUploadIcon, PlusIcon } from "../components/Icons";
import { useState } from "react";
import { pl } from "../i18n/pl";
import { CatalogPanel } from "./CatalogPanel";
import type { ErrorView } from "../lib/errors";
import { dueSummary, mastery } from "../lib/progress";
import type { Badge, PackSummary, Progress, Stats } from "../lib/types";

export interface ImportState {
  busy: boolean;
  error: ErrorView | null;
  lastImported: string | null;
}

interface Props {
  packs: PackSummary[] | null;
  loadError: ErrorView | null;
  progress: Progress;
  stats: Stats | null;
  badges: Badge[];
  today: string;
  importState: ImportState;
  onImportClick: () => void;
  onDismissError: () => void;
  onOpenPack: (id: string) => void;
  onReview: (packId: string) => void;
  /** A pack from the catalog was installed: refresh the list. */
  onCatalogInstalled: () => void;
  onGoToLogin: () => void;
}

/** Rough time per review question, for the "ok. N minut" hint. */
const SECONDS_PER_QUESTION = 30;

/** Stable tile color per pack, so a pack keeps its look between launches. */
function tintIndex(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 4;
}


export function Library({
  packs,
  loadError,
  progress,
  stats,
  badges,
  today,
  importState,
  onImportClick,
  onDismissError,
  onOpenPack,
  onReview,
  onCatalogInstalled,
  onGoToLogin,
}: Props) {
  const [tab, setTab] = useState<"mine" | "catalog">("mine");
  const goal = stats?.goalMinutes ?? 20;
  const minutes = stats?.todayMinutes ?? 0;
  const goalPct = Math.min(100, Math.round((minutes / goal) * 100));
  const hasPacks = !!packs && packs.length > 0;
  const due = (packs ?? []).map((p) => ({ id: p.id, ...dueSummary(p.items, progress[p.id], today) }));
  const dueTotal = due.reduce((n, d) => n + d.session, 0);
  const best = due.reduce<(typeof due)[number] | null>((a, d) => (d.session > (a?.session ?? 0) ? d : a), null);
  const intro = !hasPacks ? pl.library.introEmpty : dueTotal > 0 ? pl.library.introDue(dueTotal) : pl.library.introDone;

  return (
    <main className="screen screen-wide">
      <section className="hero">
        <div className="hero-main">
          <h1 className="display-xl">{pl.library.greeting}</h1>
          <p className="hero-lead">{intro}</p>
          {best && (
            <div className="hero-cta">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => onReview(best.id)}>
                {pl.library.startReview}
                <ArrowRightIcon />
              </button>
              <span className="muted hero-cta-note">{pl.library.reviewTime(Math.max(1, Math.round((best.session * SECONDS_PER_QUESTION) / 60)))}</span>
            </div>
          )}
        </div>
        <div className="hero-side">
          <DeskIllustration />
          <div className="goal">
            <div className="goal-row">
              <span>{pl.library.dailyGoal}</span>
              <span className="muted">{pl.library.dailyGoalValue(minutes, goal)}</span>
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
          <div className="segmented" role="tablist">
            {(["mine", "catalog"] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className="segmented-btn" onClick={() => setTab(k)}>
                {pl.library.tabs[k]}
              </button>
            ))}
          </div>
          <div className="topbar-spacer" />
          {tab === "mine" && (
            <button type="button" className="btn btn-outline" onClick={onImportClick} disabled={importState.busy}>
              <PlusIcon />
              {importState.busy ? pl.library.importing : pl.library.import}
            </button>
          )}
        </div>
        {tab === "catalog" ? (
          <CatalogPanel installed={packs ?? []} onInstalled={onCatalogInstalled} onGoToLogin={onGoToLogin} />
        ) : (
        <>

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
              const dueHere = due.find((d) => d.id === p.id)?.due ?? 0;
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
                    {dueHere > 0 && <span className="tag tag-accent">{pl.library.dueOnCard(dueHere)}</span>}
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
        </>
        )}
      </section>

      <section className="block">
        <h2 className="display-lg">{pl.library.badgesTitle}</h2>
        <BadgeGrid badges={badges} />
      </section>
    </main>
  );
}
