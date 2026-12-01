import { useEffect, useState } from "react";
import { pl } from "../i18n/pl";
import { socialDeleteMine, socialPreview, socialSetName, socialSetSharing, socialSettings, socialSync } from "../lib/api";
import type { AuthError, FriendsData, SocialSettings } from "../lib/types";

const t = pl.friends;

function errorOf(e: unknown): string {
  const code = (e as AuthError | undefined)?.code;
  return (code && t.errors[code]) || t.errors.gitHub;
}

function timeLabel(ms: number): string {
  return new Date(ms).toLocaleString("pl-PL", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

/** "Twoje udostępnianie": opt-in switch, display name, the exact file shared, sending and deleting. */
export function SharingPanel({ data, onData }: { data: FriendsData | null; onData: (d: FriendsData) => void }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [settings, setSettings] = useState<SocialSettings | null>(null);
  const [name, setName] = useState("");
  const [nameSaved, setNameSaved] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    socialSettings()
      .then((s) => {
        setSettings(s);
        setName(s.displayName ?? "");
      })
      .catch(() => setError(t.errors.storage));

  useEffect(() => {
    void load();
  }, []);

  async function sendNow() {
    setBusy(true);
    setError(null);
    try {
      const d = await socialSync("manual");
      onData(d);
      if (d.error) setError(errorOf(d.error));
      else if (d.offline) setError(t.offline);
    } catch (e) {
      setError(errorOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(on: boolean) {
    setInfo(null);
    await socialSetSharing(on).catch(() => setError(t.errors.storage));
    await load();
    if (on) await sendNow();
  }

  async function deleteMine() {
    setConfirm(false);
    setBusy(true);
    setError(null);
    try {
      onData(await socialDeleteMine());
      setInfo(t.sharing.deleted);
      await load();
    } catch (e) {
      setError(errorOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveName() {
    await socialSetName(name).catch(() => setError(t.errors.storage));
    await load();
    setNameSaved(true);
    window.setTimeout(() => setNameSaved(false), 2000);
    if (preview !== null) await showPreview();
  }

  async function showPreview() {
    setError(null);
    try {
      setPreview(JSON.stringify(await socialPreview(), null, 2));
    } catch (e) {
      const code = (e as AuthError | undefined)?.code;
      setError((code && t.errors[code]) || t.errors.storage);
    }
  }

  if (!settings) return null;
  const fallback = settings.githubName || settings.githubLogin || "";
  const s = t.sharing;

  return (
    <section className="card-panel">
      <h2 className="display-md">{s.title}</h2>
      <label className="check-field share-toggle">
        <input type="checkbox" checked={settings.shareEnabled} onChange={(e) => void toggle(e.target.checked)} />
        {s.toggle}
      </label>
      <p className="field-hint">{settings.shareEnabled ? s.on : s.off}</p>
      {settings.shareEnabled && (
        <div className="btn-row share-status">
          <span className="muted">{data?.publishedAt ? s.sentAt(timeLabel(data.publishedAt)) : s.notSentYet}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void sendNow()} disabled={busy}>
            {busy ? s.sending : s.sendNow}
          </button>
        </div>
      )}
      {info && <p className="notice">{info}</p>}

      <div className="field">
        <label className="field-label" htmlFor="share-name">
          {s.name}
        </label>
        <div className="share-name-row">
          <input
            id="share-name"
            className="input"
            value={name}
            maxLength={40}
            placeholder={s.namePlaceholder(fallback)}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void saveName()}>
            {nameSaved ? s.nameSaved : s.saveName}
          </button>
        </div>
      </div>

      {error && <p className="input-error">{error}</p>}

      <div className="btn-row">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => (preview === null ? void showPreview() : setPreview(null))}>
          {preview === null ? s.preview : s.hidePreview}
        </button>
      </div>
      {preview !== null && (
        <>
          <p className="field-hint">{s.previewHint}</p>
          <pre className="json-preview">{preview}</pre>
        </>
      )}

      {confirm ? (
        <div className="confirm-inline">
          {s.confirmDelete}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void deleteMine()}>
            {s.deleteYes}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>
            {s.deleteNo}
          </button>
        </div>
      ) : (
        <div className="btn-row">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(true)} disabled={busy}>
            {s.deleteMine}
          </button>
        </div>
      )}
    </section>
  );
}
