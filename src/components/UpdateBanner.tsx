import { useEffect, useState } from "react";
import { pl } from "../i18n/pl";
import { onUpdateProgress, updateCheck, updateInstall, type UpdateInfo } from "../lib/api";

type Phase = { name: "idle" } | { name: "downloading"; pct: number | null } | { name: "installing" } | { name: "failed" };

/** Offers a newer app version from GitHub Releases. Checks once, a moment after start. */
export function UpdateBanner() {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [phase, setPhase] = useState<Phase>({ name: "idle" });

  useEffect(() => {
    // Wait a bit so the check does not compete with loading the library.
    const t = window.setTimeout(() => {
      updateCheck()
        .then(setInfo)
        .catch((e) => console.warn("update check failed", e));
    }, 4000);
    return () => window.clearTimeout(t);
  }, []);

  if (!info) return null;

  const install = async () => {
    setPhase({ name: "downloading", pct: null });
    const stop = await onUpdateProgress((p) => {
      const pct = p.total ? Math.min(100, Math.round((p.received / p.total) * 100)) : null;
      setPhase(pct === 100 ? { name: "installing" } : { name: "downloading", pct });
    });
    try {
      await updateInstall(); // restarts the app on success
      setPhase({ name: "installing" });
    } catch (e) {
      console.error("update install failed", e);
      setPhase({ name: "failed" });
    } finally {
      stop();
    }
  };

  return (
    <aside className="update-banner" aria-label={pl.update.label} aria-live="polite">
      <p className="update-title">{pl.update.available(info.version)}</p>
      {phase.name === "idle" && (
        <>
          <p className="update-sub">{pl.update.current(info.current)}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void install()}>
              {pl.update.install}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInfo(null)}>
              {pl.update.later}
            </button>
          </div>
        </>
      )}
      {phase.name === "downloading" && (
        <>
          <p className="update-sub">{pl.update.downloading(phase.pct)}</p>
          <div className="track" aria-hidden="true">
            <div className="track-fill" style={{ width: `${phase.pct ?? 5}%` }} />
          </div>
        </>
      )}
      {phase.name === "installing" && <p className="update-sub">{pl.update.restarting}</p>}
      {phase.name === "failed" && (
        <>
          <p className="update-sub update-error">{pl.update.failed}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInfo(null)}>
              {pl.common.close}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
