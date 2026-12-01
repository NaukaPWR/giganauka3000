import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useState } from "react";
import { pl } from "../../i18n/pl";
import { gradeOrder, shuffleSteps } from "../../lib/grading";
import type { ExamResponse, OrderItem, Outcome } from "../../lib/types";
import { isInteractive, useKeys } from "../../lib/useKeys";
import { Markdown } from "../Markdown";

interface Props {
  item: OrderItem;
  packDir: string;
  answered: Outcome | null;
  /** `response` describes what was answered (used for the exam review). */
  onAnswer: (o: Outcome, response: ExamResponse) => void;
  /** Label of the submit button (default "Sprawdź"). */
  submitLabel?: string;
}

interface RowProps {
  id: string;
  position: number;
  total: number;
  text: string;
  packDir: string;
  state: "correct" | "wrong" | null;
  locked: boolean;
  onMove: (delta: number) => void;
}

function StepRow({ id, position, total, text, packDir, state, locked, onMove }: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: locked });
  const cls = ["order-step", isDragging ? "dragging" : "", state === "correct" ? "is-correct" : "", state === "wrong" ? "is-wrong" : ""].join(" ");
  return (
    <li ref={setNodeRef} className={cls} style={{ transform: CSS.Transform.toString(transform), transition }}>
      {!locked && (
        <button type="button" className="order-handle" aria-label={pl.quiz.dragStep(text)} {...attributes} {...listeners}>
          ⠿
        </button>
      )}
      <span className="order-num">{position + 1}.</span>
      <span className="order-text">
        <Markdown source={text} packDir={packDir} inline />
      </span>
      {!locked && (
        <span className="order-arrows">
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => onMove(-1)} disabled={position === 0} aria-label={pl.quiz.moveUp}>
            ↑
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            onClick={() => onMove(1)}
            disabled={position === total - 1}
            aria-label={pl.quiz.moveDown}
          >
            ↓
          </button>
        </span>
      )}
    </li>
  );
}

export function OrderQuestion({ item, packDir, answered, onAnswer, submitLabel }: Props) {
  // Arrangement holds indices into item.steps; ids are stable per step, even for identical texts.
  const [arrangement, setArrangement] = useState<number[]>(() => shuffleSteps(item.steps));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = arrangement.map((i) => `step-${i}`);
  const results = answered ? gradeOrder(arrangement.map((i) => item.steps[i]), item.steps) : null;

  function move(from: number, to: number) {
    if (answered || to < 0 || to >= arrangement.length) return;
    setArrangement((prev) => arrayMove(prev, from, to));
  }

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    move(ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
  }

  function check() {
    if (answered) return;
    const arranged = arrangement.map((i) => item.steps[i]);
    onAnswer(gradeOrder(arranged, item.steps).every(Boolean) ? "good" : "bad", { type: "order", arranged });
  }

  useKeys((e) => {
    if (!answered && e.key === "Enter" && !isInteractive(e.target)) {
      check();
      return true;
    }
  });

  return (
    <>
      <p className="hint">{pl.quiz.orderHint}</p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol className="order-list">
            {arrangement.map((stepIdx, pos) => (
              <StepRow
                key={ids[pos]}
                id={ids[pos]}
                position={pos}
                total={arrangement.length}
                text={item.steps[stepIdx]}
                packDir={packDir}
                state={results ? (results[pos] ? "correct" : "wrong") : null}
                locked={!!answered}
                onMove={(delta) => move(pos, pos + delta)}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {answered && results && !results.every(Boolean) && (
        <div className="model-answer">
          <p className="feedback-label">{pl.quiz.correctOrder}</p>
          <ol className="correct-order">
            {item.steps.map((s, i) => (
              <li key={i}>
                <Markdown source={s} packDir={packDir} inline />
              </li>
            ))}
          </ol>
        </div>
      )}
      {!answered && (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={check}>
            {submitLabel ?? pl.quiz.check}
          </button>
        </div>
      )}
    </>
  );
}
