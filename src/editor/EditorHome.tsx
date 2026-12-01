import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { ErrorBox } from "../components/ErrorBox";
import { PlusIcon } from "../components/Icons";
import { pl } from "../i18n/pl";
import { createDraft, deleteDraft, draftFromFile, draftFromPack, listDrafts } from "../lib/api";
import { describeError, type ErrorView } from "../lib/errors";
import { relativeDay } from "../lib/exam";
import type { DraftSummary, PackSummary } from "../lib/types";
import { ID_PATTERN } from "./model";

const t = pl.editor;

type Panel = null | "new" | "copy";

export function EditorHome({ packs, onOpen }: { packs: PackSummary[]; onOpen: (key: string) => void }) {
  const [drafts, setDrafts] = useState<DraftSummary[] | null>(null);
  const [error, setError] = useState<ErrorView | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [id, setId] = useState("");
  const [title, setTitle] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);

  const refresh = () =>
    listDrafts()
      .then(setDrafts)
      .catch((e) => setError(describeError(e)));
  useEffect(() => {
    void refresh();
  }, []);

  async function run(action: () => Promise<string>) {
    setError(null);
    try {
      onOpen(await action());
    } catch (e) {
      setError(describeError(e));
    }
  }

  async function openFile() {
    const path = await open({ title: t.openDialog, multiple: false, directory: false, filters: [{ name: pl.library.dialogFilter, extensions: ["gnpack"] }] });
    if (path && !Array.isArray(path)) await run(() => draftFromFile(path));
  }

  return (
    <main className="screen screen-wide">
      <section className="hero">
        <div className="hero-main">
          <h1 className="display-xl">{t.title}</h1>
          <p className="hero-lead">{t.intro}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={() => setPanel(panel === "new" ? null : "new")}>
              <PlusIcon /> {t.newPack}
            </button>
            <button type="button" className="btn btn-outline" onClick={() => setPanel(panel === "copy" ? null : "copy")} disabled={!packs.length}>
              {t.copyPack}
            </button>
            <button type="button" className="btn btn-outline" onClick={() => void openFile()}>
              {t.openFile}
            </button>
          </div>
        </div>
      </section>

      {error && <ErrorBox title={t.loadFailed} error={error} onClose={() => setError(null)} />}

      {panel === "new" && (
        <form
          className="card-panel"
          onSubmit={(e) => {
            e.preventDefault();
            if (ID_PATTERN.test(id) && title.trim()) void run(() => createDraft(id, title.trim()));
          }}
        >
          <div className="field-row">
            <label className="field">
              <span className="field-label">{t.newId}</span>
              <input className={id && !ID_PATTERN.test(id) ? "input invalid" : "input"} value={id} onChange={(e) => setId(e.target.value.toLowerCase())} autoFocus />
              <span className="field-hint">{t.newIdHint}</span>
            </label>
            <label className="field">
              <span className="field-label">{t.newTitle}</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
          </div>
          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={!ID_PATTERN.test(id) || !title.trim()}>
              {t.create}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setPanel(null)}>
              {t.cancel}
            </button>
          </div>
        </form>
      )}

      {panel === "copy" && (
        <div className="card-panel">
          <p className="field-label">{t.choosePack}</p>
          <div className="btn-row">
            {packs.map((p) => (
              <button key={p.id} type="button" className="btn btn-outline" onClick={() => void run(() => draftFromPack(p.id))}>
                {p.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <section className="block">
        <h2 className="display-lg">{t.drafts}</h2>
        {drafts === null ? (
          <p className="loading">{pl.common.loading}</p>
        ) : drafts.length === 0 ? (
          <p className="muted">{t.noDrafts}</p>
        ) : (
          <ul className="unit-grid">
            {drafts.map((d) => (
              <li key={d.key} className="unit-card">
                <div className="unit-head">
                  <div>
                    <h3 className="unit-title">{d.title || d.id}</h3>
                    <span className="unit-meta">{t.draftMeta(d.version, d.sections, d.items)}</span>
                  </div>
                  <span className="tag tag-neutral">{t.edited(relativeDay(d.updatedAt))}</span>
                </div>
                {confirm === d.key ? (
                  <div className="confirm-inline">
                    {t.confirmDelete(d.title || d.id)}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setConfirm(null);
                        deleteDraft(d.key)
                          .then(refresh)
                          .catch((e) => setError(describeError(e)));
                      }}
                    >
                      {t.yes}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>
                      {t.no}
                    </button>
                  </div>
                ) : (
                  <div className="unit-actions">
                    <button type="button" className="chip-btn chip-btn-accent" onClick={() => onOpen(d.key)}>
                      {t.open}
                    </button>
                    <button type="button" className="chip-btn" onClick={() => setConfirm(d.key)}>
                      {t.delete}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
