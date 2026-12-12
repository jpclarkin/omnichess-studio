import { describe, expect, it } from "vitest";
import type { AnalyzedMove, GameAnalysisReport } from "../types/chess";
import type { GameRecord } from "./gameStore";
import { classifyMistake, computeInsights, type MistakeExample } from "./insights";
import { filterDrills, motifCounts, typeCounts } from "./drillFilter";
import { parseImproveState, resolveShowFilter } from "./improveState";
import { summarizeGameForCoach } from "./coachGameSummary";
import { MIN_TAGGED_FOR_CARD, tacticsCardRows } from "./tacticMotifs";

function move(p: Partial<AnalyzedMove>): AnalyzedMove {
  return {
    ply: 1, moveNumber: 30, san: "Kf1", from: "e1", to: "f1", color: "w", fenBefore: "", fenAfter: "",
    evalBefore: 0, evalAfter: 0, grade: "blunder", bestMoveSan: "", explanation: "", phase: "middlegame",
    scoreBefore: { cp: 0, mate: null }, scoreAfter: { cp: -500, mate: null }, winDrop: 0.4, accuracy: 10, ...p,
  };
}

function game(i: number, moves: AnalyzedMove[]): GameRecord {
  const z = { brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 };
  const report: GameAnalysisReport = { whiteAccuracy: 70, blackAccuracy: 80, totalMoves: moves.length, moves, coachOverview: "", blunderPuzzles: [], gradeCounts: { w: z, b: z } };
  return {
    id: `lichess:${i}`, platform: "lichess", url: "", endTime: 1_700_000_000_000 + i * 1000, timeClass: "blitz", initialSeconds: 300, rated: true,
    white: { name: "me", rating: 1500 }, black: { name: "opp", rating: 1500 }, playerColor: "w", outcome: "loss", termination: "resign",
    eco: "C50", openingName: "Italian Game", pgn: "", analysis: report,
  };
}

// Free queen on d5 that the player ignored.
const missedQueen = move({
  fenBefore: "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1",
  fenAfter: "4k3/8/8/3q4/8/8/8/3R1K2 b - - 1 1",
  bestLineSan: ["Rxd5"],
  bestMoveSan: "Rxd5",
});
// A plain positional slip: the best line wins nothing.
const quiet = move({
  ply: 3,
  fenBefore: "4k3/8/8/8/8/8/8/4K3 w - - 0 1",
  fenAfter: "4k3/8/8/8/8/8/8/5K2 b - - 1 1",
  bestLineSan: ["Kd1"],
  bestMoveSan: "Kd1",
  scoreAfter: { cp: -50, mate: null },
});

describe("computeInsights motif tagging", () => {
  const ins = computeInsights([game(1, [missedQueen, quiet])]);
  const byPly = (ply: number) => ins.mistakes.find((m) => m.ply === ply)!;

  it("tags a missed tactic with the motif of the better move", () => {
    expect(classifyMistake(missedQueen)).toBe("missed_tactic");
    expect(byPly(1).motif).toBe("hangingPiece");
    expect(byPly(1).motifs).toEqual(["hangingPiece"]);
  });

  it("leaves untaggable mistakes without a motif", () => {
    expect(byPly(3).type).not.toBe("missed_tactic");
    expect(byPly(3).motif).toBeUndefined();
    expect(byPly(3).motifs).toBeUndefined();
  });

  it("is stable across recomputation (memoized)", () => {
    const again = computeInsights([game(1, [missedQueen, quiet])]);
    expect(again.mistakes.find((m) => m.ply === 1)!.motif).toBe("hangingPiece");
  });
});

const ex = (id: string, motif?: MistakeExample["motif"], grade: MistakeExample["grade"] = "blunder"): MistakeExample =>
  ({ id, grade, type: "missed_tactic", motif, motifs: motif ? [motif] : undefined, timeTrouble: false }) as MistakeExample;

describe("motif filter and counts", () => {
  const src = { mistakes: [ex("a", "fork"), ex("b", "fork", "mistake"), ex("c", "pin"), ex("d")], inaccuracies: [ex("e", "fork", "inaccuracy")] };

  it("filters to one motif and keeps Grade behaviour", () => {
    expect(filterDrills(src, { grade: "all", motif: "fork" }).map((m) => m.id)).toEqual(["a", "b"]);
    expect(filterDrills(src, { grade: "blunder", motif: "fork" }).map((m) => m.id)).toEqual(["a"]);
    expect(filterDrills(src, { grade: "all", motif: "fork", inaccuracies: true }).map((m) => m.id)).toEqual(["a", "b", "e"]);
    expect(filterDrills(src, { grade: "all" })).toHaveLength(4);
  });

  it("respects the Due filter", () => {
    const due = { progress: { a: { attempts: 1, solved: 1, dueAt: 9_999 } } as never, now: 100 };
    expect(filterDrills(src, { grade: "all", motif: "fork", due }).map((m) => m.id)).toEqual(["b"]);
  });

  it("counts tagged drills per motif for the current grade", () => {
    expect(motifCounts(src, "all")).toEqual({ fork: 2, pin: 1 });
    expect(motifCounts(src, "blunder")).toEqual({ fork: 1, pin: 1 });
    expect(typeCounts(src, "all").missed_tactic).toBe(4);
  });

  it("round-trips and resolves the motif Show filter", () => {
    const raw = JSON.stringify({ tab: "drills", filter: { kind: "motif", id: "fork" } });
    expect(parseImproveState(raw).filter).toEqual({ kind: "motif", id: "fork" });
    expect(parseImproveState(JSON.stringify({ filter: { kind: "motif", id: "bogus" } })).filter).toEqual({ kind: "all" });
    expect(resolveShowFilter({ kind: "motif", id: "fork" }, [], {}, [], { fork: 2 })).toEqual({ kind: "motif", id: "fork" });
    expect(resolveShowFilter({ kind: "motif", id: "fork" }, [], {}, [], {})).toEqual({ kind: "all" });
  });
});

describe("tacticsCardRows", () => {
  const tagged = (n: number, motif: MistakeExample["motif"]) => Array.from({ length: n }, () => ({ motif }));

  it("hides the card below the threshold", () => {
    expect(tacticsCardRows(tagged(MIN_TAGGED_FOR_CARD - 1, "fork"))).toBeNull();
    expect(tacticsCardRows([...tagged(4, "fork"), ...tagged(10, "other")])).toBeNull(); // "other" does not count
    expect(tacticsCardRows([])).toBeNull();
  });

  it("lists counts most frequent first with Lichess links", () => {
    const rows = tacticsCardRows([...tagged(3, "fork"), ...tagged(2, "backRankMate"), ...tagged(1, "pin"), ...tagged(4, "other")])!;
    expect(rows.map((r) => `${r.label} ${r.count}`)).toEqual(["Forks 3", "Back-rank mates 2", "Pins 1"]);
    expect(rows[0].url).toBe("https://lichess.org/training/fork");
    expect(rows[1].url).toBe("https://lichess.org/training/backRankMate");
  });
});

describe("coach game summary", () => {
  it("adds the missed motif to key-moment lines", () => {
    const report = { whiteAccuracy: 50, blackAccuracy: 50, totalMoves: 1, moves: [missedQueen], coachOverview: "", blunderPuzzles: [], gradeCounts: { w: {}, b: {} } } as unknown as GameAnalysisReport;
    const text = summarizeGameForCoach({ report, studentColor: "w" });
    expect(text).toMatch(/engine preferred.*\(missed hanging piece\)/);
  });
});
