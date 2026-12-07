import { describe, expect, it } from "vitest";
import { describeRefutation, puzzleRatingDelta } from "../services/puzzleFeedback";
import { puzzleService } from "../services/puzzleService";

describe("puzzle rating rule", () => {
  it("rated puzzles gain on a solve and lose on a miss", () => {
    expect(puzzleRatingDelta(true, true)).toBe(12);
    expect(puzzleRatingDelta(false, true)).toBe(-8);
  });
  it("unrated puzzles (Lichess Daily) never change the rating", () => {
    expect(puzzleRatingDelta(true, false)).toBe(0);
    expect(puzzleRatingDelta(false, false)).toBe(0);
  });
  it("recordResult leaves the rating alone when unrated but still counts the attempt", () => {
    const before = puzzleService.getStats();
    const after = puzzleService.recordResult("daily-test", false, false);
    expect(after.rating).toBe(before.rating);
    expect(after.failedCount).toBe(before.failedCount + 1);
    const rated = puzzleService.recordResult("rated-test", false);
    expect(rated.rating).toBe(Math.max(500, before.rating - 8));
  });
});

describe("describeRefutation", () => {
  it("names what the move allowed", () => {
    expect(describeRefutation("Kh1", "Qxh2#")).toContain("allowed checkmate");
    expect(describeRefutation("Nf3", "Bxf3")).toContain("allowed a capture");
    expect(describeRefutation("a3", "Qh4+")).toContain("allowed check");
    expect(describeRefutation("a3", "Nf6")).toContain("better reply");
    expect(describeRefutation("a3", "Nf6")).toContain("Nf6");
  });
});
