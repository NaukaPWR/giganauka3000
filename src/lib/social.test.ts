import { describe, expect, it } from "vitest";
import { pl } from "../i18n/pl";

describe("friends feed notes", () => {
  const n = pl.friends.notes;
  it("are short, neutral lines without gendered verbs", () => {
    const lines = [
      n.flashcards(30, "Fotowoltaika"),
      n.quiz(12, "Wiatr", 75),
      n.review(1, "OZE"),
      n.exam("OZE", "4.0", 72.5),
      n.badge("Setka fiszek"),
      n.level(7),
    ];
    expect(lines).toEqual([
      "30 fiszek z „Fotowoltaika”",
      "quiz z „Wiatr”: 12 pytań, 75%",
      "powtórki z „OZE”: 1 pytanie",
      "kolos z „OZE”: 4.0 (72.5%)",
      "nowa odznaka: Setka fiszek",
      "poziom 7",
    ]);
    for (const l of lines) {
      expect(l.length).toBeLessThanOrEqual(120);
      expect(l).not.toMatch(/\b\w+(ł|ła)\b/);
    }
  });
});
