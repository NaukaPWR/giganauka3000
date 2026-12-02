import { save } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ErrorBox } from "../components/ErrorBox";
import { pl } from "../i18n/pl";
import { catalogCanPublish, catalogPublish, exportDraft, getDraft, saveDraft, type Bump } from "../lib/api";
import { describeError, issueMessage, type ErrorView } from "../lib/errors";
import type { CatalogError, Issue, ItemType, Pack } from "../lib/types";
import { prune } from "./fields";
import { ExamForm, MetaForm, SectionForm, SymbolsForm, type DraftCtx } from "./forms";
import { ItemForm } from "./ItemForm";
import { ITEM_TYPES, issueTarget, itemLabel, newItem, nextSectionId, type Selection } from "./model";

const t = pl.editor;
const SAVE_DELAY_MS = 500;

type SaveState = "idle" | "saving" | "saved" | "error";

function bumped(version: string, bump: Bump): string {
  const [a, b, c] = version.split(".").map(Number);
  if ([a, b, c].some((n) => Number.isNaN(n))) return "0.1.0";
  if (bump === "patch") return `${a}.${b}.${c + 1}`;
  if (bump === "minor") return `${a}.${b + 1}.0`;
  if (bump === "major") return `${a + 1}.0.0`;
  return version;
}

