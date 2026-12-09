import { describe, expect, it } from "vitest";
import {
  coachContextLocked,
  describeCoachContext,
  selectCoachContext,
  type CoachContextInputs,
  type PublishedBoard,
} from "./coachContext";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const board: PublishedBoard = { fen: START, movesSan: [], orientation: "w" };

function inputs(over: Partial<CoachContextInputs> = {}): CoachContextInputs {
  return {
    live: { fen: START, movesSan: [] },
    review: { fen: START, movesSan: [] },
    isFlipped: false,
    published: { openings: board, puzzles: board, training: board },
    openingFor: () => undefined,
    ...over,
  };
}

describe("coachContextLocked", () => {
  it("locks the live game on both play tabs", () => {
    expect(coachContextLocked(selectCoachContext("vs-computer", inputs()))).toBe(true);
    expect(coachContextLocked(selectCoachContext("pass-play", inputs()))).toBe(true);
  });
  it("locks Game Review (it shows the live game's position)", () => {
    expect(coachContextLocked(selectCoachContext("analysis", inputs()))).toBe(true);
  });
  it("does not lock Tactics, Opening Explorer or drills", () => {
    for (const tab of ["puzzles", "openings", "training"] as const) {
      expect(coachContextLocked(selectCoachContext(tab, inputs()))).toBe(false);
    }
  });
  it("does not lock a tab with no board", () => {
    expect(coachContextLocked(selectCoachContext("openings", inputs({ published: {} })))).toBe(false);
  });
  it("never locks when the app-wide lock is off", () => {
    expect(coachContextLocked(selectCoachContext("vs-computer", inputs()), false)).toBe(false);
  });
});

describe("finished-game label", () => {
  it("says Live game while in progress and Finished game once over", () => {
    expect(describeCoachContext(selectCoachContext("vs-computer", inputs()))).toMatch(/^Live game:/);
    expect(describeCoachContext(selectCoachContext("vs-computer", inputs({ gameOver: true })))).toMatch(/^Finished game:/);
    expect(describeCoachContext(selectCoachContext("pass-play", inputs({ gameOver: true })))).toMatch(/^Finished game:/);
  });
  it("leaves other contexts alone when a game is over", () => {
    expect(describeCoachContext(selectCoachContext("puzzles", inputs({ gameOver: true })))).toMatch(/^Puzzle:/);
    expect(describeCoachContext(selectCoachContext("analysis", inputs({ gameOver: true })))).toMatch(/^Game Review:/);
  });
});
