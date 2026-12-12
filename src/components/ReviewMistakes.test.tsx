import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createRef } from "react";
import { ReviewMistakes, ReviewMistakesEntry } from "./ReviewMistakes";
import type { ReviewGame } from "../services/reviewMistakes";
import type { AnalyzedMove } from "../types/chess";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const mv: AnalyzedMove = {
  ply: 1, moveNumber: 1, san: "a3", uci: "a2a3", from: "a2", to: "a3", color: "w", fenBefore: START, fenAfter: START,
  evalBefore: 50, evalAfter: -150, grade: "blunder", bestMoveSan: "e4", bestMoveUci: "e2e4", explanation: "x", phase: "middlegame",
  scoreBefore: { cp: 50, mate: null }, scoreAfter: { cp: -150, mate: null }, winDrop: 0.2, bestLineSan: ["e4"],
};
const game = (moves: AnalyzedMove[] | null): ReviewGame => ({
  id: "g", playerColor: "w", initialSeconds: 300, white: { name: "me" }, black: { name: "opp" }, endTime: 0, url: "",
  analysis: moves && ({ moves } as ReviewGame["analysis"]),
});
const base = { locked: false, onActiveChange: () => {}, onBoard: () => {}, moveRef: createRef() as never, onOpenMyMistakes: () => {} };

describe("ReviewMistakes entry", () => {
  it("is enabled with the count when there are mistakes", () => {
    const html = renderToStaticMarkup(<ReviewMistakes {...base} game={game([mv])} active={false} />);
    expect(html).toContain("Review my mistakes (1)");
    expect(html).not.toContain(" disabled=");
  });
  it("is disabled with a reserved one-line reason", () => {
    const none = renderToStaticMarkup(<ReviewMistakes {...base} game={game([{ ...mv, grade: "good" }])} active={false} />);
    expect(none).toContain(" disabled=");
    expect(none).toContain("No mistakes to review in this game");
    expect(renderToStaticMarkup(<ReviewMistakes {...base} game={null} active={false} />)).toContain("Open a game from My games");
    expect(renderToStaticMarkup(<ReviewMistakes {...base} game={game([mv])} locked active={false} />)).toContain("Available when your game ends");
    // The reason line is always in the DOM (min height), even when empty.
    const ok = renderToStaticMarkup(<ReviewMistakesEntry count={2} reason={null} onStart={() => {}} />);
    expect(ok).toContain("min-h-4");
    expect(ok).toContain('id="review-mistakes-reason"');
  });
});

describe("ReviewMistakes walkthrough", () => {
  it("shows the step header, the prompt and fixed-height feedback and answer areas", () => {
    const html = renderToStaticMarkup(<ReviewMistakes {...base} game={game([mv])} active />);
    expect(html).toContain("Mistake 1 of 1 - move 1, middlegame - Blunder");
    expect(html).toContain("Find a better move than");
    expect(html).toContain('aria-live="polite"');
    expect(html).toMatch(/data-testid="review-mistakes-feedback"[^>]*min-h-\[3rem\]|min-h-\[3rem\][^>]*data-testid="review-mistakes-feedback"/);
    expect(html).toMatch(/min-h-\[9\.5rem\]/);
    // The engine answer is not in the markup before the user answers.
    expect(html).not.toContain("Engine best");
    expect(html).toContain("Show answer");
    expect(html).toContain("Previous mistake");
    expect(html).toContain("Exit review");
  });
});
