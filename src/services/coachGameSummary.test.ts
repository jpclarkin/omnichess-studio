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
    expect(t).toContain("- 2... Nc6 (mistake, -12% win chance; engine preferred Nf6)");
    expect(t).toContain("Opponent's biggest errors:\n- opponent 2. Qh5");
    expect(t).not.toMatch(/- 2\. Qh5/);
  });
  it("lists white errors with a number and period", () => {
    expect(summarizeGameForCoach({ report: report(moves), studentColor: "w" })).toContain("- 2. Qh5 (blunder, -30% win chance; engine preferred Nf3)");
  });
  it("caps key moments at 8 keeping the costliest, in game order", () => {
    const many = Array.from({ length: 12 }, (_, i) => mv(i * 2 + 1, `M${i}`, "mistake", 0.05 + i * 0.01));
    const t = summarizeGameForCoach({ report: report(many), studentColor: "w" });
    const listed = t.split("\n").filter((l) => l.startsWith("- ") && /M\d/.test(l));
    expect(listed).toHaveLength(8);
    expect(t).not.toContain("M0 ");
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
