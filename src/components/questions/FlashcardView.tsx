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
  sectionTitle?: string;
  /** When each rating sends the card back, e.g. "za 4 dni". */
  rateHints?: Record<Outcome, string>;
  onRate: (o: Outcome) => void;
}

export function FlashcardView({ item, packDir, sectionTitle, rateHints, onRate }: Props) {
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
        className={flipped ? "flashcard flipped" : "flashcard"}
        role="button"
        tabIndex={0}
        aria-pressed={flipped}
        aria-label={pl.flashcards.flipLabel}
        onClick={() => setFlipped((f) => !f)}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            setFlipped((f) => !f);
          }
        }}
      >
        <div className="flashcard-top">
          <span>{sectionTitle}</span>
          <span>{flipped ? pl.flashcards.back : pl.flashcards.front}</span>
        </div>
        <div className="flashcard-body">
          <div className="flashcard-front">
            <Markdown source={item.front} packDir={packDir} />
          </div>
          {item.image && <img className="question-image" src={packFileUrl(packDir, item.image)} alt="" />}
          {flipped && (
            <div className="flashcard-back">
              <Markdown source={item.back} packDir={packDir} />
            </div>
          )}
        </div>
        {!flipped && <div className="flashcard-hint">{pl.flashcards.flipHint}</div>}
      </div>
      {flipped ? (
        <>
          <RateButtons onRate={onRate} hints={rateHints} />
          <p className="hint hint-center">{pl.flashcards.rateHint}</p>
        </>
      ) : (
        <div className="study-actions study-actions-center">
          <button type="button" className="btn btn-primary btn-lg" onClick={() => setFlipped(true)}>
            {pl.flashcards.flip} <kbd>␣</kbd>
          </button>
        </div>
      )}
    </>
  );
}
