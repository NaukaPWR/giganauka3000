// Drawing on pictures: hotspot regions (rect / circle / polygon) and fill_schematic slots.
import { useEffect, useMemo, useState, type PointerEvent } from "react";
import { RegionShape } from "../components/questions/HotspotQuestion";
import { SymbolIcon } from "../components/SymbolIcon";
import { pl } from "../i18n/pl";
import { packFileUrl } from "../lib/api";
import type { Pack, Region, Slot } from "../lib/types";
import { BUILTIN_LABELS, resolveSymbol } from "../symbols/symbols";
import { CheckField, NumberField, TextField } from "./fields";
import { MIN_SIZE, radiusFrom, rectFrom, relPoint, round4, type Pt } from "./geometry";

const t = pl.editor;

type Tool = "select" | "rect" | "circle" | "polygon";

function useAspect(src: string) {
  const [aspect, setAspect] = useState(1);
  useEffect(() => {
    const img = new Image();
    img.onload = () => img.naturalWidth && setAspect(img.naturalHeight / img.naturalWidth);
    img.src = src;
  }, [src]);
  return aspect;
}

// ------------------------------------------------------------------ hotspot regions

export function RegionEditor({ image, regions, packDir, onChange }: {
  image: string;
  regions: Region[];
  packDir: string;
  onChange: (regions: Region[]) => void;
}) {
  const src = packFileUrl(packDir, image);
  const aspect = useAspect(src);
  const [tool, setTool] = useState<Tool>("rect");
  const [selected, setSelected] = useState<number | null>(null);
  const [start, setStart] = useState<Pt | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [points, setPoints] = useState<[number, number][]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPoints([]);
        setStart(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function add(r: Region) {
    onChange([...regions, r]);
    setSelected(regions.length);
  }

  function closePolygon() {
    if (points.length >= 3) add({ shape: "polygon", correct: regions.length === 0, points: points.map(([x, y]) => [round4(x), round4(y)]) });
    setPoints([]);
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    if (tool === "select") return;
    const p = relPoint(e, e.currentTarget);
    if (tool === "polygon") {
      const first = points[0];
      if (first && points.length >= 3 && Math.hypot(p.x - first[0], (p.y - first[1]) * aspect) < 0.02) closePolygon();
      else setPoints([...points, [p.x, p.y]]);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setStart(p);
    setCursor(p);
  }

  function moveP(e: PointerEvent<HTMLDivElement>) {
    if (start || tool === "polygon") setCursor(relPoint(e, e.currentTarget));
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    if (!start) return;
    const p = relPoint(e, e.currentTarget);
    const correct = regions.length === 0;
    if (tool === "rect") {
      const r = rectFrom(start, p);
      if (r.w > MIN_SIZE && r.h > MIN_SIZE) add({ shape: "rect", correct, ...r });
    } else if (tool === "circle") {
      const r = radiusFrom(start, p, aspect);
      if (r > MIN_SIZE) add({ shape: "circle", correct, cx: round4(start.x), cy: round4(start.y), r });
    }
    setStart(null);
  }

  const preview: Region | null = (() => {
    if (start && cursor && tool === "rect") return { shape: "rect", correct: false, ...rectFrom(start, cursor) };
    if (start && cursor && tool === "circle") return { shape: "circle", correct: false, cx: start.x, cy: start.y, r: radiusFrom(start, cursor, aspect) };
    return null;
  })();

  const sel = selected !== null ? regions[selected] : null;
  const setSel = (patch: Partial<Region>) =>
    selected !== null && onChange(regions.map((r, i) => (i === selected ? ({ ...r, ...patch } as Region) : r)));

  return (
    <div className="field">
      <span className="field-label">{t.regions.title}</span>
      <p className="field-hint">{tool === "polygon" ? t.regions.polygonHint : t.regions.hint}</p>
      <div className="sketch-tools" role="toolbar">
        {(["select", "rect", "circle", "polygon"] as Tool[]).map((k) => (
          <button key={k} type="button" className="chip-btn" aria-pressed={tool === k} onClick={() => setTool(k)}>
            {t.regions[k]}
          </button>
        ))}
      </div>
      <div
        className={`picture picture-edit tool-${tool}`}
        onPointerDown={down}
        onPointerMove={moveP}
        onPointerUp={up}
        onDoubleClick={() => tool === "polygon" && closePolygon()}
      >
        <img src={src} alt="" draggable={false} />
        <svg className="picture-overlay" viewBox="0 0 100 100" preserveAspectRatio="none">
          {regions.map((r, i) => (
            <g
              key={i}
              className={tool === "select" ? "region-hit" : undefined}
              onPointerDown={(e) => {
                if (tool !== "select") return;
                e.stopPropagation();
                setSelected(i);
              }}
            >
              <RegionShape
                region={r}
                aspect={aspect}
                className={`region ${r.correct ? "region-correct" : "region-other"} ${i === selected ? "region-selected" : ""}`}
              />
            </g>
          ))}
          {preview && <RegionShape region={preview} aspect={aspect} className="region region-draft" />}
          {points.length > 0 && (
            <polyline
              className="region region-draft"
              points={[...points, ...(cursor ? [[cursor.x, cursor.y] as [number, number]] : [])].map(([x, y]) => `${x * 100},${y * 100}`).join(" ")}
            />
          )}
        </svg>
      </div>
      {regions.length === 0 ? (
        <p className="muted">{t.regions.none}</p>
      ) : (
        <div className="chip-set">
          {regions.map((r, i) => (
            <button
              key={i}
              type="button"
              className="chip-btn"
              aria-pressed={i === selected}
              onClick={() => {
                setSelected(i);
                setTool("select");
              }}
            >
              {t.regions.item(i + 1, t.regions.shapes[r.shape])}
              {r.label ? `: ${r.label}` : ""}
              {r.correct ? " ✓" : ""}
            </button>
          ))}
        </div>
      )}
      {sel && selected !== null && (
        <div className="region-panel">
          <div className="field-row">
            <TextField label={t.regions.label} value={sel.label} onChange={(label) => setSel({ label: label || undefined })} />
            <CheckField label={t.regions.correct} checked={sel.correct} onChange={(correct) => setSel({ correct })} />
          </div>
          {sel.shape === "rect" && (
            <div className="field-row field-row-4">
              {(["x", "y", "w", "h"] as const).map((k) => (
                <NumberField key={k} label={k} value={sel[k]} onChange={(v) => setSel({ [k]: v ?? 0 } as Partial<Region>)} />
              ))}
            </div>
          )}
          {sel.shape === "circle" && (
            <div className="field-row field-row-4">
              {(["cx", "cy", "r"] as const).map((k) => (
                <NumberField key={k} label={k} value={sel[k]} onChange={(v) => setSel({ [k]: v ?? 0 } as Partial<Region>)} />
              ))}
            </div>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              onChange(regions.filter((_, i) => i !== selected));
              setSelected(null);
            }}
          >
            {t.regions.delete}
          </button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ schematic slots + palette

export function SlotEditor({ image, slots, palette, pack, packDir, onChange }: {
  image: string;
  slots: Slot[];
  palette: string[];
  pack: Pick<Pack, "symbols">;
  packDir: string;
  onChange: (patch: { slots?: Slot[]; palette?: string[] }) => void;
}) {
  const src = packFileUrl(packDir, image);
  const [start, setStart] = useState<Pt | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [query, setQuery] = useState("");

  const allSymbols = useMemo(() => {
    const ids = [...Object.keys(pack.symbols ?? {}), ...Object.keys(BUILTIN_LABELS)];
    return [...new Set(ids)].map((id) => resolveSymbol(id, pack));
  }, [pack]);
  const q = query.trim().toLowerCase();
  const shown = q ? allSymbols.filter((s) => s.label.toLowerCase().includes(q) || s.id.includes(q)) : allSymbols;

  function nextSlotId() {
    const taken = new Set(slots.map((s) => s.id));
    for (let n = 1; ; n++) if (!taken.has(`s${n}`)) return `s${n}`;
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    if (!start) return;
    const r = rectFrom(start, relPoint(e, e.currentTarget));
    setStart(null);
    if (r.w > MIN_SIZE && r.h > MIN_SIZE) {
      onChange({ slots: [...slots, { id: nextSlotId(), ...r, answer: palette[0] ?? "" }] });
      setSelected(slots.length);
    }
  }

  const setSlot = (i: number, patch: Partial<Slot>) => onChange({ slots: slots.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  return (
    <>
      <div className="field">
        <span className="field-label">{t.slots.palette}</span>
        <input className="input" placeholder={t.slots.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        <p className="field-hint">{t.slots.inPalette(palette.length)}</p>
        <div className="palette palette-edit">
          {shown.map((s) => {
            const on = palette.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                className={on ? "palette-tile selected" : "palette-tile"}
                aria-pressed={on}
                onClick={() => onChange({ palette: on ? palette.filter((p) => p !== s.id) : [...palette, s.id] })}
              >
                <SymbolIcon symbol={s} packDir={packDir} />
                <span className="palette-label">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="field">
        <span className="field-label">{t.slots.title}</span>
        <p className="field-hint">{t.slots.hint}</p>
        <div
          className="picture picture-edit tool-rect"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const p = relPoint(e, e.currentTarget);
            setStart(p);
            setCursor(p);
          }}
          onPointerMove={(e) => start && setCursor(relPoint(e, e.currentTarget))}
          onPointerUp={up}
        >
          <img src={src} alt="" draggable={false} />
          {slots.map((s, i) => (
            <span
              key={s.id + i}
              className={i === selected ? "slot slot-edit selected" : "slot slot-edit"}
              style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%`, width: `${s.w * 100}%`, height: `${s.h * 100}%` }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setSelected(i);
              }}
            >
              {s.answer ? <SymbolIcon symbol={resolveSymbol(s.answer, pack)} packDir={packDir} vertical={s.vertical} /> : <span className="slot-q">{i + 1}</span>}
            </span>
          ))}
          {start && cursor && (() => {
            const r = rectFrom(start, cursor);
            return <span className="slot slot-draft" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />;
          })()}
        </div>
        {slots.length === 0 && <p className="muted">{t.slots.none}</p>}
        <ul className="slot-rows">
          {slots.map((s, i) => (
            <li key={i} className={i === selected ? "slot-row selected" : "slot-row"} onClick={() => setSelected(i)}>
              <strong>{i + 1}.</strong>
              <label className="slot-answer">
                {t.slots.answer}
                <select className="input" value={s.answer} onChange={(e) => setSlot(i, { answer: e.target.value })}>
                  <option value="">—</option>
                  {palette.map((p) => (
                    <option key={p} value={p}>
                      {resolveSymbol(p, pack).label}
                    </option>
                  ))}
                </select>
              </label>
              <CheckField label={t.slots.vertical} checked={!!s.vertical} onChange={(v) => setSlot(i, { vertical: v || undefined })} />
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label={t.slots.delete}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange({ slots: slots.filter((_, j) => j !== i) });
                  setSelected(null);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
