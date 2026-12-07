import { describe, expect, it } from "vitest";
import { computeInsights, conversionCaption } from "../services/insights";
import { buildWeeklyPlan, rankFocusAreas, refreshEvidence } from "../services/coachPlan";
import type { AnalyzedMove, GameAnalysisReport } from "../types/chess";
import type { GameRecord, Outcome } from "../services/gameStore";

function mv(ply: number, color: "w" | "b", evalAfter: number, extra: Partial<AnalyzedMove> = {}): AnalyzedMove {
  return {
    ply, moveNumber: Math.ceil(ply / 2), san: "x", from: "a1", to: "a2", color, fenBefore: "", fenAfter: "",
    evalBefore: 0, evalAfter, grade: "good", bestMoveSan: "", explanation: "", phase: "middlegame",
    scoreBefore: { cp: 0, mate: null }, scoreAfter: { cp: evalAfter, mate: null }, winDrop: 0, accuracy: 90, ...extra,
  };
}

function game(i: number, outcome: Outcome, moves: AnalyzedMove[] | null, color: "w" | "b" = "w"): GameRecord {
  const analysis: GameAnalysisReport | null = moves && {
    whiteAccuracy: 88, blackAccuracy: 88, totalMoves: moves.length, moves, coachOverview: "", blunderPuzzles: [],
    gradeCounts: {
      w: { brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 },
      b: { brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 },
    },
  };
  return {
    id: `lichess:${i}`, platform: "lichess", url: "", endTime: 1_700_000_000_000 + i * 1000, timeClass: "blitz",
    initialSeconds: 300, rated: true, white: { name: "me", rating: 1500 }, black: { name: "opp", rating: 1500 },
    playerColor: color, outcome, termination: "resign", eco: null, openingName: null, pgn: "", analysis,
  };
}

const winning = [mv(1, "w", 50), mv(2, "b", 350)]; // opponent's move leaves you +3.5
const never = [mv(1, "w", 100), mv(2, "b", 150)];

describe("shared improvement stats", () => {
  const games = [
    game(1, "win", winning), // reached +3, won
    game(2, "draw", winning), // reached +3, drew
    game(3, "loss", winning), // reached +3, lost
    game(4, "win", never), // never +3
    game(5, "loss", [mv(1, "w", 400), mv(2, "b", 0)]), // your own move reached +3, lost
    game(6, "loss", [mv(1, "w", 0), mv(2, "b", 0, { scoreAfter: { cp: 0, mate: 3 } })]), // mate for you (white)
    game(7, "win", [mv(1, "w", 0), mv(2, "b", -400)], "b"), // black, +4 for black, won
    game(8, "win", null), // unanalyzed
    game(9, "draw", null),
  ];
  const ins = computeInsights(games);

  it("excludes unanalyzed games and counts them", () => {
    expect(ins.gamesTotal).toBe(9);
    expect(ins.analyzedGames).toBe(7);
    expect(ins.windowGames).toBe(7);
  });
  it("counts draws in the record", () => {
    expect(ins.record).toEqual({ win: 3, loss: 3, draw: 1 });
  });
  it("defines winning as +3 or mate after any ply, converted as won", () => {
    expect(ins.conversion.windowGames).toBe(7);
    expect(ins.conversion.winningGames).toBe(6);
    expect(ins.conversion.converted).toBe(2);
    expect([...ins.conversion.thrown].sort()).toEqual(["lichess:2", "lichess:3", "lichess:5", "lichess:6"]);
  });
  it("Plan evidence and Insights caption state the same figures", () => {
    const caption = conversionCaption(ins.conversion);
    expect(caption).toContain("2 of 6");
    expect(caption).toContain("last 7 analyzed games");
    const area = rankFocusAreas(ins).find((a) => a.id === "conversion");
    expect(area?.evidence).toBe(caption);
  });
  it("refreshes a stale saved plan from live insights", () => {
    const plan = buildWeeklyPlan(ins);
    const stale = { ...plan, focus: plan.focus.map((f) => (f.id === "conversion" ? { ...f, evidence: "79 games reached +3, 39 won" } : f)) };
    const fresh = refreshEvidence(stale, ins);
    const conv = fresh.focus.find((f) => f.id === "conversion");
    expect(conv).toBeDefined();
    expect(conv!.evidence).toBe(conversionCaption(ins.conversion));
  });
});

describe("windowing", () => {
  it("uses only the newest 100 analyzed games for every figure", () => {
    // 100 newest: 60 wins and 40 draws that reached +3; older 30 losses must be ignored.
    const recent = Array.from({ length: 100 }, (_, i) => game(1000 + i, i < 60 ? "win" : "draw", winning));
    const old = Array.from({ length: 30 }, (_, i) => game(i, "loss", winning));
    const ins = computeInsights([...old, ...recent]);
    expect(ins.analyzedGames).toBe(130);
    expect(ins.windowGames).toBe(100);
    expect(ins.record).toEqual({ win: 60, loss: 0, draw: 40 });
    expect(ins.conversion).toMatchObject({ windowGames: 100, winningGames: 100, converted: 60 });
    expect(conversionCaption(ins.conversion)).toContain("last 100 analyzed games");
  });
});
