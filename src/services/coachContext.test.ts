import { describe, expect, it } from "vitest";
import {
  coachContextLocked,
  coachThreadKey,
  coachThreadTitle,
  describeReviewMove,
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

describe("review move label (lock)", () => {
  const extras = { moveNumber: 2, playedMove: { san: "Nc6", grade: "best" }, engineMove: { san: "Nc6" } };
  it("names only the move while locked", () => {
    expect(describeReviewMove(extras, true)).toBe("Reviewing Move 2: Nc6");
  });
  it("includes grade and engine move when unlocked", () => {
    expect(describeReviewMove(extras, false)).toBe("Reviewing Move 2: Nc6 (best) vs Nc6★");
  });
  it("shows just the move when only reviewSan is given", () => {
    expect(describeReviewMove({ moveNumber: 2, reviewSan: "Nc6" }, true)).toBe("Reviewing Move 2: Nc6");
  });
  it("is null with no played move", () => {
    expect(describeReviewMove({}, false)).toBeNull();
  });
});

describe("puzzle labels and threads", () => {
  const labeled = { ...board, label: "Endgame · Short" };
  it("labels a puzzle with its theme and title", () => {
    const c = selectCoachContext("puzzles", inputs({ published: { puzzles: labeled } }));
    expect(describeCoachContext(c)).toBe("Puzzle: Endgame · Short (White to move)");
  });
  it("gives each context its own thread key and title", () => {
    const p = selectCoachContext("puzzles", inputs({ published: { puzzles: labeled } }));
    const g = selectCoachContext("vs-computer", inputs({ gameOver: true }));
    const g2 = selectCoachContext("vs-computer", inputs());
    expect(coachThreadKey(p)).not.toBe(coachThreadKey(g));
    expect(coachThreadKey(g)).not.toBe(coachThreadKey(g2));
    expect(coachThreadTitle(p)).toBe("Puzzle: Endgame · Short");
    expect(coachThreadTitle(g)).toBe("Finished game");
    expect(coachThreadKey(null)).toBe("none");
  });
});
