import { useEffect, useState } from "react";
import { pl } from "../i18n/pl";
import { deletePack } from "../lib/api";

const t = pl.pack.delete;

/** Confirms removing an installed pack from this computer, optionally with its learning progress. */
export function DeletePackDialog({ packId, title, onCancel, onDeleted }: {
  packId: string;
  title: string;
  onCancel: () => void;
  onDeleted: (forgotProgress: boolean) => void;
}) {
  const [forget, setForget] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  async function confirm() {
    setBusy(true);
    setFailed(false);
    try {
      await deletePack(packId, forget);
      onDeleted(forget);
    } catch (e) {
      console.error("delete_pack failed", e);
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t.title}>
      <div className="modal">
        <h2 className="display-md">{t.title}</h2>
        <p className="modal-lead">{t.lead(title)}</p>
        <p className="muted">{t.scope}</p>
        <label className="check-field">
          <input type="checkbox" checked={forget} disabled={busy} onChange={(e) => setForget(e.target.checked)} />
          {t.forget}
        </label>
        <p className="muted">{forget ? t.keeps : `${t.keepsProgress} ${t.keeps}`}</p>
        {failed && <p className="input-error">{t.failed}</p>}
        <div className="btn-row btn-row-end">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}>
            {t.cancel}
          </button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void confirm()} autoFocus>
            {busy ? t.busy : t.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
