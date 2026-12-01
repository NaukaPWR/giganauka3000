import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useState } from "react";
import { pl } from "../../i18n/pl";
import { packFileUrl } from "../../lib/api";
import { gradeFill } from "../../lib/schematic";
import type { ExamResponse, FillSchematicItem, Outcome, Pack, Slot } from "../../lib/types";
import { resolveSymbol } from "../../symbols/symbols";
import { SymbolIcon } from "../SymbolIcon";

interface Props {
  item: FillSchematicItem;
  pack: Pick<Pack, "symbols">;
  packDir: string;
  answered: Outcome | null;
  onAnswer: (o: Outcome, response: ExamResponse) => void;
  submitLabel?: string;
}

function PaletteTile({ id, pack, packDir, selected, locked, onSelect }: {
  id: string;
  pack: Pick<Pack, "symbols">;
  packDir: string;
  selected: boolean;
  locked: boolean;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `pal:${id}`, disabled: locked });
  const symbol = resolveSymbol(id, pack);
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      type="button"
      className={["palette-tile", selected ? "selected" : "", isDragging ? "dragging" : ""].join(" ")}
      style={{ transform: CSS.Translate.toString(transform) }}
      aria-pressed={selected}
      disabled={locked}
      onClick={onSelect}
    >
      <SymbolIcon symbol={symbol} packDir={packDir} />
      <span className="palette-label">{symbol.label}</span>
    </button>
  );
}

function SlotBox({ slot, index, placed, pack, packDir, state, onClick }: {
  slot: Slot;
  index: number;
  placed: string | null;
  pack: Pick<Pack, "symbols">;
  packDir: string;
  state: "correct" | "wrong" | null;
  onClick: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `slot:${slot.id}`, disabled: state !== null });
  const symbol = placed ? resolveSymbol(placed, pack) : null;
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={["slot", placed ? "filled" : "", isOver ? "over" : "", state ? `slot-${state}` : ""].join(" ")}
      style={{ left: `${slot.x * 100}%`, top: `${slot.y * 100}%`, width: `${slot.w * 100}%`, height: `${slot.h * 100}%` }}
      onClick={onClick}
      disabled={state !== null}
      aria-label={symbol ? pl.quiz.slotFilled(index + 1, symbol.label) : pl.quiz.slotEmpty(index + 1)}
      title={symbol?.label}
    >
      {symbol ? <SymbolIcon symbol={symbol} packDir={packDir} vertical={slot.vertical} /> : <span className="slot-q">{index + 1}</span>}
    </button>
  );
}

export function FillSchematicQuestion({ item, pack, packDir, answered, onAnswer, submitLabel }: Props) {
  const [placed, setPlaced] = useState<Record<string, string | null>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [result, setResult] = useState<boolean[] | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  function put(slotId: string, symbolId: string | null) {
    setPlaced((prev) => ({ ...prev, [slotId]: symbolId }));
  }

  function onSlotClick(slot: Slot) {
    if (answered) return;
    if (selected) {
      put(slot.id, selected);
      setSelected(null);
    } else if (placed[slot.id]) put(slot.id, null);
  }

  function onDragEnd(e: DragEndEvent) {
    const sym = String(e.active.id).replace(/^pal:/, "");
    if (e.over) put(String(e.over.id).replace(/^slot:/, ""), sym);
  }

  function check() {
    if (answered) return;
    const g = gradeFill(item.slots, placed);
    setResult(g.correct);
    setSelected(null);
    onAnswer(g.outcome, { type: "fill", placed: { ...placed } });
  }

  const wrong = result ? item.slots.filter((_, i) => !result[i]) : [];

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <p className="hint">{pl.quiz.fillHint}</p>
      <div className="picture">
        <img src={packFileUrl(packDir, item.image)} alt="" draggable={false} />
        {item.slots.map((slot, i) => (
          <SlotBox
            key={slot.id}
            slot={slot}
            index={i}
            placed={placed[slot.id] ?? null}
            pack={pack}
            packDir={packDir}
            state={answered && result ? (result[i] ? "correct" : "wrong") : null}
            onClick={() => onSlotClick(slot)}
          />
        ))}
      </div>
      {!answered && (
        <div className="palette" role="group" aria-label={pl.quiz.palette}>
          {item.palette.map((id) => (
            <PaletteTile
              key={id}
              id={id}
              pack={pack}
              packDir={packDir}
              selected={selected === id}
              locked={!!answered}
              onSelect={() => setSelected(selected === id ? null : id)}
            />
          ))}
        </div>
      )}
      {answered && wrong.length > 0 && (
        <div className="model-answer">
          <p className="feedback-label">{pl.quiz.fillCorrect}</p>
          <ul className="review-list">
            {item.slots.map((s, i) => (
              <li key={s.id} className={result?.[i] ? "muted" : undefined}>
                {pl.quiz.fillSlot(i + 1, resolveSymbol(s.answer, pack).label)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!answered && (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={check} disabled={Object.values(placed).every((v) => !v)}>
            {submitLabel ?? pl.quiz.check}
          </button>
        </div>
      )}
    </DndContext>
  );
}
