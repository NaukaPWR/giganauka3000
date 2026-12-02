import { useEffect, useState } from "react";
import { ErrorBox } from "../components/ErrorBox";
import { pl } from "../i18n/pl";
import { catalogCanPublish, catalogDownload, catalogList, catalogWithdraw, onCatalogProgress } from "../lib/api";
import { describeError } from "../lib/errors";
import { catalogState, formatBytes } from "../lib/version";
import type { CatalogError, CatalogList, PackSummary } from "../lib/types";

const t = pl.catalog;

function errorText(e: unknown): string {
  const code = (e as CatalogError | undefined)?.code;
  return (code && t.errors[code]) || t.errors.gitHub;
}

/** "Paczki od roku": the NaukaPWR catalog with download / update, and withdrawing for catalog owners. */
export function CatalogPanel({ installed, onInstalled, onGoToLogin }: {
  installed: PackSummary[];
  onInstalled: () => void;
  onGoToLogin: () => void;
}) {
  const [list, setList] = useState<CatalogList | null>(null);
  const [error, setError] = useState<CatalogError | null>(null);
  const [busy, setBusy] = useState<{ id: string; pct: number } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; error: unknown } | null>(null);
  // Catalog owners (write access to giganauka-paczki) may withdraw packs; nobody else sees the button.
  const [canWithdraw, setCanWithdraw] = useState(false);
  const [withdraw, setWithdraw] = useState<{ id: string; busy: boolean; error: string | null } | null>(null);

  const load = () => {
    setError(null);
    catalogList()
      .then(setList)
      .catch((e: CatalogError) => setError(e));
  };

  useEffect(() => {
    load();
    catalogCanPublish()
      .then(setCanWithdraw)
      .catch(() => setCanWithdraw(false));
    let stop: (() => void) | undefined;
    onCatalogProgress((p) => setBusy((b) => (b && b.id === p.id ? { id: p.id, pct: Math.floor((p.received / Math.max(1, p.total)) * 100) } : b)))
      .then((fn) => (stop = fn))
      .catch(() => {});
    return () => stop?.();
  }, []);

  async function download(id: string, title: string) {
    setDone(null);
    setFailed(null);
    setBusy({ id, pct: 0 });
    try {
      await catalogDownload(id);
      setDone(t.done(title));
      onInstalled();
    } catch (e) {
      setFailed({ id, error: e });
    } finally {
      setBusy(null);
    }
  }

  async function confirmWithdraw(id: string, title: string) {
    setDone(null);
    setWithdraw({ id, busy: true, error: null });
    try {
      await catalogWithdraw(id);
      setWithdraw(null);
      setDone(t.withdraw.done(title));
      load();
    } catch (e) {
      const err = e as CatalogError;
      const text = err?.code === "publish" ? t.withdraw.failedStep(err.step) : errorText(e);
      setWithdraw({ id, busy: false, error: text });
    }
  }

  if (error?.code === "notLoggedIn") {
    return (
      <div className="card-panel">
        <p className="muted">{t.loginNeeded}</p>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={onGoToLogin}>
            {t.goToLogin}
          </button>
        </div>
      </div>
    );
  }
  if (error) return <p className="error-box">{errorText(error)}</p>;
  if (!list) return <p className="loading">{pl.common.loading}</p>;

  return (
    <>
      <p className="muted">{t.intro}</p>
      {list.offline && (
        <div className="notice notice-warn friends-stale">
          {t.offline(list.fetchedAt ? new Date(list.fetchedAt).toLocaleString("pl-PL", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "—")}
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
            {t.retry}
          </button>
        </div>
      )}
      {done && (
        <div className="notice" role="status">
          {done}
        </div>
      )}
      {list.packs.length === 0 ? (
        <p className="muted">{t.empty}</p>
      ) : (
        <ul className="unit-grid">
          {list.packs.map((p) => {
            const mine = installed.find((x) => x.id === p.id);
            const state = catalogState(p.version, mine?.version);
            const isBusy = busy?.id === p.id;
            return (
              <li key={p.id} className="unit-card catalog-card">
                <div className="unit-head">
                  <div>
                    <h3 className="unit-title">{p.title}</h3>
                    <span className="unit-meta">{[p.course, t.meta(p.version, formatBytes(p.size))].filter(Boolean).join(" · ")}</span>
                  </div>
                  {state === "installed" && <span className="tag tag-good">{t.installed}</span>}
                </div>
                {p.description && <p className="muted catalog-desc">{p.description}</p>}
                {isBusy && (
                  <div className="track track-xp" aria-hidden="true">
                    <div className="track-fill" style={{ width: `${busy.pct}%` }} />
                  </div>
                )}
                {state !== "installed" && (
                  <div className="unit-actions">
                    <button type="button" className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => void download(p.id, p.title)}>
                      {isBusy ? (busy.pct >= 100 ? t.verifying : t.downloading(busy.pct)) : state === "update" ? t.update(mine!.version, p.version) : t.download}
                    </button>
                  </div>
                )}
                {canWithdraw && withdraw?.id !== p.id && (
                  <div className="unit-actions">
                    <button type="button" className="btn btn-ghost btn-sm btn-quiet-danger" disabled={!!busy || !!withdraw?.busy} onClick={() => setWithdraw({ id: p.id, busy: false, error: null })}>
                      {t.withdraw.open}
                    </button>
                  </div>
                )}
                {withdraw?.id === p.id && (
                  <div className="catalog-withdraw" role="alertdialog" aria-label={t.withdraw.question(p.title)}>
                    <p className="question">{t.withdraw.question(p.title)}</p>
                    <p>{t.withdraw.detail}</p>
                    {withdraw.error && <p className="input-error">{withdraw.error}</p>}
                    <div className="btn-row">
                      <button type="button" className="btn btn-danger btn-sm" disabled={withdraw.busy} onClick={() => void confirmWithdraw(p.id, p.title)}>
                        {withdraw.busy ? t.withdraw.busy : t.withdraw.confirm}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={withdraw.busy} onClick={() => setWithdraw(null)}>
                        {t.withdraw.cancel}
                      </button>
                    </div>
                  </div>
                )}
                {failed?.id === p.id && (
                  <ErrorBox
                    title={errorText(failed.error)}
                    error={(failed.error as CatalogError)?.code === "pack" ? describeError((failed.error as { error: unknown }).error) : { message: "", details: [] }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
