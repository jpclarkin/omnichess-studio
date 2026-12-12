import { describe, expect, it } from "vitest";
import {
  coachContextLocked,
  coachThreadKey,
  coachThreadTitle,
  describeReviewMove,
  describeCoachContext,
  selectCoachContext,
  type CoachContext,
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

describe("describeCoachContext fallback name", () => {
  const ctxFor = (fen: string, movesSan: string[] = []) => ({ tab: "vs-computer", fen, movesSan, orientation: "w", source: "live-game", gameOver: true }) as unknown as Parameters<typeof describeCoachContext>[0];

  it("keeps 'starting position' for the real start", () => {
    expect(describeCoachContext(ctxFor(START))).toBe("Finished game: starting position (White to move)");
  });
  it("names a retried mid-game position by move number", () => {
    const fen = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 9";
    expect(describeCoachContext(ctxFor(fen))).toBe("Finished game: position at move 9 (White to move)");
  });
  it("uses move number for black to move too", () => {
    expect(describeCoachContext(ctxFor("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"))).toBe("Finished game: position at move 1 (Black to move)");
  });
  it("falls back to current position with moves, or without a move number", () => {
    expect(describeCoachContext(ctxFor(START, ["e4"]))).toContain("current position");
    expect(describeCoachContext(ctxFor("8/8/8/8/8/8/8/K6k w - -"))).toContain("current position");
  });
  it("prefers explicit labels and opening names", () => {
    expect(describeCoachContext(ctxFor("8/8/8/8/8/8/8/K6k w - - 0 9"), "Retry")).toContain("Retry");
  });
});

describe("coachThreadKey with a thread id", () => {
  const base: CoachContext = { tab: "puzzles", fen: "8/8/8/8/8/8/8/K6k w - - 0 1", movesSan: [], orientation: "w", source: "puzzle" };
  it("keeps one thread when the label changes but the id stays", () => {
    expect(coachThreadKey({ ...base, label: "Endgame", threadId: "p1" })).toBe(coachThreadKey({ ...base, label: "Endgame · Fork", threadId: "p1" }));
  });
  it("starts a new thread for a different puzzle", () => {
    expect(coachThreadKey({ ...base, label: "Endgame", threadId: "p1" })).not.toBe(coachThreadKey({ ...base, label: "Endgame", threadId: "p2" }));
  });
  it("falls back to the label without an id", () => {
    expect(coachThreadKey({ ...base, label: "A" })).not.toBe(coachThreadKey({ ...base, label: "B" }));
  });
});

describe("engine-line preview label", () => {
  const FEN34 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 34";
  it("labels a previewed engine line instead of a game position", () => {
    const ctx = selectCoachContext("analysis", inputs({ review: { fen: FEN34, movesSan: [] }, reviewPreview: true }));
    expect(ctx?.preview).toBe(true);
    expect(describeCoachContext(ctx)).toBe("Previewing engine line (move 34) (Black to move)");
  });
  it("keeps the normal label when not previewing", () => {
    const ctx = selectCoachContext("analysis", inputs({ review: { fen: FEN34, movesSan: [] } }));
    expect(ctx?.preview).toBeUndefined();
    expect(describeCoachContext(ctx)).toBe("Game Review: position at move 34 (Black to move)");
  });
  it("tells the model the preview is hypothetical", async () => {
    const { aiCoachService } = await import("./aiCoachService");
    const ctx = selectCoachContext("analysis", inputs({ review: { fen: FEN34, movesSan: [] }, reviewPreview: true }));
    expect(aiCoachService.generateSystemPrompt({ board: ctx, engine: { status: "no-board" } })).toContain("PREVIEW of an engine line");
  });
});
