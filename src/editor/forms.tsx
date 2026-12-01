// Forms for pack settings, sections (with notes), exam settings and the pack's own symbols.
import { useEffect, useRef, useState } from "react";
import { Markdown } from "../components/Markdown";
import { pl } from "../i18n/pl";
import { draftReadNote, draftWriteNote, packFileUrl } from "../lib/api";
import type { ExamSettings, ItemType, Pack, PackMeta, PackSymbol, Section } from "../lib/types";
import { CheckField, Field, ImageField, MarkdownField, NumberField, TextField, pickImage, prune } from "./fields";
import { DEFAULT_EXAM, ID_PATTERN, ITEM_TYPES, PWR_GRADING, renameSection } from "./model";

const t = pl.editor;

export interface DraftCtx {
  key: string;
  dir: string;
  pack: Pack;
  update: (fn: (p: Pack) => Pack) => void;
}

// ------------------------------------------------------------------ pack settings

export function MetaForm({ ctx, originalId }: { ctx: DraftCtx; originalId: string }) {
  const m = ctx.pack.meta;
  const set = (patch: Partial<PackMeta>) => ctx.update((p) => ({ ...p, meta: prune({ ...p.meta, ...patch }) }));
  return (
    <section className="editor-form">
      <h2 className="display-md">{t.meta.title}</h2>
      <TextField
        label={t.meta.id}
        value={m.id}
        onChange={(id) => set({ id })}
        hint={m.id !== originalId ? t.meta.idWarning : pl.editor.newIdHint}
        invalid={!ID_PATTERN.test(m.id)}
      />
      <TextField label={t.meta.name} value={m.title} onChange={(title) => set({ title })} />
      <div className="field-row">
        <TextField label={t.meta.course} value={m.course} onChange={(course) => set({ course })} />
        <TextField label={t.meta.author} value={m.author} onChange={(author) => set({ author })} />
      </div>
      <MarkdownField label={t.meta.description} value={m.description} onChange={(description) => set({ description })} packDir={ctx.dir} rows={3} />
      <TextField label={t.meta.source} value={m.source} onChange={(source) => set({ source })} />
      <ImageField label={t.meta.cover} value={m.cover} onChange={(cover) => set({ cover })} draftKey={ctx.key} packDir={ctx.dir} />
      <p className="field-hint">
        {t.meta.version}: <strong>{m.version}</strong> · {t.meta.versionHint}
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ section + notes

const NOTE_SAVE_MS = 600;

function NotesEditor({ ctx, path }: { ctx: DraftCtx; path: string }) {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;
    draftReadNote(ctx.key, path)
      .then((s) => !cancelled && setText(s))
      .catch(() => !cancelled && setText(""));
    return () => {
      cancelled = true;
    };
  }, [ctx.key, path]);

  function change(next: string) {
    setText(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      draftWriteNote(ctx.key, path, next)
        // Saving pack.json re-validates, so a note that now exists stops being "missing".
        .then(() => ctx.update((p) => ({ ...p })))
        .catch((e) => console.error("note save failed", e));
    }, NOTE_SAVE_MS);
  }

  async function insertImage() {
    const rel = await pickImage(ctx.key).catch(() => null);
    if (!rel || text === null) return;
    const area = areaRef.current;
    const at = area?.selectionStart ?? text.length;
    // Note images are referenced from the pack root, like in pack.json.
    const snippet = `![](${rel})`;
    change(text.slice(0, at) + snippet + text.slice(at));
  }

  if (text === null) return <p className="muted">{pl.common.loading}</p>;
  return (
    <Field label={`${t.section.notes} (${path})`} hint={t.section.notesHint}>
      {(id) => (
        <div className="md-field md-field-notes">
          <textarea id={id} ref={areaRef} className="input md-input" rows={18} value={text} onChange={(e) => change(e.target.value)} />
          <div className="md-preview">
            <Markdown source={text} packDir={ctx.dir} />
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void insertImage()}>
            {t.section.insertImage}
          </button>
        </div>
      )}
    </Field>
  );
}

