import { describe, it, expect } from "vitest";
import { engineHelpLocked, gradeForDisplay } from "./engineHelpLock";

describe("engineHelpLocked", () => {
  it("locks a live vs-computer game in progress", () => {
    expect(engineHelpLocked({ liveMode: "vs-computer", gameOver: false, openedForReview: false })).toBe(true);
  });
  it("locks a live pass-and-play game in progress", () => {
    expect(engineHelpLocked({ liveMode: "pass-play", gameOver: false, openedForReview: false })).toBe(true);
  });
  it("unlocks when the game is over", () => {
    expect(engineHelpLocked({ liveMode: "vs-computer", gameOver: true, openedForReview: false })).toBe(false);
    expect(engineHelpLocked({ liveMode: "pass-play", gameOver: true, openedForReview: false })).toBe(false);
  });
  it("unlocks a stored game opened for review", () => {
    expect(engineHelpLocked({ liveMode: null, gameOver: true, openedForReview: true })).toBe(false);
    expect(engineHelpLocked({ liveMode: "vs-computer", gameOver: false, openedForReview: true })).toBe(false);
  });
  it("unlocks a loaded PGN", () => {
    expect(engineHelpLocked({ liveMode: null, gameOver: true, openedForReview: false })).toBe(false);
  });
  it("unlocks when no game was started", () => {
    expect(engineHelpLocked({ liveMode: null, gameOver: false, openedForReview: false })).toBe(false);
  });
  it("does not lock non-game modes", () => {
    expect(engineHelpLocked({ liveMode: "puzzles", gameOver: false, openedForReview: false })).toBe(false);
  });
});

describe("gradeForDisplay", () => {
  it("hides grades while locked and keeps them otherwise", () => {
    expect(gradeForDisplay("inaccuracy", true)).toBeUndefined();
    expect(gradeForDisplay("best", true)).toBeUndefined();
    expect(gradeForDisplay("inaccuracy", false)).toBe("inaccuracy");
    expect(gradeForDisplay(undefined, false)).toBeUndefined();
  });
});
