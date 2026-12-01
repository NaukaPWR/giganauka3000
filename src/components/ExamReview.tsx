import { useState } from "react";
import { pl } from "../i18n/pl";
import { packFileUrl } from "../lib/api";
import { formatNumber } from "../lib/mathcheck";
import { gradeFill } from "../lib/schematic";
import type { ExamResponse, FillSchematicItem, HotspotItem, Item, Pack } from "../lib/types";
import { resolveSymbol } from "../symbols/symbols";
import { RegionShape } from "./questions/HotspotQuestion";
import { SymbolIcon } from "./SymbolIcon";
import type { ExamAnswer } from "../screens/Exam";
import { Markdown } from "./Markdown";
import { MathTex } from "./MathTex";

interface Props {
  pack: Pack;
  packDir: string;
  itemIds: string[];
  answers: Record<string, ExamAnswer>;
}

function HotspotPicture({ item, packDir, point }: { item: HotspotItem; packDir: string; point: { x: number; y: number } | null }) {
  const [aspect, setAspect] = useState(1);
  return (
    <div className="picture picture-small">
      <img
        src={packFileUrl(packDir, item.image)}
        alt=""
        onLoad={(e) => e.currentTarget.naturalWidth && setAspect(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth)}
      />
      <svg className="picture-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {item.regions.map((r, i) => (r.correct ? <RegionShape key={i} region={r} aspect={aspect} className="region region-correct" /> : null))}
      </svg>
      {point && <span className="marker" style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }} aria-hidden="true" />}
    </div>
  );
}

function FillPicture({ item, pack, packDir, placed }: { item: FillSchematicItem; pack: Pack; packDir: string; placed: Record<string, string | null> }) {
  const { correct } = gradeFill(item.slots, placed);
  return (
    <div className="picture picture-small">
      <img src={packFileUrl(packDir, item.image)} alt="" />
      {item.slots.map((slot, i) => {
        const sym = placed[slot.id];
        return (
          <span
            key={slot.id}
            className={`slot filled ${correct[i] ? "slot-correct" : "slot-wrong"}`}
            style={{ left: `${slot.x * 100}%`, top: `${slot.y * 100}%`, width: `${slot.w * 100}%`, height: `${slot.h * 100}%` }}
          >
            {sym ? (
              <SymbolIcon symbol={resolveSymbol(sym, pack)} packDir={packDir} vertical={slot.vertical} />
            ) : (
              <span className="slot-q">{i + 1}</span>
            )}
          </span>
        );
      })}
    </div>
  );
}

function YourAnswer({ item, response, pack, packDir }: { item: Item; response: ExamResponse; pack: Pack; packDir: string }) {
  switch (response.type) {
    case "hotspot":
      return item.type === "hotspot" ? <HotspotPicture item={item} packDir={packDir} point={response} /> : null;
    case "fill":
      return item.type === "fill_schematic" ? <FillPicture item={item} pack={pack} packDir={packDir} placed={response.placed} /> : null;
    case "sketch":
      return <img className="review-drawing" src={response.drawing} alt={pl.quiz.yourDrawing} />;
    case "mcq":
      if (item.type !== "mcq") return null;
      return response.selected.length ? (
        <ul className="review-list">
          {response.selected.map((i) => (
            <li key={i}>
              <Markdown source={item.options[i]} packDir={packDir} inline />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{pl.exam.none}</p>
      );
    case "order":
      return (
        <ol className="review-list">
          {response.arranged.map((s, i) => (
            <li key={i}>
              <Markdown source={s} packDir={packDir} inline />
            </li>
          ))}
        </ol>
      );
    case "formula":
      return response.tex ? <MathTex display tex={response.tex} /> : <code>{response.text}</code>;
    case "numeric":
      return (
        <p className="math-value">
          {formatNumber(response.value)}
          {item.type === "numeric" && item.unit ? ` ${item.unit}` : ""}
        </p>
      );
    case "open":
      return <p className="review-text">{response.text || pl.exam.noAnswer}</p>;
  }
}

function CorrectAnswer({ item, pack, packDir }: { item: Item; pack: Pack; packDir: string }) {
  switch (item.type) {
    case "hotspot":
      return <HotspotPicture item={item} packDir={packDir} point={null} />;
    case "fill_schematic":
      return <FillPicture item={item} pack={pack} packDir={packDir} placed={Object.fromEntries(item.slots.map((s) => [s.id, s.answer]))} />;
    case "sketch":
      return <img className="review-drawing" src={packFileUrl(packDir, item.reference)} alt={pl.quiz.reference} />;
    case "mcq":
      return (
        <ul className="review-list">
          {item.correct.map((i) => (
            <li key={i}>
              <Markdown source={item.options[i]} packDir={packDir} inline />
            </li>
          ))}
        </ul>
      );
    case "order":
      return (
        <ol className="review-list">
          {item.steps.map((s, i) => (
            <li key={i}>
              <Markdown source={s} packDir={packDir} inline />
            </li>
          ))}
        </ol>
      );
    case "formula":
      return item.display ? <MathTex display tex={item.display} /> : <code>{item.answer}</code>;
    case "numeric":
      return (
        <p className="math-value">
          {formatNumber(item.answer)}
          {item.unit ? ` ${item.unit}` : ""}
        </p>
      );
    case "open":
      return <Markdown source={item.answer} packDir={packDir} />;
    default:
      return null;
  }
}

/** After an exam: every question with the student's answer, the correct one and the explanation. */
export function ExamReview({ pack, packDir, itemIds, answers }: Props) {
  const byId = new Map(pack.items.map((i) => [i.id, i]));
  return (
    <section className="block">
      <h2 className="display-lg">{pl.exam.reviewTitle}</h2>
      <ol className="review">
        {itemIds.map((id, n) => {
          const item = byId.get(id);
          if (!item) return null;
          const a = answers[id];
          const outcome = a?.outcome ?? null;
          const tag =
            outcome === "good"
              ? { cls: "tag-good", text: pl.summary.good }
              : outcome === "almost"
                ? { cls: "tag-xp", text: pl.summary.almost }
                : outcome === "bad"
                  ? { cls: "tag-accent", text: pl.summary.bad }
                  : { cls: "tag-neutral", text: pl.exam.unanswered };
          return (
            <li key={id} className={`review-item review-${outcome ?? "none"}`}>
              <div className="review-head">
                <span className="review-num">{n + 1}.</span>
                <div className="review-q">{item.q && <Markdown source={item.q} packDir={packDir} />}</div>
                <span className={`tag ${tag.cls}`}>{tag.text}</span>
              </div>
              <div className="review-cols">
                <div>
                  <p className="feedback-label">{pl.exam.yourAnswer}</p>
                  {a?.response ? <YourAnswer item={item} response={a.response} pack={pack} packDir={packDir} /> : <p className="muted">{pl.exam.noAnswer}</p>}
                </div>
                {outcome !== "good" && (
                  <div>
                    <p className="feedback-label">{pl.exam.correctAnswer}</p>
                    <CorrectAnswer item={item} pack={pack} packDir={packDir} />
                  </div>
                )}
              </div>
              {item.type === "numeric" && item.solution && outcome !== "good" && (
                <>
                  <p className="feedback-label">{pl.quiz.solution}</p>
                  <Markdown source={item.solution} packDir={packDir} />
                </>
              )}
              {item.explain && (
                <>
                  <p className="feedback-label">{pl.quiz.explanation}</p>
                  <Markdown source={item.explain} packDir={packDir} />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
