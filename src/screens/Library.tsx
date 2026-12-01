import { ErrorBox } from "../components/ErrorBox";
import { ProgressBar } from "../components/ProgressBar";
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

export function Library({ packs, loadError, progress, importState, onImportClick, onDismissError, onOpenPack }: Props) {
  return (
    <main className="screen">
      <div className="screen-head">
        <h1 className="screen-title">{pl.library.title}</h1>
        <button type="button" className="btn btn-primary" onClick={onImportClick} disabled={importState.busy}>
          {importState.busy ? pl.library.importing : pl.library.import}
        </button>
      </div>

      {importState.error && (
        <ErrorBox title={pl.importErrors.title} error={importState.error} onClose={onDismissError} />
      )}
      {importState.lastImported && !importState.error && (
        <div className="notice" role="status">
          {pl.library.imported(importState.lastImported)}
        </div>
      )}
      {loadError && <ErrorBox title={pl.library.loadFailed} error={loadError} />}

      {packs === null ? (
        <p className="loading">{pl.common.loading}</p>
      ) : packs.length === 0 ? (
        <div className="empty-state">
          <p className="empty-title">{pl.library.empty}</p>
          <p>{pl.library.emptyHint}</p>
        </div>
      ) : (
        <ul className="pack-list">
          {packs.map((p) => {
            const studyable = mastery(p.items, progress[p.id]);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className="card pack-card"
                  onClick={() => onOpenPack(p.id)}
                  aria-label={pl.library.open(p.title)}
                >
                  <h2 className="pack-card-title">{p.title}</h2>
                  <p className="pack-card-meta">
                    {[p.course, pl.common.questions(p.items.length), pl.common.sections(p.sectionCount), pl.common.version(p.version)]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <ProgressBar mastery={studyable} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
