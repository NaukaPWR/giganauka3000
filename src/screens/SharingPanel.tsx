import { useEffect, useState } from "react";
import { pl } from "../i18n/pl";
import { socialPreview, socialSetName, socialSetSharing, socialSettings } from "../lib/api";
import type { AuthError, SocialSettings } from "../lib/types";

const t = pl.friends;

/** "Twoje udostępnianie": opt-in switch, display name and the exact file that would be shared. */
export function SharingPanel() {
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

  async function toggle(on: boolean) {
    await socialSetSharing(on).catch(() => setError(t.errors.storage));
    await load();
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
    </section>
  );
}
