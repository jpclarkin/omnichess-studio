import { describe, it, expect } from "vitest";
import { legalMoveCount, linesShortfallNotice, needsLiveLines } from "../engine/reviewLines";

describe("needsLiveLines", () => {
  it("is false when the saved lines already cover the selection", () => {
    expect(needsLiveLines(2, 1, 20)).toBe(false);
    expect(needsLiveLines(2, 2, 20)).toBe(false);
  });
  it("is true when the selection exceeds the saved lines and moves exist", () => {
    expect(needsLiveLines(2, 3, 20)).toBe(true);
  });
  it("is false when the position has no more legal moves than saved lines", () => {
    expect(needsLiveLines(2, 3, 2)).toBe(false);
    expect(needsLiveLines(1, 3, 1)).toBe(false);
  });
});

describe("linesShortfallNotice", () => {
  it("is null when enough lines are shown", () => {
    expect(linesShortfallNotice(3, 3, 30)).toBeNull();
  });
  it("explains a legal-move limit", () => {
    expect(linesShortfallNotice(2, 3, 2)).toBe("Only 2 legal moves in this position.");
    expect(linesShortfallNotice(1, 3, 1)).toBe("Only 1 legal move in this position.");
  });
  it("falls back to a generic message otherwise", () => {
    expect(linesShortfallNotice(2, 3, 25)).toBe("The engine returned 2 of 3 lines.");
  });
});

describe("legalMoveCount", () => {
  it("counts legal moves", () => {
    expect(legalMoveCount("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")).toBe(20);
    expect(legalMoveCount("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1")).toBe(0);
    expect(legalMoveCount("garbage")).toBe(0);
  });
});
