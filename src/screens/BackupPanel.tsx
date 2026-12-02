import { open, save } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { pl } from "../i18n/pl";
import { progressExport, progressImport } from "../lib/api";

const t = pl.stats.backup;

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Save / restore the learning progress as a `.gnpostep` file. */
export function BackupPanel({ onRestored }: { onRestored: () => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const errorText = (e: unknown) => t.errors[(e as { code?: string })?.code ?? "io"] ?? t.errors.io;

  async function saveCopy() {
    setMsg(null);
    const today = new Date().toISOString().slice(0, 10);
    const dest = await save({ title: t.saveDialog, defaultPath: `giganauka-postep-${today}.gnpostep`, filters: [{ name: t.filter, extensions: ["gnpostep"] }] });
    if (!dest) return;
    setBusy(true);
    try {
      await progressExport(dest);
      setMsg({ ok: true, text: t.saved(fileName(dest)) });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  async function pick() {
    setMsg(null);
    const src = await open({ title: t.openDialog, multiple: false, directory: false, filters: [{ name: t.filter, extensions: ["gnpostep"] }] });
    if (src && !Array.isArray(src)) setPending(src);
  }

  async function restore() {
    if (!pending) return;
    setBusy(true);
    try {
      const r = await progressImport(pending);
      setMsg({ ok: true, text: t.restored(fileName(r.savedAs)) });
      onRestored();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setPending(null);
      setBusy(false);
    }
  }

  return (
    <section className="block">
      <h2 className="display-lg">{t.title}</h2>
      <div className="card-panel">
        <p className="muted">{t.hint}</p>
        {msg && <p className={msg.ok ? "notice" : "input-error"}>{msg.text}</p>}
        {pending ? (
          <div className="confirm-inline">
            {t.confirm}
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void restore()} disabled={busy}>
              {t.yes}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPending(null)}>
              {t.no}
            </button>
          </div>
        ) : (
          <div className="btn-row">
            <button type="button" className="btn btn-outline" onClick={() => void saveCopy()} disabled={busy}>
              {t.save}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void pick()} disabled={busy}>
              {t.load}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