function ExportDialog({ draftKey, pack, issues, onClose, onInstalled }: {
  draftKey: string;
  pack: Pack;
  issues: Issue[];
  onClose: () => void;
  onInstalled: () => void;
}) {
  const [bump, setBump] = useState<Bump>("patch");
  const [install, setInstall] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ file: string; installed: boolean } | null>(null);
  const [error, setError] = useState<ErrorView | null>(null);
  const [canPublish, setCanPublish] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [publishMsg, setPublishMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const d = t.exportDialog;
  const v = pack.meta.version;

  useEffect(() => {
    void catalogCanPublish().then(setCanPublish);
  }, []);

  async function publish() {
    setConfirmPublish(false);
    setPublishMsg(null);
    setBusy(true);
    try {
      const entry = await catalogPublish(draftKey, bump, install);
      setPublishMsg({ ok: true, text: d.published(entry.version) });
      if (install) onInstalled();
    } catch (e) {
      const err = e as CatalogError;
      if (err?.code === "versionExists") setPublishMsg({ ok: false, text: d.versionExists(err.version) });
      else if (err?.code === "publish") {
        setPublishMsg({ ok: false, text: `${d.publishStep(err.step)} ${d.publishRetry}` });
        setBump("none");
      } else setPublishMsg({ ok: false, text: describeError(e).message || d.failed });
    } finally {
      setBusy(false);
    }
  }

  async function go() {
    setError(null);
    const next = bumped(v, bump);
    const dest = await save({ title: d.saveDialog, defaultPath: `${pack.meta.id}-${next}.gnpack`, filters: [{ name: pl.library.dialogFilter, extensions: ["gnpack"] }] });
    if (!dest) return;
    setBusy(true);
    try {
      const r = await exportDraft(draftKey, dest, bump, install);
      setDone({ file: dest.split(/[\\/]/).pop() ?? dest, installed: r.installed });
      // The version is bumped now; publishing right after must not bump it again.
      setBump("none");
      if (r.installed) onInstalled();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={d.title}>
      <div className="modal">
        <h2 className="display-md">{d.title}</h2>
        {issues.length > 0 ? (
          <p className="input-error">{d.blocked}</p>
        ) : done ? (
          <div className="notice" role="status">
            {d.done(done.file)} {done.installed && d.installed}
          </div>
        ) : (
          <>
            <fieldset className="radio-set">
              <legend className="field-label">{d.version}</legend>
              {(["patch", "minor", "major", "none"] as Bump[]).map((b) => (
                <label key={b} className="check-field">
                  <input type="radio" name="bump" checked={bump === b} onChange={() => setBump(b)} />
                  {d[b](bumped(v, b))}
                </label>
              ))}
            </fieldset>
            <label className="check-field">
              <input type="checkbox" checked={install} onChange={(e) => setInstall(e.target.checked)} />
              {d.install}
            </label>
            {error && <ErrorBox title={d.failed} error={error} />}
          </>
        )}
        {canPublish && issues.length === 0 && (
          <div className="publish-box">
            <p className="field-label">{d.publishTitle}</p>
            <p className="field-hint">{d.publishHint}</p>
            {publishMsg && <p className={publishMsg.ok ? "notice" : "input-error"}>{publishMsg.text}</p>}
            {confirmPublish ? (
              <div className="confirm-inline">
                {d.confirmPublish(pack.meta.title, bumped(v, bump))}
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void publish()}>
                  {d.confirmYes}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmPublish(false)}>
                  {d.confirmNo}
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-outline" onClick={() => setConfirmPublish(true)} disabled={busy}>
                {busy ? d.publishing : d.publish}
              </button>
            )}
          </div>
        )}
        <div className="btn-row btn-row-end">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {d.close}
          </button>
          {issues.length === 0 && !done && (
            <button type="button" className="btn btn-primary" onClick={() => void go()} disabled={busy} autoFocus>
              {d.go}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function DraftEditor({ draftKey, onLibraryChanged }: { draftKey: string; onLibraryChanged: () => void }) {
  const [dir, setDir] = useState("");
  const [pack, setPack] = useState<Pack | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loadError, setLoadError] = useState<ErrorView | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [selection, setSelection] = useState<Selection>({ kind: "meta" });
  const [showProblems, setShowProblems] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [originalIds, setOriginalIds] = useState<ReadonlySet<string>>(new Set());
  const [originalId, setOriginalId] = useState("");
  const pending = useRef<Pack | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    getDraft(draftKey)
      .then((d) => {
        setDir(d.dir);
        setPack(d.pack);
        setIssues(d.issues);
        setOriginalIds(new Set(d.pack.items.map((i) => i.id)));
        setOriginalId(d.pack.meta.id);
      })
      .catch((e) => setLoadError(describeError(e)));
  }, [draftKey]);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setSaveState("saving");
    saveDraft(draftKey, p)
      .then((found) => {
        setIssues(found);
        setSaveState(pending.current ? "saving" : "saved");
      })
      .catch((e) => {
        console.error("save_draft failed", e);
        setSaveState("error");
      });
  }, [draftKey]);

  // A newly selected form starts at its top.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [selection]);

  // Save what is pending when leaving the editor.
  useEffect(() => () => flush(), [flush]);

  const update = useCallback(
    (fn: (p: Pack) => Pack) => {
      setPack((prev) => {
        if (!prev) return prev;
        const next = prune(fn(prev));
        pending.current = next;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
        setSaveState("saving");
        return next;
      });
    },
    [flush],
  );

  const issuesByItem = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of issues) {
      const target = issueTarget(i.at);
      const k = target ? `${target.kind}:${"index" in target ? target.index : ""}` : "other";
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [issues]);

  if (loadError) return <main className="screen"><ErrorBox title={t.loadFailed} error={loadError} /></main>;
  if (!pack) return <p className="loading">{pl.common.loading}</p>;

  const ctx: DraftCtx = { key: draftKey, dir, pack, update };
  const isSel = (s: Selection) =>
    s.kind === selection.kind && (!("index" in s) || ("index" in selection && selection.index === s.index));
  const badge = (k: string) => {
    const n = issuesByItem.get(k);
    return n ? <span className="tree-badge">{n}</span> : null;
  };

  function addItem(sectionId: string, type: ItemType) {
    const taken = new Set(pack!.items.map((i) => i.id));
    const item = newItem(type, sectionId, taken);
    // Insert after the last item of the section so the tree stays grouped.
    const lastIdx = pack!.items.map((i) => i.section).lastIndexOf(sectionId);
    const at = lastIdx < 0 ? pack!.items.length : lastIdx + 1;
    update((p) => ({ ...p, items: [...p.items.slice(0, at), item, ...p.items.slice(at)] }));
    setSelection({ kind: "item", index: at });
    setAddingTo(null);
  }

  function addSection() {
    const id = nextSectionId(new Set(pack!.sections.map((s) => s.id)));
    update((p) => ({ ...p, sections: [...p.sections, { id, title: id.replace("dzial-", "Dział ") }] }));
    setSelection({ kind: "section", index: pack!.sections.length });
  }

  let form;
  switch (selection.kind) {
    case "meta":
      form = <MetaForm ctx={ctx} originalId={originalId} />;
      break;
    case "exam":
      form = <ExamForm ctx={ctx} />;
      break;
    case "symbols":
      form = <SymbolsForm ctx={ctx} />;
      break;
    case "section":
      form = pack.sections[selection.index] ? (
        <SectionForm key={`s${selection.index}`} ctx={ctx} index={selection.index} onDeleted={() => setSelection({ kind: "meta" })} />
      ) : null;
      break;
    case "item":
      form = pack.items[selection.index] ? (
        <ItemForm
          key={`i${selection.index}-${pack.items[selection.index].type}`}
          ctx={ctx}
          index={selection.index}
          originalIds={originalIds}
          onSelect={(i) => setSelection(i === null ? { kind: "meta" } : { kind: "item", index: i })}
        />
      ) : null;
      break;
  }

  return (
    <main className="editor">
      <header className="editor-bar">
        <h1 className="editor-title">{pack.meta.title || pack.meta.id}</h1>
        <span className={`save-state save-${saveState}`}>
          {saveState === "saving" ? t.saving : saveState === "error" ? t.saveFailed : saveState === "saved" ? t.saved : ""}
        </span>
        <div className="topbar-spacer" />
        <button
          type="button"
          className={issues.length ? "btn btn-outline btn-sm problems-btn has-problems" : "btn btn-outline btn-sm problems-btn"}
          onClick={() => setShowProblems(!showProblems)}
          aria-expanded={showProblems}
        >
          {t.problems(issues.length)}
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => {
            flush();
            setExporting(true);
          }}
        >
          {t.export}
        </button>
      </header>

      {showProblems && issues.length > 0 && (
        <div className="problems">
          <p className="feedback-label">{t.problemsTitle}</p>
          <ul>
            {issues.map((i, n) => {
              const target = issueTarget(i.at);
              return (
                <li key={n}>
                  {target ? (
                    <button type="button" className="link-btn" onClick={() => setSelection(target)}>
                      {issueMessage(i)}
                    </button>
                  ) : (
                    issueMessage(i)
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="editor-body">
        <nav className="editor-tree" aria-label={t.tree.sections}>
          {(["meta", "exam", "symbols"] as const).map((k) => (
            <button key={k} type="button" className="tree-link" aria-current={isSel({ kind: k }) ? "page" : undefined} onClick={() => setSelection({ kind: k })}>
              {t.tree[k]}
              {badge(`${k}:`)}
            </button>
          ))}
          <div className="tree-title">{t.tree.sections}</div>
          {pack.sections.map((s, si) => (
            <div key={si} className="tree-section">
              <button
                type="button"
                className="tree-link tree-section-link"
                aria-current={isSel({ kind: "section", index: si }) ? "page" : undefined}
                onClick={() => setSelection({ kind: "section", index: si })}
              >
                {s.color && <span className="group-dot" style={{ background: s.color }} />}
                {s.title || s.id}
                {badge(`section:${si}`)}
              </button>
              {pack.items.map((it, ii) =>
                it.section === s.id ? (
                  <button
                    key={ii}
                    type="button"
                    className="tree-link tree-item"
                    aria-current={isSel({ kind: "item", index: ii }) ? "page" : undefined}
                    onClick={() => setSelection({ kind: "item", index: ii })}
                  >
                    <span className="tree-type">{t.types[it.type]}</span>
                    <span className="tree-text">{itemLabel(it) || t.tree.untitled}</span>
                    {badge(`item:${ii}`)}
                  </button>
                ) : null,
              )}
              {addingTo === s.id ? (
                <div className="type-picker" role="group" aria-label={t.item.newTypeTitle}>
                  {ITEM_TYPES.map((ty) => (
                    <button key={ty} type="button" className="chip-btn" onClick={() => addItem(s.id, ty)}>
                      {t.types[ty]}
                    </button>
                  ))}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingTo(null)}>
                    {t.cancel}
                  </button>
                </div>
              ) : (
                <button type="button" className="tree-add" onClick={() => setAddingTo(s.id)}>
                  + {t.tree.addItem}
                </button>
              )}
            </div>
          ))}
          <button type="button" className="btn btn-outline btn-sm" onClick={addSection}>
            + {t.tree.addSection}
          </button>
        </nav>
        <div className="editor-main">{form}</div>
      </div>

      {exporting && (
        <ExportDialog
          draftKey={draftKey}
          pack={pack}
          issues={issues}
          onClose={() => {
            setExporting(false);
            // The export may have bumped the version: reload pack.json.
            getDraft(draftKey).then((d) => {
              setPack(d.pack);
              setIssues(d.issues);
            });
          }}
          onInstalled={onLibraryChanged}
        />
      )}
    </main>
  );
}
