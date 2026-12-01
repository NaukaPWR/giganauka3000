import { pl } from "../i18n/pl";
import { formatNumber } from "../lib/mathcheck";
import type { ExamResponse, Item, Pack } from "../lib/types";
import type { ExamAnswer } from "../screens/Exam";
import { Markdown } from "./Markdown";
import { MathTex } from "./MathTex";

interface Props {
  pack: Pack;
  packDir: string;
  itemIds: string[];
  answers: Record<string, ExamAnswer>;
}

function YourAnswer({ item, response, packDir }: { item: Item; response: ExamResponse; packDir: string }) {
  switch (response.type) {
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

function CorrectAnswer({ item, packDir }: { item: Item; packDir: string }) {
  switch (item.type) {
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
                  {a?.response ? <YourAnswer item={item} response={a.response} packDir={packDir} /> : <p className="muted">{pl.exam.noAnswer}</p>}
                </div>
                {outcome !== "good" && (
                  <div>
                    <p className="feedback-label">{pl.exam.correctAnswer}</p>
                    <CorrectAnswer item={item} packDir={packDir} />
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
