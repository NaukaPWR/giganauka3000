import { useEffect, useRef, useState, type PointerEvent } from "react";
import { pl } from "../../i18n/pl";
import { packFileUrl } from "../../lib/api";
import type { ExamResponse, Outcome, SketchItem } from "../../lib/types";
import { Markdown } from "../Markdown";
import { RateButtons } from "./RateButtons";

interface Props {
  item: SketchItem;
  packDir: string;
  answered: Outcome | null;
  onAnswer: (o: Outcome, response: ExamResponse) => void;
  /**
   * study: draw, reveal the reference, rate yourself (default);
   * write: exam, only draw and submit (onWrite);
   * grade: after an exam, the drawing (initialDrawing) next to the reference, then rate.
   */
  mode?: "study" | "write" | "grade";
  initialDrawing?: string;
  onWrite?: (drawing: string) => void;
  submitLabel?: string;
}

/** Logical canvas width; the height follows the reference picture's aspect ratio. */
const WIDTH = 800;
const PEN_WIDTH = 3;
const ERASER_WIDTH = 22;
const UNDO_LIMIT = 30;

type Tool = "pen" | "eraser";

export function SketchQuestion({ item, packDir, answered, onAnswer, mode = "study", initialDrawing, onWrite, submitLabel }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState(0.6);
  const [tool, setTool] = useState<Tool>("pen");
  const [revealed, setRevealed] = useState(mode === "grade");
  const [opacity, setOpacity] = useState(0.5);
  const [side, setSide] = useState(false);
  const checklist = item.checklist ?? [];
  const [checked, setChecked] = useState<boolean[]>(() => checklist.map(() => false));
  const undoStack = useRef<ImageData[]>([]);
  const drawing = useRef<{ x: number; y: number } | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const height = Math.round(WIDTH * aspect);
  const refUrl = packFileUrl(packDir, item.reference);

  // The reference decides the canvas shape, so the overlay lines up with the drawing.
  useEffect(() => {
    const img = new Image();
    img.onload = () => img.naturalWidth && img.naturalHeight && setAspect(img.naturalHeight / img.naturalWidth);
    img.src = refUrl;
  }, [refUrl]);

  // A drawing from the exam is painted back for self-grading.
  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx || !initialDrawing) return;
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, WIDTH, height);
    img.src = initialDrawing;
  }, [initialDrawing, height]);

  const locked = revealed || mode === "grade";

  function toCanvas(e: PointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * WIDTH, y: ((e.clientY - box.top) / box.height) * height };
  }

  function start(e: PointerEvent<HTMLCanvasElement>) {
    const ctx = canvasRef.current?.getContext("2d");
    if (locked || !ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    undoStack.current.push(ctx.getImageData(0, 0, WIDTH, height));
    if (undoStack.current.length > UNDO_LIMIT) undoStack.current.shift();
    setCanUndo(true);
    drawing.current = toCanvas(e);
    move(e);
  }

  function move(e: PointerEvent<HTMLCanvasElement>) {
    const ctx = canvasRef.current?.getContext("2d");
    const from = drawing.current;
    if (!ctx || !from) return;
    const to = toCanvas(e);
    ctx.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";
    ctx.strokeStyle = getComputedStyle(e.currentTarget).color;
    ctx.lineWidth = tool === "eraser" ? ERASER_WIDTH : PEN_WIDTH;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x + 0.01, to.y);
    ctx.stroke();
    drawing.current = to;
  }

  function end() {
    drawing.current = null;
  }

  function undo() {
    const ctx = canvasRef.current?.getContext("2d");
    const last = undoStack.current.pop();
    if (ctx && last) ctx.putImageData(last, 0, 0);
    setCanUndo(undoStack.current.length > 0);
  }

  function clear() {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    undoStack.current.push(ctx.getImageData(0, 0, WIDTH, height));
    setCanUndo(true);
    ctx.clearRect(0, 0, WIDTH, height);
  }

  const snapshot = () => canvasRef.current?.toDataURL("image/png") ?? "";

  return (
    <>
      <p className="hint">{pl.quiz.sketchHint}</p>
      {!locked && (
        <div className="sketch-tools" role="toolbar">
          <button type="button" className="chip-btn" aria-pressed={tool === "pen"} onClick={() => setTool("pen")}>
            {pl.quiz.pen}
          </button>
          <button type="button" className="chip-btn" aria-pressed={tool === "eraser"} onClick={() => setTool("eraser")}>
            {pl.quiz.eraser}
          </button>
          <div className="topbar-spacer" />
          <button type="button" className="chip-btn" onClick={undo} disabled={!canUndo}>
            {pl.quiz.undo}
          </button>
          <button type="button" className="chip-btn" onClick={clear}>
            {pl.quiz.clear}
          </button>
        </div>
      )}
      <div className={side && revealed ? "sketch-wrap sketch-side" : "sketch-wrap"}>
        <div className="sketch-board" style={{ aspectRatio: `${WIDTH} / ${height}` }}>
          {item.background && <img className="sketch-layer" src={packFileUrl(packDir, item.background)} alt="" draggable={false} />}
          <canvas
            ref={canvasRef}
            className={locked ? "sketch-canvas" : `sketch-canvas tool-${tool}`}
            width={WIDTH}
            height={height}
            aria-label={pl.quiz.sketchCanvas}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          />
          {revealed && !side && <img className="sketch-layer sketch-reference" src={refUrl} alt="" style={{ opacity }} draggable={false} />}
        </div>
        {revealed && side && (
          <div className="sketch-board">
            <img className="sketch-side-ref" src={refUrl} alt={pl.quiz.reference} draggable={false} />
          </div>
        )}
      </div>

      {mode === "write" ? (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={() => onWrite?.(snapshot())}>
            {submitLabel ?? pl.quiz.check}
          </button>
        </div>
      ) : !revealed ? (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={() => setRevealed(true)}>
            {pl.quiz.showReference}
          </button>
        </div>
      ) : (
        <>
          <div className="sketch-reveal-tools">
            {!side && (
              <label className="sketch-slider">
                {pl.quiz.referenceOpacity}
                <input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
              </label>
            )}
            <label className="keypoint">
              <input type="checkbox" checked={side} onChange={(e) => setSide(e.target.checked)} />
              {pl.quiz.referenceSide}
            </label>
          </div>
          {checklist.length > 0 && (
            <div className="model-answer">
              <p className="feedback-label">{pl.quiz.checklist}</p>
              <ul className="keypoints">
                {checklist.map((c, i) => (
                  <li key={i}>
                    <label className="keypoint">
                      <input
                        type="checkbox"
                        checked={checked[i] ?? false}
                        disabled={!!answered}
                        onChange={(e) => setChecked((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))}
                      />
                      <Markdown source={c} packDir={packDir} inline />
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!answered && <RateButtons onRate={(o) => onAnswer(o, { type: "sketch", drawing: snapshot(), checked })} />}
        </>
      )}
    </>
  );
}
