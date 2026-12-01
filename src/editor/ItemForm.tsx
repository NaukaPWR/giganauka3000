// Question form: common fields, type-specific fields and a live preview using the real quiz components.
import { Component, useState, type ReactNode } from "react";
import { Markdown } from "../components/Markdown";
import { FillSchematicQuestion } from "../components/questions/FillSchematicQuestion";
import { FlashcardView } from "../components/questions/FlashcardView";
import { FormulaQuestion } from "../components/questions/FormulaQuestion";
import { HotspotQuestion } from "../components/questions/HotspotQuestion";
import { mathErrorMessage } from "../components/questions/mathMessages";
import { McqQuestion } from "../components/questions/McqQuestion";
import { NumericQuestion } from "../components/questions/NumericQuestion";
import { OpenQuestion } from "../components/questions/OpenQuestion";
import { OrderQuestion } from "../components/questions/OrderQuestion";
import { SketchQuestion } from "../components/questions/SketchQuestion";
import { pl } from "../i18n/pl";
import { packFileUrl } from "../lib/api";
import { gradeFormula } from "../lib/mathcheck";
import type { Item, Outcome, Pack } from "../lib/types";
import { CheckField, Field, ImageField, ListField, MarkdownField, NumberField, TextField, prune } from "./fields";
import type { DraftCtx } from "./forms";
import { ID_PATTERN, duplicateItem, moveItemInSection } from "./model";
import { RegionEditor, SlotEditor } from "./PictureEditors";

const t = pl.editor;
const f = t.fields;

/** A half-written question must not take the editor down with it. */
class PreviewBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean; key: string }> {
  state = { failed: false, key: this.props.resetKey };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps(props: { resetKey: string }, state: { key: string }) {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }
  render() {
    return this.state.failed ? <p className="muted">…</p> : this.props.children;
  }
}

