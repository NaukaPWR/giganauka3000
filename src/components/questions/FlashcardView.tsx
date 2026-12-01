import { useState } from "react";
import { pl } from "../../i18n/pl";
import { packFileUrl } from "../../lib/api";
import type { FlashcardItem, Outcome } from "../../lib/types";
import { isInteractive, useKeys } from "../../lib/useKeys";
import { Markdown } from "../Markdown";
import { RateButtons } from "./RateButtons";

interface Props {
  item: FlashcardItem;
  packDir: string;
  onRate: (o: Outcome) => void;
}

export function FlashcardView({ item, packDir, onRate }: Props) {
  const [flipped, setFlipped] = useState(false);

  useKeys((e) => {
    if (e.key === " " && !isInteractive(e.target)) {
      setFlipped((f) => !f);
      return true;
    }
  });

  return (
    <>
      <div
        className="card flashcard"
        role="button"
        tabIndex={0}
        aria-pressed={flipped}
        onClick={() => setFlipped((f) => !f)}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            setFlipped((f) => !f);
          }
        }}
      >
        <div className="flashcard-side">{pl.flashcards.front}</div>
        <div className="flashcard-front">
          <Markdown source={item.front} packDir={packDir} />
        </div>
        {item.image && <img className="question-image" src={packFileUrl(packDir, item.image)} alt="" />}
        {flipped && (
          <div className="flashcard-back">
            <div className="flashcard-side">{pl.flashcards.back}</div>
            <Markdown source={item.back} packDir={packDir} />
          </div>
        )}
      </div>
      <p className="flashcard-hint">{flipped ? pl.flashcards.rateHint : pl.flashcards.flipHint}</p>
      {flipped ? (
        <RateButtons onRate={onRate} />
      ) : (
        <div className="study-actions" style={{ justifyContent: "center" }}>
          <button type="button" className="btn btn-primary" onClick={() => setFlipped(true)}>
            {pl.flashcards.flip} <kbd>␣</kbd>
          </button>
        </div>
      )}
    </>
  );
}
