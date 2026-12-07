import { describe, expect, it } from "vitest";
import { hintHighlights, hintMoveFor, nextHintTier, solveCountsForRating } from "../services/puzzleHints";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("puzzle hints", () => {
  it("derives from/to from the solution move for the current position", () => {
    expect(hintMoveFor(START, "Nf3")).toEqual({ from: "g1", to: "f3", san: "Nf3" });
    expect(hintMoveFor(START, "e4")).toMatchObject({ from: "e2", to: "e4" });
  });
  it("returns null for an illegal or missing move", () => {
    expect(hintMoveFor(START, "Qh5")).toBeNull();
    expect(hintMoveFor(START, undefined)).toBeNull();
  });
  it("reveals one tier at a time: piece, then target, then the move", () => {
    const m = hintMoveFor(START, "Nf3");
    expect(hintHighlights(m, 0)).toEqual({});
    expect(hintHighlights(m, 1)).toEqual({ from: "g1" });
    expect(hintHighlights(m, 2)).toEqual({ from: "g1", to: "f3" });
    expect(hintHighlights(m, 3)).toEqual({ from: "g1", to: "f3" });
    expect(nextHintTier(0)).toBe(1);
    expect(nextHintTier(2)).toBe(3);
    expect(nextHintTier(3)).toBe(3);
  });
  it("a solve with a hint does not count for rating", () => {
    expect(solveCountsForRating(false)).toBe(true);
    expect(solveCountsForRating(true)).toBe(false);
  });
});