function QuestionPreview({ item, pack, dir }: { item: Item; pack: Pack; dir: string }) {
  const [answered, setAnswered] = useState<Outcome | null>(null);
  const [round, setRound] = useState(0);
  const resetKey = `${JSON.stringify(item)}-${round}`;
  const props = { answered, onAnswer: (o: Outcome) => setAnswered(o) };
  return (
    <div className="editor-preview">
      <div className="editor-form-head">
        <span className="field-label">{t.item.preview}</span>
        <div className="topbar-spacer" />
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            setAnswered(null);
            setRound(round + 1);
          }}
        >
          {t.item.previewReset}
        </button>
      </div>
      <PreviewBoundary resetKey={resetKey}>
        <div className="question" key={resetKey}>
          {item.type === "flashcard" ? (
            <FlashcardView item={item} packDir={dir} onRate={() => {}} />
          ) : (
            <>
              {item.q && (
                <div className="question-text">
                  <Markdown source={item.q} packDir={dir} />
                </div>
              )}
              {item.image && item.type !== "hotspot" && item.type !== "fill_schematic" && (
                <img className="question-image" src={packFileUrl(dir, item.image)} alt="" />
              )}
              {item.type === "mcq" && <McqQuestion item={item} packDir={dir} {...props} />}
              {item.type === "order" && <OrderQuestion item={item} packDir={dir} {...props} />}
              {item.type === "open" && <OpenQuestion item={item} packDir={dir} {...props} />}
              {item.type === "formula" && <FormulaQuestion item={item} {...props} />}
              {item.type === "numeric" && <NumericQuestion item={item} {...props} />}
              {item.type === "hotspot" && item.image && <HotspotQuestion item={item} packDir={dir} {...props} />}
              {item.type === "fill_schematic" && item.image && <FillSchematicQuestion item={item} pack={pack} packDir={dir} {...props} />}
              {item.type === "sketch" && item.reference && <SketchQuestion item={item} packDir={dir} {...props} />}
              {answered && (
                <div className={`feedback feedback-${answered}`}>
                  <div className="feedback-body">
                    <p className="feedback-title">{answered === "good" ? pl.quiz.correct : answered === "almost" ? pl.quiz.almost : pl.quiz.wrong}</p>
                    {item.explain && <Markdown source={item.explain} packDir={dir} />}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </PreviewBoundary>
    </div>
  );
}

function FormulaFields({ item, set }: { item: Extract<Item, { type: "formula" }>; set: (patch: Partial<Item>) => void }) {
  const vars = Object.entries(item.variables ?? {});
  const check = item.answer.trim() ? gradeFormula(item.answer, item) : null;
  const setVars = (next: [string, [number, number]][]) => set({ variables: Object.fromEntries(next) } as Partial<Item>);
  return (
    <>
      <Field label={f.formulaAnswer}>
        {(id) => (
          <>
            <input id={id} className="input input-mono" value={item.answer} onChange={(e) => set({ answer: e.target.value } as Partial<Item>)} spellCheck={false} />
            {check?.kind === "graded" && check.correct && <p className="field-ok">{f.formulaOk}</p>}
            {check?.kind === "error" && <p className="input-error">{mathErrorMessage(check.error, Object.keys(item.variables ?? {}))}</p>}
            {check?.kind === "broken" && <p className="input-error">{pl.quiz.mathErrors.broken}</p>}
          </>
        )}
      </Field>
      <div className="field">
        <span className="field-label">{f.variables}</span>
        <table className="grading-table">
          <thead>
            <tr>
              <th>{f.variable}</th>
              <th>{f.min}</th>
              <th>{f.max}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {vars.map(([name, [lo, hi]], i) => (
              <tr key={i}>
                <td>
                  <input className="input input-mono" value={name} onChange={(e) => setVars(vars.map((v, j) => (j === i ? [e.target.value, v[1]] : v)))} />
                </td>
                <td>
                  <input
                    className="input input-number"
                    inputMode="decimal"
                    defaultValue={lo}
                    onChange={(e) => setVars(vars.map((v, j) => (j === i ? [v[0], [Number(e.target.value.replace(",", ".")) || 0, v[1][1]]] : v)))}
                  />
                </td>
                <td>
                  <input
                    className="input input-number"
                    inputMode="decimal"
                    defaultValue={hi}
                    onChange={(e) => setVars(vars.map((v, j) => (j === i ? [v[0], [v[1][0], Number(e.target.value.replace(",", ".")) || 0]] : v)))}
                  />
                </td>
                <td>
                  <button type="button" className="icon-btn icon-btn-sm" aria-label={f.remove} onClick={() => setVars(vars.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setVars([...vars, [`x${vars.length + 1}`, [1, 10]]])}>
          + {f.addVariable}
        </button>
      </div>
      <TextField label={f.display} value={item.display} onChange={(display) => set({ display } as Partial<Item>)} />
      <div className="field-row">
        <TextField label={f.lhs} value={item.lhs} onChange={(lhs) => set({ lhs } as Partial<Item>)} />
        <NumberField label={f.tolerance} value={item.tolerance} onChange={(tolerance) => set({ tolerance } as Partial<Item>)} />
      </div>
    </>
  );
}

export function ItemForm({ ctx, index, originalIds, onSelect }: {
  ctx: DraftCtx;
  index: number;
  originalIds: ReadonlySet<string>;
  onSelect: (index: number | null) => void;
}) {
  const item = ctx.pack.items[index];
  const [idDraft, setIdDraft] = useState(item.id);
  // The id this question had when the form opened; if it existed when the draft was loaded,
  // people may have progress on it, which a new id would not carry over.
  const [openedId] = useState(item.id);
  const idWarning = originalIds.has(openedId) && idDraft !== openedId;
  const [confirm, setConfirm] = useState(false);
  const { dir, key } = ctx;

  const set = (patch: Partial<Item>) =>
    ctx.update((p) => ({ ...p, items: p.items.map((x, i) => (i === index ? (prune({ ...x, ...patch } as Item) as Item) : x)) }));

  const takenIds = new Set(ctx.pack.items.filter((_, i) => i !== index).map((i) => i.id));
  function commitId(v: string) {
    setIdDraft(v);
    if (ID_PATTERN.test(v) && !takenIds.has(v)) set({ id: v });
  }


  return (
    <section className="editor-form">
      <div className="editor-form-head">
        <h2 className="display-md">
          {t.item.title}: {t.types[item.type]}
        </h2>
        <div className="topbar-spacer" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => ctx.update((p) => ({ ...p, items: moveItemInSection(p.items, index, -1) }))}>
          ↑ {t.item.moveUp}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => ctx.update((p) => ({ ...p, items: moveItemInSection(p.items, index, 1) }))}>
          ↓ {t.item.moveDown}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            const copy = duplicateItem(item, new Set(ctx.pack.items.map((i) => i.id)));
            ctx.update((p) => ({ ...p, items: [...p.items.slice(0, index + 1), copy, ...p.items.slice(index + 1)] }));
            onSelect(index + 1);
          }}
        >
          {t.item.duplicate}
        </button>
        {confirm ? (
          <span className="confirm-inline">
            {t.item.confirmDelete}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                ctx.update((p) => ({ ...p, items: p.items.filter((_, i) => i !== index) }));
                onSelect(null);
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
            {t.item.delete}
          </button>
        )}
      </div>

      <div className="field-row">
        <TextField
          label={t.item.id}
          value={idDraft}
          onChange={commitId}
          invalid={!ID_PATTERN.test(idDraft) || takenIds.has(idDraft)}
        />
        <Field label={t.item.section}>
          {(id) => (
            <select id={id} className="input" value={item.section} onChange={(e) => set({ section: e.target.value })}>
              {ctx.pack.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {idWarning && <p className="notice notice-warn">{t.item.idWarning}</p>}

      {item.type === "flashcard" ? (
        <>
          <MarkdownField label={f.front} value={item.front} onChange={(front) => set({ front } as Partial<Item>)} packDir={dir} />
          <MarkdownField label={f.back} value={item.back} onChange={(back) => set({ back } as Partial<Item>)} packDir={dir} />
        </>
      ) : (
        <MarkdownField label={t.item.q} value={item.q} onChange={(q) => set({ q })} packDir={dir} />
      )}

      {item.type !== "hotspot" && item.type !== "fill_schematic" && item.type !== "sketch" && (
        <ImageField label={t.item.image} value={item.image} onChange={(image) => set({ image })} draftKey={key} packDir={dir} />
      )}

      {item.type === "mcq" && (
        <>
          <ListField
            label={f.options}
            items={item.options}
            minItems={2}
            addLabel={f.addOption}
            onChange={(options) => {
              // Keep "correct" pointing at existing options.
              set({ options, correct: item.correct.filter((c) => c < options.length) } as Partial<Item>);
            }}
            renderLead={(i) => (
              <input
                type="checkbox"
                className="list-check"
                checked={item.correct.includes(i)}
                onChange={(e) =>
                  set({ correct: e.target.checked ? [...item.correct, i].sort((a, b) => a - b) : item.correct.filter((c) => c !== i) } as Partial<Item>)
                }
              />
            )}
          />
          <CheckField label={f.shuffle} checked={!!item.shuffle} onChange={(shuffle) => set({ shuffle: shuffle || undefined } as Partial<Item>)} />
        </>
      )}

      {item.type === "open" && (
        <>
          <MarkdownField label={f.answer} value={item.answer} onChange={(answer) => set({ answer } as Partial<Item>)} packDir={dir} />
          <ListField label={f.keywords} items={item.keywords ?? []} addLabel={f.addKeyword} onChange={(keywords) => set({ keywords } as Partial<Item>)} />
        </>
      )}

      {item.type === "formula" && <FormulaFields item={item} set={set} />}

      {item.type === "numeric" && (
        <>
          <div className="field-row field-row-4">
            <NumberField label={f.numericAnswer} value={item.answer} onChange={(answer) => set({ answer: answer ?? 0 } as Partial<Item>)} />
            <TextField label={f.unit} value={item.unit} onChange={(unit) => set({ unit } as Partial<Item>)} />
            <NumberField label={f.tolerance} value={item.tolerance} onChange={(tolerance) => set({ tolerance } as Partial<Item>)} />
            <NumberField label={f.absTolerance} value={item.absTolerance} onChange={(absTolerance) => set({ absTolerance } as Partial<Item>)} />
          </div>
          <MarkdownField label={f.solution} value={item.solution} onChange={(solution) => set({ solution } as Partial<Item>)} packDir={dir} />
        </>
      )}

      {item.type === "order" && (
        <ListField label={f.steps} items={item.steps} minItems={2} addLabel={f.addStep} onChange={(steps) => set({ steps } as Partial<Item>)} />
      )}

      {item.type === "hotspot" && (
        <>
          <ImageField label={t.item.image} value={item.image || undefined} onChange={(image) => set({ image: image ?? "" })} draftKey={key} packDir={dir} optional={false} />
          {item.image ? (
            <RegionEditor image={item.image} regions={item.regions} packDir={dir} onChange={(regions) => set({ regions } as Partial<Item>)} />
          ) : (
            <p className="muted">{t.regions.needImage}</p>
          )}
        </>
      )}

      {item.type === "fill_schematic" && (
        <>
          <ImageField label={t.item.image} value={item.image || undefined} onChange={(image) => set({ image: image ?? "" })} draftKey={key} packDir={dir} optional={false} />
          {item.image ? (
            <SlotEditor
              image={item.image}
              slots={item.slots}
              palette={item.palette}
              pack={ctx.pack}
              packDir={dir}
              onChange={(patch) => set(patch as Partial<Item>)}
            />
          ) : (
            <p className="muted">{t.regions.needImage}</p>
          )}
        </>
      )}

      {item.type === "sketch" && (
        <>
          <ImageField label={f.reference} value={item.reference || undefined} onChange={(reference) => set({ reference: reference ?? "" } as Partial<Item>)} draftKey={key} packDir={dir} optional={false} />
          <ImageField label={f.background} value={item.background} onChange={(background) => set({ background } as Partial<Item>)} draftKey={key} packDir={dir} />
          <ListField label={f.checklist} items={item.checklist ?? []} addLabel={f.addCheck} onChange={(checklist) => set({ checklist } as Partial<Item>)} />
        </>
      )}

      <MarkdownField label={t.item.explain} value={item.explain} onChange={(explain) => set({ explain })} packDir={dir} rows={3} />

      <div className="field-row">
        <Field label={t.item.difficulty}>
          {(id) => (
            <select
              id={id}
              className="input"
              value={item.difficulty ?? ""}
              onChange={(e) => set({ difficulty: e.target.value ? (Number(e.target.value) as 1 | 2 | 3) : undefined })}
            >
              <option value="">{t.item.difficultyNone}</option>
              <option value="1">1</option>
              <option value="2">2</option>
              <option value="3">3</option>
            </select>
          )}
        </Field>
        <TextField
          label={t.item.tags}
          value={(item.tags ?? []).join(", ")}
          onChange={(v) => set({ tags: [...new Set(v.split(",").map((x) => x.trim()).filter(Boolean))] })}
        />
      </div>
      <CheckField label={t.item.exam} checked={item.exam !== false} onChange={(on) => set({ exam: on ? undefined : false })} />

      <QuestionPreview item={item} pack={ctx.pack} dir={dir} />
    </section>
  );
}
