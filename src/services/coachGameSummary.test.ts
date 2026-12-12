import { describe, expect, it } from "vitest";
import type { AnalyzedMove, GameAnalysisReport, MoveGrade } from "../types/chess";
import { isGameReviewRequest, summarizeGameForCoach } from "./coachGameSummary";
import { aiCoachService, buildTemplateGameReview } from "./aiCoachService";

function mv(ply: number, san: string, grade: MoveGrade, winDrop: number, best = "Qd1"): AnalyzedMove {
  return {
    ply, moveNumber: Math.ceil(ply / 2), san, from: "a1", to: "a2", color: ply % 2 ? "w" : "b",
    fenBefore: "", fenAfter: "", evalBefore: 0, evalAfter: 0, grade, bestMoveSan: best, explanation: "", winDrop,
  };
}
const zero = { brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 };
function report(moves: AnalyzedMove[]): GameAnalysisReport {
  return {
    whiteAccuracy: 81.4, blackAccuracy: 64.2, totalMoves: moves.length, moves,
    gradeCounts: { w: { ...zero, best: 5, blunder: 1 }, b: { ...zero, good: 3, mistake: 2 } },
    coachOverview: "", blunderPuzzles: [],
  };
}

describe("summarizeGameForCoach", () => {
  const moves = [mv(1, "e4", "best", 0), mv(2, "e5", "good", 0.01), mv(3, "Qh5", "blunder", 0.3, "Nf3"), mv(4, "Nc6", "mistake", 0.12, "Nf6"), mv(5, "Bc4", "good", 0)];
  it("states the student's colour, opponent, result and accuracy", () => {
    const t = summarizeGameForCoach({ report: report(moves), studentColor: "w", opponent: { name: "Bob", rating: 1500 }, resultText: "You lost on time", openingName: "C20 King's Pawn" });
    expect(t).toContain("played White against Bob (1500)");
    expect(t).toContain("Result: You lost on time.");
    expect(t).toContain("Opening: C20 King's Pawn.");
    expect(t).toContain("student 81%, opponent 64%");
    expect(t).toContain("1 blunders");
  });
  it("lists the student's errors with ... for Black and the opponent's separately", () => {
    const t = summarizeGameForCoach({ report: report(moves), studentColor: "b" });
    expect(t).toContain("- You (Black): 2... Nc6 (mistake, -12% win chance; engine preferred 2... Nf6)");
    expect(t).toContain("- Opponent (White): 2. Qh5");
    expect(t).toContain("- You (Black): 2... Nc6");
    expect(t).not.toMatch(/- 2\. Qh5/);
  });
  it("lists white errors with a number and period", () => {
    expect(summarizeGameForCoach({ report: report(moves), studentColor: "w" })).toContain("- You (White): 2. Qh5 (blunder, -30% win chance; engine preferred 2. Nf3)");
  });
  it("caps key moments at 8 keeping the costliest, in game order", () => {
    const many = Array.from({ length: 12 }, (_, i) => mv(i * 2 + 1, `M${i}`, "mistake", 0.05 + i * 0.01));
    const t = summarizeGameForCoach({ report: report(many), studentColor: "w" });
    const listed = t.split("\n").filter((l) => l.startsWith("- ") && /M\d/.test(l));
    expect(listed).toHaveLength(8);
    expect(listed.some((l) => l.includes("M0 "))).toBe(false);
    expect(listed[0]).toContain("M4");
    expect(listed[7]).toContain("M11");
  });
  it("says so when the user's side is unknown", () => {
    const t = summarizeGameForCoach({ report: report(moves) });
    expect(t).toContain("no known user side");
    expect(t).toContain("White 81%, Black 64%");
  });
  it("falls back to eval swing without winDrop", () => {
    const m = { ...mv(1, "h4", "mistake", 0), winDrop: undefined, evalBefore: 100, evalAfter: -150 };
    expect(summarizeGameForCoach({ report: report([m]), studentColor: "w" })).toContain("eval swing 2.5 pawns");
  });
});

describe("isGameReviewRequest", () => {
  it.each(["Review this game with me.", "go over my game", "Can you analyze the whole game?", "game review please"])("%s", (t) => {
    expect(isGameReviewRequest(t)).toBe(true);
  });
  it.each(["Why was Qh5 a blunder?", "What should White play here and why?"])("not %s", (t) => {
    expect(isGameReviewRequest(t)).toBe(false);
  });
});

