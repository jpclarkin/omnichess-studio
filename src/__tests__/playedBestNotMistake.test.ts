import { describe, expect, it } from "vitest";
import { computeInsights } from "../services/insights";
import { displayGrade, isEngineTopFlagged, ENGINE_TOP_MOVE_NOTE } from "../engine/gradeDisplay";
import { explanationForDisplay } from "../engine/reviewDisplay";
import { summarizeGameForCoach } from "../services/coachGameSummary";
import { whyMovePrompt } from "../services/coachPrompts";
import type { AnalyzedMove, GameAnalysisReport, MoveGrade } from "../types/chess";
import type { GameRecord } from "../services/gameStore";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function move(p: Partial<AnalyzedMove>): AnalyzedMove {
  return {
    ply: 2, moveNumber: 20, san: "Qxb2", uci: "d4b2", from: "d4", to: "b2", color: "b", fenBefore: START, fenAfter: START,
    evalBefore: -50, evalAfter: 150, grade: "missed_win", bestMoveSan: "Qxb2", bestMoveUci: "d4b2", explanation: "",
    phase: "middlegame", scoreBefore: { cp: -50, mate: null }, scoreAfter: { cp: 150, mate: null }, winDrop: 0.3, accuracy: 20,
    bestLineSan: ["Qxb2", "Ne5"], ...p,
  };
}

function game(i: number, moves: AnalyzedMove[]): GameRecord {
  const z = { brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 };
  const report: GameAnalysisReport = {
    whiteAccuracy: 70, blackAccuracy: 80, totalMoves: moves.length, moves, coachOverview: "", blunderPuzzles: [],
    gradeCounts: { w: { ...z }, b: { ...z, missed_win: 1 } },
  };
  return {
    id: `lichess:${i}`, platform: "lichess", url: "", endTime: 1_700_000_000_000 + i * 1000, timeClass: "blitz",
    initialSeconds: 300, rated: true, white: { name: "opp", rating: 1500 }, black: { name: "me", rating: 1500 },
    playerColor: "b", outcome: "loss", termination: "resign", eco: "C50", openingName: "Italian Game",
    pgn: "", analysis: report,
  };
}

describe("engine-top move graded as an error (screenshot regression)", () => {
  it("computeInsights skips top-move mistakes of all three grades and inaccuracies", () => {
    const flagged = (["missed_win", "blunder", "mistake", "inaccuracy"] as MoveGrade[]).map((grade, i) => move({ ply: 2 + 2 * i, grade }));
    const ordinary = move({ ply: 12, san: "Qa5", uci: "d4a5", grade: "blunder", bestMoveSan: "Qxb2", bestMoveUci: "d4b2" });
    const ins = computeInsights([game(1, [...flagged, ordinary])]);
    expect(ins.mistakes.map((m) => m.playedSan)).toEqual(["Qa5"]);
    expect(ins.inaccuracies).toHaveLength(0);
    expect(ins.totalMistakes).toBe(1);
    expect(ins.engineTopMoveFlags).toBe(4);
    expect(ins.mistakes.every((m) => m.playedSan !== m.bestSan)).toBe(true);
    expect(Object.values(ins.mistakeCounts).reduce((a, b) => a + b, 0)).toBe(1);
    expect(ins.phase.middlegame.errorsPer100).toBeCloseTo((1 / 5) * 100, 5);
  });
  it("leaves ordinary moves identical", () => {
    const ordinary = move({ san: "Qa5", uci: "d4a5", grade: "blunder" });
    const ins = computeInsights([game(1, [ordinary])]);
    expect(ins.mistakes).toHaveLength(1);
    expect(ins.engineTopMoveFlags).toBe(0);
  });
  it("falls back to SAN when bestMoveUci is missing (old stored analyses)", () => {
    const old = move({ uci: undefined, bestMoveUci: undefined });
    expect(computeInsights([game(1, [old])]).mistakes).toHaveLength(0);
  });
});

describe("review display helper", () => {
  it("shows an engine-top error as best with a note and no 'better move' text", () => {
    const m = move({ fenBefore: START });
    expect(isEngineTopFlagged(m)).toBe(true);
    expect(displayGrade(m)).toBe("best");
    const text = explanationForDisplay(m);
    expect(text).toContain(ENGINE_TOP_MOVE_NOTE);
    expect(text).not.toMatch(/better|was the move|kept the win/);
  });
  it("keeps real errors as stored", () => {
    const m = move({ san: "Qa5", uci: "d4a5" });
    expect(isEngineTopFlagged(m)).toBe(false);
    expect(displayGrade(m)).toBe("missed_win");
  });
});

describe("coach summary", () => {
  const z = { brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 };
  const moves = [move({ ply: 2 }), move({ ply: 4, san: "Qa5", uci: "d4a5", grade: "blunder" })];
  const report: GameAnalysisReport = {
    whiteAccuracy: 70, blackAccuracy: 80, totalMoves: 4, moves, coachOverview: "", blunderPuzzles: [],
    gradeCounts: { w: { ...z }, b: { ...z, missed_win: 1, blunder: 1 } },
  };
  it("omits top-move 'errors' from key moments and the table says best", () => {
    const t = summarizeGameForCoach({ report, studentColor: "b" });
    expect(t).not.toMatch(/Qxb2 \((missed win|blunder)/);
    expect(t).toContain("Qa5 (blunder");
    expect(t).toContain("20... Qxb2 * (best, eval after +1.5)");
    expect(t).toContain("Student moves: 1 best, 1 blunders.");
  });
  it("does not offer an error prompt for the move", () => {
    expect(whyMovePrompt("Qxb2", "best")).toBe("Why is Qxb2 the best move?");
  });
});
