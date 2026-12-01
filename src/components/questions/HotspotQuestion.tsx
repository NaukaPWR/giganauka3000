import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { pl } from "../../i18n/pl";
import { packFileUrl } from "../../lib/api";
import { gradeHotspot } from "../../lib/schematic";
import type { ExamResponse, HotspotItem, Outcome, Region } from "../../lib/types";

interface Props {
  item: HotspotItem;
  packDir: string;
  answered: Outcome | null;
  onAnswer: (o: Outcome, response: ExamResponse) => void;
  submitLabel?: string;
}

/** Arrow keys move the marker by this fraction of the picture. */
const KEY_STEP = 0.02;

/** Region outline in a 0–100 × 0–100 overlay stretched over the picture. */
export function RegionShape({ region, aspect, className }: { region: Region; aspect: number; className: string }) {
  switch (region.shape) {
    case "rect":
      return <rect className={className} x={region.x * 100} y={region.y * 100} width={region.w * 100} height={region.h * 100} rx="1" />;
    case "circle":
      return <ellipse className={className} cx={region.cx * 100} cy={region.cy * 100} rx={region.r * 100} ry={(region.r * 100) / aspect} />;
    case "polygon":
      return <polygon className={className} points={region.points.map(([x, y]) => `${x * 100},${y * 100}`).join(" ")} />;
  }
}

export function HotspotQuestion({ item, packDir, answered, onAnswer, submitLabel }: Props) {
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const [aspect, setAspect] = useState(1);
  const [hit, setHit] = useState(-1);

  function place(e: MouseEvent<HTMLDivElement>) {
    if (answered) return;
    const box = e.currentTarget.getBoundingClientRect();
    setPoint({ x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (answered) return;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const m = moves[e.key];
    if (m) {
      e.preventDefault();
      const p = point ?? { x: 0.5, y: 0.5 };
      setPoint({ x: Math.min(1, Math.max(0, p.x + m[0] * KEY_STEP)), y: Math.min(1, Math.max(0, p.y + m[1] * KEY_STEP)) });
    } else if (e.key === "Enter" && point) {
      e.preventDefault();
      check();
    }
  }

  function check() {
    if (answered || !point) return;
    const g = gradeHotspot(item.regions, point.x, point.y, aspect);
    setHit(g.hit);
    onAnswer(g.outcome, { type: "hotspot", x: point.x, y: point.y });
  }

  const hitRegion = hit >= 0 ? item.regions[hit] : null;

  return (
    <>
      <p className="hint">{pl.quiz.hotspotHint}</p>
      <div
        className={answered ? "picture" : "picture picture-active"}
        onClick={place}
        onKeyDown={onKeyDown}
        tabIndex={answered ? -1 : 0}
        role="application"
        aria-label={pl.quiz.hotspotLabel}
      >
        <img
          src={packFileUrl(packDir, item.image)}
          alt=""
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth && img.naturalHeight) setAspect(img.naturalHeight / img.naturalWidth);
          }}
        />
        {answered && (
          <svg className="picture-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {item.regions.map((r, i) =>
              r.correct ? (
                <RegionShape key={i} region={r} aspect={aspect} className="region region-correct" />
              ) : i === hit ? (
                <RegionShape key={i} region={r} aspect={aspect} className="region region-wrong" />
              ) : null,
            )}
          </svg>
        )}
        {point && (
          <span
            className={`marker ${answered ? `marker-${answered}` : ""}`}
            style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
            aria-hidden="true"
          />
        )}
      </div>
      {answered && hitRegion?.label && <p className="hint picture-note">{pl.quiz.hotspotHit(hitRegion.label)}</p>}
      {!answered && (
        <div className="study-actions">
          <button type="button" className="btn btn-primary" onClick={check} disabled={!point}>
            {submitLabel ?? pl.quiz.check}
          </button>
        </div>
      )}
    </>
  );
}