describe("coach with a game summary", () => {
  const summary = summarizeGameForCoach({ report: report([mv(1, "e4", "best", 0), mv(2, "e5", "good", 0), mv(3, "Qh5", "blunder", 0.3, "Nf3")]), studentColor: "w", openingName: "C20 King's Pawn" });
  const ctx = { board: null, engine: { status: "no-board" as const }, studentColor: "w" as const, gameSummary: summary };
  it("system prompt names the side, includes the summary and whole-game instructions", () => {
    const p = aiCoachService.generateSystemPrompt(ctx);
    expect(p).toContain("The student played White");
    expect(p).toContain("Game summary");
    expect(p).toContain("2-3 takeaways");
  });
  it("system prompt without a summary has no whole-game instructions", () => {
    const p = aiCoachService.generateSystemPrompt({ board: null, engine: { status: "no-board" }, studentColor: "b" });
    expect(p).toContain("The student played Black");
    expect(p).not.toContain("takeaways");
  });
  it("template reply reviews the whole game", () => {
    const r = aiCoachService.generateBuiltinResponse("Review this game with me.", ctx);
    expect(r).toContain("Game review");
    expect(r).toContain("C20 King's Pawn");
    expect(r).toContain("2. Qh5");
    expect(r).toBe(buildTemplateGameReview(summary));
  });
  it("template reply for a move question is unchanged", () => {
    expect(aiCoachService.generateBuiltinResponse("Why was Qh5 a blunder?", ctx)).not.toContain("Game review");
  });
  it("suggests the review prompt only when a summary exists", () => {
    const board = { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", movesSan: [], orientation: "w", source: "review" } as never;
    expect(aiCoachService.getSuggestedPrompts({ board, hasGameSummary: true })[0]).toBe("Review this game with me");
    expect(aiCoachService.getSuggestedPrompts({ board })).not.toContain("Review this game with me");
  });
});

describe("move-by-move evaluation table", () => {
  const withEval = (m: AnalyzedMove, cp: number, extra: Partial<AnalyzedMove> = {}): AnalyzedMove => ({ ...m, scoreAfter: { cp, mate: null }, ...extra });
  const opening = [
    withEval(mv(1, "e4", "best", 0, "e4"), 30),
    withEval(mv(2, "c5", "good", 0.01, "e5"), 20),
    withEval(mv(3, "Nf3", "best", 0, "Nf3"), 30),
    withEval(mv(4, "d6", "inaccuracy", 0.05, "e6"), 90),
  ];
  it("lists every ply with grade, signed eval and engine preference only for non-best moves", () => {
    const t = summarizeGameForCoach({ report: report(opening), studentColor: "w" });
    expect(t).toContain("1. e4 * (best, eval after +0.3)");
    expect(t).toContain("1... c5 (good, eval after +0.2; engine's 1... e5 would have kept +0.0)");
    expect(t).toContain("2. Nf3 * (best, eval after +0.3)");
    expect(t).toContain("2... d6 (inaccuracy, eval after +0.9; engine's 2... e6 would have kept +0.0)");
    expect(t).not.toContain("e4 * (best, eval after +0.3;");
  });
  it("formats negative evals and mates from White's point of view", () => {
    const ms = [withEval(mv(1, "e4", "best", 0, "e4"), -150), withEval(mv(2, "Qh4", "best", 0, "Qh4"), 0, { scoreAfter: { cp: 0, mate: 3 } }), withEval(mv(3, "Nc3", "best", 0, "Nc3"), 0, { scoreAfter: { cp: 0, mate: -2 } })];
    const t = summarizeGameForCoach({ report: report(ms), studentColor: "w" });
    expect(t).toContain("(best, eval after -1.5)");
    expect(t).toContain("(best, eval after M3)");
    expect(t).toContain("(best, eval after -M2)");
  });
  it("keeps the move number with the engine choice and uses the best-line eval, not the eval after", () => {
    const ms = [
      withEval(mv(11, "Bg7", "inaccuracy", 0.05, "h6"), 100, { scoreBefore: { cp: 30, mate: null }, evalBefore: 30 }),
      withEval(mv(12, "Qc4", "mistake", 0.2, "Nc4"), 150, { scoreBefore: { cp: 20, mate: null }, evalBefore: 20 }),
    ];
    const t = summarizeGameForCoach({ report: report(ms), studentColor: "w" });
    expect(t).toContain("6. Bg7 * (inaccuracy, eval after +1.0; engine's 6. h6 would have kept +0.3)");
    expect(t).toContain("6... Qc4 (mistake, eval after +1.5; engine's 6... Nc4 would have kept +0.2)");
    expect(t).toContain("NOT a before/after change");
    expect(t).toContain("different piece");
  });
  it("marks only the student's moves, and none when the side is unknown", () => {
    const b = summarizeGameForCoach({ report: report(opening), studentColor: "b" });
    expect(b).toContain("1... c5 * (");
    expect(b).not.toContain("1. e4 *");
    expect(summarizeGameForCoach({ report: report(opening) })).not.toContain(" * (");
  });
  it("averages accuracy by phase per side", () => {
    const ms = [
      { ...mv(1, "e4", "best", 0), phase: "opening" as const, accuracy: 100 },
      { ...mv(2, "e5", "good", 0), phase: "opening" as const, accuracy: 80 },
      { ...mv(3, "Nf3", "good", 0), phase: "opening" as const, accuracy: 90 },
      { ...mv(5, "Qh5", "blunder", 0.3), phase: "middlegame" as const, accuracy: 20 },
    ];
    const t = summarizeGameForCoach({ report: report(ms), studentColor: "w" });
    expect(t).toContain("Accuracy by phase: opening You 95 / Opponent 80, middlegame You 20.");
    expect(buildTemplateGameReview(t)).toContain("**Accuracy by phase**: opening You 95");
  });
  it("lists a 150-ply game in full but trims longer ones to head, non-good moves and tail", () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => withEval(mv(i + 1, `X${i + 1}`, i === 99 ? "blunder" : "good", 0), 10));
    const full = summarizeGameForCoach({ report: report(mk(150)), studentColor: "w" });
    expect(full).toContain("X150 ");
    expect(full).not.toContain("trimmed");
    const t = summarizeGameForCoach({ report: report(mk(200)), studentColor: "w" });
    expect(t).toContain("trimmed");
    expect(t).toContain("X40 ");
    expect(t).not.toContain("X41 ");
    expect(t).toContain("X100 ");
    expect(t).not.toContain("X101 ");
    expect(t).toContain("X181 ");
    expect(t).toContain("X200 ");
    expect(t.split("\n").filter((l) => l === "...")).toHaveLength(2);
  });
  it("tells the model it has evaluations for every move", () => {
    const p = aiCoachService.generateSystemPrompt({ board: null, engine: { status: "no-board" }, studentColor: "w", gameSummary: summarizeGameForCoach({ report: report(opening), studentColor: "w" }) });
    expect(p).toContain("HAVE these evaluations");
  });
  it("is about 25 tokens a ply for a 40-move game", () => {
    const ms = Array.from({ length: 80 }, (_, i) => withEval(mv(i + 1, "Nf3", "good", 0, "Nc3"), 25));
    const t = summarizeGameForCoach({ report: report(ms), studentColor: "w" });
    console.log("40-move summary chars:", t.length, "approx tokens:", Math.round(t.length / 3.5));
    expect(t.length).toBeLessThan(8000);
  });
});

