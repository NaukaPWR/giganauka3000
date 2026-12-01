// Small form controls used by the pack editor.
import { open } from "@tauri-apps/plugin-dialog";
import { useId, useState, type ReactNode } from "react";
import { Markdown } from "../components/Markdown";
import { pl } from "../i18n/pl";
import { draftAddAsset, packFileUrl } from "../lib/api";

const t = pl.editor;

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
}

export function TextField({ label, value, onChange, hint, placeholder, invalid }: {
  label: string;
  value: string | undefined;
  onChange: (v: string) => void;
  hint?: string;
  placeholder?: string;
  invalid?: boolean;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <input
          id={id}
          className={invalid ? "input invalid" : "input"}
          value={value ?? ""}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
        />
      )}
    </Field>
  );
}

export function NumberField({ label, value, onChange, step = "any", min }: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  step?: string;
  min?: number;
}) {
  // Keep the raw text so "0," or "-" can be typed; commit numbers only.
  const [text, setText] = useState(value === undefined ? "" : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(value === undefined ? "" : String(value));
  }
  return (
    <Field label={label}>
      {(id) => (
        <input
          id={id}
          className="input input-number"
          inputMode="decimal"
          value={text}
          step={step}
          min={min}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            const norm = raw.replace(",", ".").trim();
            if (norm === "") {
              setLast(undefined);
              onChange(undefined);
            } else if (!Number.isNaN(Number(norm))) {
              const n = Number(norm);
              setLast(n);
              onChange(n);
            }
          }}
        />
      )}
    </Field>
  );
}

export function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check-field">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Markdown + LaTeX with a live preview next to it. */
export function MarkdownField({ label, value, onChange, packDir, hint, rows = 4, extra }: {
  label: string;
  value: string | undefined;
  onChange: (v: string) => void;
  packDir: string;
  hint?: string;
  rows?: number;
  extra?: ReactNode;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <div className="md-field">
          <textarea id={id} className="input md-input" rows={rows} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
          <div className="md-preview">{value ? <Markdown source={value} packDir={packDir} /> : null}</div>
          {extra}
        </div>
      )}
    </Field>
  );
}

/** Editable list of strings (options, steps, key points…) with reordering. */
export function ListField({ label, items, onChange, addLabel, renderLead, multiline = false, minItems = 0 }: {
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  addLabel: string;
  renderLead?: (index: number) => ReactNode;
  multiline?: boolean;
  minItems?: number;
}) {
  const f = t.fields;
  const set = (i: number, v: string) => onChange(items.map((x, j) => (j === i ? v : x)));
  const swap = (i: number, j: number) => {
    const out = items.slice();
    [out[i], out[j]] = [out[j], out[i]];
    onChange(out);
  };
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <ol className="list-field">
        {items.map((v, i) => (
          <li key={i} className="list-row">
            {renderLead?.(i)}
            {multiline ? (
              <textarea className="input" rows={2} value={v} onChange={(e) => set(i, e.target.value)} />
            ) : (
              <input className="input" value={v} onChange={(e) => set(i, e.target.value)} />
            )}
            <span className="list-row-tools">
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => swap(i, i - 1)} disabled={i === 0} aria-label={f.up}>
                ↑
              </button>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                onClick={() => swap(i, i + 1)}
                disabled={i === items.length - 1}
                aria-label={f.down}
              >
                ↓
              </button>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                onClick={() => onChange(items.filter((_, j) => j !== i))}
                disabled={items.length <= minItems}
                aria-label={f.remove}
              >
                ×
              </button>
            </span>
          </li>
        ))}
      </ol>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => onChange([...items, ""])}>
        + {addLabel}
      </button>
    </div>
  );
}

/** Picks a file, copies it into the draft's assets and returns its pack path. */
export async function pickImage(draftKey: string): Promise<string | null> {
  const path = await open({
    title: t.image.dialog,
    multiple: false,
    directory: false,
    filters: [{ name: t.image.filter, extensions: ["png", "jpg", "jpeg", "svg", "webp", "gif"] }],
  });
  if (!path || Array.isArray(path)) return null;
  return draftAddAsset(draftKey, path);
}

export function ImageField({ label, value, onChange, draftKey, packDir, optional = true }: {
  label: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  draftKey: string;
  packDir: string;
  optional?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  async function choose() {
    setFailed(false);
    try {
      const rel = await pickImage(draftKey);
      if (rel) onChange(rel);
    } catch (e) {
      console.error("add asset failed", e);
      setFailed(true);
    }
  }
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="image-field">
        {value ? <img src={packFileUrl(packDir, value)} alt="" /> : null}
        <div className="image-field-tools">
          {value && <code>{value}</code>}
          <div className="btn-row">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void choose()}>
              {value ? t.image.change : t.image.choose}
            </button>
            {value && optional && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(undefined)}>
                {t.image.clear}
              </button>
            )}
          </div>
          {failed && <p className="input-error">{t.image.failed}</p>}
        </div>
      </div>
    </div>
  );
}

/** Drops empty optional fields so pack.json stays tidy (and the schema happy). */
export function prune<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0 && k !== "regions" && k !== "slots" && k !== "palette" && k !== "items" && k !== "sections")) continue;
    out[k] = v;
  }
  return out as T;
}
