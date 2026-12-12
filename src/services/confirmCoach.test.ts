import { describe, expect, it } from "vitest";
import type { AnalyzedMove, GameAnalysisReport, MoveGrade } from "../types/chess";
import { summarizeGameForCoach } from "./coachGameSummary";
import type { ConfirmResult } from "./confirmSearch";

function mv(ply: number, san: string, grade: MoveGrade, winDrop: number, best: string): AnalyzedMove {
  return { ply, moveNumber: Math.ceil(ply / 2), san, from: "a1", to: "a2", color: ply % 2 ? "w" : "b", fenBefore: "", fenAfter: "", evalBefore: 0, evalAfter: 0, grade, bestMoveSan: best, explanation: "", winDrop };
}
const zero = { brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 };
const report = (moves: AnalyzedMove[]): GameAnalysisReport => ({ whiteAccuracy: 80, blackAccuracy: 70, totalMoves: moves.length, moves, gradeCounts: { w: zero, b: zero }, coachOverview: "", blunderPuzzles: [] });
const conf = (ply: number, status: ConfirmResult["status"], bestSan: string): ConfirmResult => ({
  id: `g1#${ply}`, gameId: "g1", ply, fen: "", depth: 18, bestUci: "", bestSan, bestLineSan: [bestSan], bestScore: { cp: 0, mate: null }, playedScore: { cp: 0, mate: null },
  playedRank: null, confirmedDrop: 0.2, confirmedGrade: "mistake", status, engine: "SF", checkedAt: 1,
});

describe("coach summary with confirmations", () => {
  const moves = [mv(1, "e4", "best", 0, "e4"), mv(3, "Qh5", "blunder", 0.3, "Nf3"), mv(5, "Qxb7", "mistake", 0.12, "Nc3")];
  it("uses the confirmed best move and marks the depth", () => {
    const t = summarizeGameForCoach({ report: report(moves), studentColor: "w", gameId: "g1", confirmed: new Map([["g1#3", conf(3, "confirmed", "d4")]]) });
    expect(t).toContain("Qh5 (blunder, -30% win chance; engine preferred 2. d4 (depth 18))");
    expect(t).toContain("engine preferred 3. Nc3)");
  });
  it("skips softened and reversed moments", () => {
    const t = summarizeGameForCoach({ report: report(moves), studentColor: "w", gameId: "g1", confirmed: new Map([["g1#3", conf(3, "softened", "Nf3")], ["g1#5", conf(5, "reversed", "Qxb7")]]) });
    expect(t).not.toContain("- You (White): 2. Qh5");
    expect(t).not.toContain("- You (White): 3. Qxb7");
    expect(t).toContain("Key moments: the student made no mistakes");
  });
  it("unchanged without confirmations", () => {
    const t = summarizeGameForCoach({ report: report(moves), studentColor: "w" });
    expect(t).toContain("- You (White): 2. Qh5 (blunder, -30% win chance; engine preferred 2. Nf3)");
  });
});