describe("attribution and clocks", () => {
  const ms = [mv(1, "d4", "best", 0), mv(2, "d5", "good", 0), mv(3, "c4", "good", 0), mv(4, "e6", "good", 0)];
  it("states explicitly which marker is the student's and which side that is", () => {
    const t = summarizeGameForCoach({ report: report(ms), studentColor: "b" });
    expect(t).toContain("Moves marked * are YOURS (the student plays Black); unmarked moves are the opponent's (White)");
    expect(t).toContain("Never attribute a * move to the opponent");
    expect(t).toContain("1... d5 * (");
    expect(t).not.toMatch(/1\. d4 \*/);
  });
  it("says no move is marked when the side is unknown", () => {
    const t = summarizeGameForCoach({ report: report(ms) });
    expect(t).toContain("student's side is unknown");
    expect(t).not.toContain("YOURS");
  });
  it("says clock times were not saved when no move has a clock", () => {
    expect(summarizeGameForCoach({ report: report(ms), studentColor: "w" })).toContain("Clock times were not saved for this game");
  });
  it("reports the lowest clock and mistakes made in time trouble", () => {
    const timed = [
      { ...mv(1, "e4", "good", 0), clock: 290 },
      { ...mv(2, "e5", "good", 0), clock: 280 },
      { ...mv(3, "Qh5", "blunder", 0.3), clock: 10 },
      { ...mv(4, "Nc6", "good", 0), clock: 270 },
      { ...mv(5, "Bc4", "mistake", 0.1), clock: 200 },
    ];
    const t = summarizeGameForCoach({ report: report(timed), studentColor: "w", initialSeconds: 300 });
    expect(t).toContain("Clock times are available for 3 of your moves: you had 0:10 left at your lowest, after 2. Qh5");
    expect(t).toContain("1 of your 2 mistakes/blunders/missed wins came in time trouble (under 15s)");
    expect(t).toContain("2. Qh5 at 0:10");
    expect(t).not.toContain("not saved");
  });
});