export function SectionForm({ ctx, index, onDeleted }: { ctx: DraftCtx; index: number; onDeleted: () => void }) {
  const s = ctx.pack.sections[index];
  const items = ctx.pack.items.filter((i) => i.section === s.id);
  const groups = [...new Set(ctx.pack.sections.map((x) => x.group).filter(Boolean))] as string[];
  const [idDraft, setIdDraft] = useState(s.id);
  const [confirm, setConfirm] = useState(false);

  const set = (patch: Partial<Section>) =>
    ctx.update((p) => ({ ...p, sections: p.sections.map((x, i) => (i === index ? prune({ ...x, ...patch }) : x)) }));

  function commitId(v: string) {
    setIdDraft(v);
    const taken = ctx.pack.sections.some((x, i) => i !== index && x.id === v);
    if (ID_PATTERN.test(v) && !taken) ctx.update((p) => renameSection(p, index, v));
  }

  return (
    <section className="editor-form" key={index}>
      <div className="editor-form-head">
        <h2 className="display-md">{t.section.title}</h2>
        <div className="topbar-spacer" />
        {confirm ? (
          <span className="confirm-inline">
            {t.section.confirmDelete(items.length)}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                ctx.update((p) => ({
                  ...p,
                  sections: p.sections.filter((_, i) => i !== index),
                  items: p.items.filter((it) => it.section !== s.id),
                }));
                onDeleted();
              }}
            >
              {t.yes}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>
              {t.no}
            </button>
          </span>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(true)}>
            {t.section.delete}
          </button>
        )}
      </div>
      <div className="field-row">
        <TextField label={t.section.id} value={idDraft} onChange={commitId} invalid={!ID_PATTERN.test(idDraft)} />
        <TextField label={t.section.name} value={s.title} onChange={(title) => set({ title })} />
      </div>
      <div className="field-row">
        <Field label={t.section.group} hint={t.section.groupHint}>
          {(id) => (
            <>
              <input id={id} className="input" list={`${id}-groups`} value={s.group ?? ""} onChange={(e) => set({ group: e.target.value })} />
              <datalist id={`${id}-groups`}>
                {groups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label={t.section.color}>
          {(id) => (
            <div className="color-field">
              <input id={id} type="color" value={s.color ?? "#b8482f"} onChange={(e) => set({ color: e.target.value })} />
              {s.color ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ color: undefined })}>
                  {t.section.noColor}
                </button>
              ) : (
                <span className="muted">{t.section.noColor}</span>
              )}
            </div>
          )}
        </Field>
      </div>
      {s.notes ? (
        <NotesEditor ctx={ctx} path={s.notes} />
      ) : (
        <button type="button" className="btn btn-outline" onClick={() => set({ notes: `notes/${s.id}.md` })}>
          + {t.section.createNotes}
        </button>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ exam settings

export function ExamForm({ ctx }: { ctx: DraftCtx }) {
  const exam = ctx.pack.exam;
  const setExam = (next: ExamSettings | undefined) => ctx.update((p) => prune({ ...p, exam: next }));
  const set = (patch: Partial<ExamSettings>) => exam && setExam(prune({ ...exam, ...patch }));
  const types = exam?.types ?? [];
  const weights = exam?.sectionWeights ?? {};

  return (
    <section className="editor-form">
      <h2 className="display-md">{t.exam.title}</h2>
      <CheckField label={t.exam.enabled} checked={!!exam} onChange={(on) => setExam(on ? DEFAULT_EXAM : undefined)} />
      {!exam ? (
        <p className="field-hint">{t.exam.disabledHint}</p>
      ) : (
        <>
          <div className="field-row">
            <NumberField label={t.exam.questions} value={exam.questions} onChange={(v) => set({ questions: Math.max(1, Math.round(v ?? 1)) })} />
            <NumberField label={t.exam.time} value={exam.timeMinutes} onChange={(v) => set({ timeMinutes: Math.max(1, Math.round(v ?? 1)) })} />
          </div>
          <div className="field">
            <span className="field-label">{t.exam.types}</span>
            <div className="chip-set">
              {ITEM_TYPES.map((ty) => (
                <label key={ty} className="check-field">
                  <input
                    type="checkbox"
                    checked={types.includes(ty)}
                    onChange={(e) => set({ types: e.target.checked ? [...types, ty] : types.filter((x) => x !== ty) as ItemType[] })}
                  />
                  {t.types[ty]}
                </label>
              ))}
            </div>
            <p className="field-hint">{t.exam.typesDefault}</p>
          </div>
          <div className="field">
            <span className="field-label">{t.exam.weights}</span>
            <div className="weights">
              {ctx.pack.sections.map((s) => (
                <label key={s.id} className="weight-row">
                  <span>{s.title}</span>
                  <input
                    className="input input-number"
                    inputMode="decimal"
                    value={weights[s.id] ?? ""}
                    onChange={(e) => {
                      const v = Number(e.target.value.replace(",", "."));
                      const next = { ...weights };
                      if (e.target.value.trim() === "" || !(v > 0)) delete next[s.id];
                      else next[s.id] = v;
                      set({ sectionWeights: Object.keys(next).length ? next : undefined });
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="field">
            <div className="editor-form-head">
              <span className="field-label">{t.exam.grading}</span>
              <div className="topbar-spacer" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ grading: PWR_GRADING })}>
                {t.exam.pwr}
              </button>
            </div>
            <table className="grading-table">
              <thead>
                <tr>
                  <th>{t.exam.minPercent}</th>
                  <th>{t.exam.grade}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {exam.grading.map((g, i) => (
                  <tr key={i}>
                    <td>
                      <input
                        className="input input-number"
                        inputMode="decimal"
                        value={g.minPercent}
                        onChange={(e) =>
                          set({ grading: exam.grading.map((x, j) => (j === i ? { ...x, minPercent: Number(e.target.value.replace(",", ".")) || 0 } : x)) })
                        }
                      />
                    </td>
                    <td>
                      <input
                        className="input"
                        value={g.grade}
                        onChange={(e) => set({ grading: exam.grading.map((x, j) => (j === i ? { ...x, grade: e.target.value } : x)) })}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        aria-label={t.fields.remove}
                        disabled={exam.grading.length <= 1}
                        onClick={() => set({ grading: exam.grading.filter((_, j) => j !== i) })}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => set({ grading: [...exam.grading, { minPercent: 100, grade: "" }] })}
            >
              + {t.exam.addThreshold}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ own symbols

export function SymbolsForm({ ctx }: { ctx: DraftCtx }) {
  const symbols = ctx.pack.symbols ?? {};
  const entries = Object.entries(symbols);
  const setAll = (next: [string, PackSymbol][]) =>
    ctx.update((p) => prune({ ...p, symbols: next.length ? Object.fromEntries(next) : undefined }));

  async function add() {
    const image = await pickImage(ctx.key).catch(() => null);
    if (!image) return;
    let n = entries.length + 1;
    while (symbols[`symbol_${n}`]) n++;
    setAll([...entries, [`symbol_${n}`, { label: "", image }]]);
  }

  return (
    <section className="editor-form">
      <h2 className="display-md">{t.symbols.title}</h2>
      <p className="field-hint">{t.symbols.hint}</p>
      {entries.length === 0 && <p className="muted">{t.symbols.none}</p>}
      <ul className="symbol-rows">
        {entries.map(([id, sym], i) => (
          <li key={i} className="symbol-row">
            <img src={packFileUrl(ctx.dir, sym.image)} alt="" />
            <TextField
              label={t.symbols.id}
              value={id}
              invalid={!/^[a-z0-9_]+$/.test(id)}
              onChange={(v) => setAll(entries.map((e, j) => (j === i ? [v, e[1]] : e)))}
            />
            <TextField label={t.symbols.label} value={sym.label} onChange={(label) => setAll(entries.map((e, j) => (j === i ? [e[0], { ...e[1], label }] : e)))} />
            <button type="button" className="icon-btn icon-btn-sm" aria-label={t.fields.remove} onClick={() => setAll(entries.filter((_, j) => j !== i))}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => void add()}>
        + {t.symbols.add}
      </button>
    </section>
  );
}
