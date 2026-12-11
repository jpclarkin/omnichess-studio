import { describe, expect, it } from "vitest";
import { hintHighlights, hintMoveFor, hintText, nextHintTier, solveCountsForRating } from "../services/puzzleHints";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("puzzle hints", () => {
  it("derives from/to from the solution move for the current position", () => {
    expect(hintMoveFor(START, "Nf3")).toEqual({ from: "g1", to: "f3", san: "Nf3", piece: "n" });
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

describe("hintText", () => {
  const move = hintMoveFor("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "Nf3");
  it("goes piece, then square, then the move", () => {
    expect(hintText(move, 1)).toBe("Look at your knight on g1.");
    expect(hintText(move, 2)).toBe("Look at what can happen on f3.");
    expect(hintText(move, 3)).toBe("Play Nf3.");
  });
  it("step 2 does not name the full move", () => {
    const t = hintText(move, 2);
    expect(t).not.toContain("g1");
    expect(t).not.toMatch(/Nf3|move the piece/i);
  });
  it("falls back when the move is unknown", () => {
    expect(hintText(null, 1)).toMatch(/checks, captures/);
  });
});
