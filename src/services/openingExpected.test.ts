import { describe, expect, it } from "vitest";
import type { AnalyzedMove } from "../types/chess";
import type { GameRecord } from "./gameTypes";
import { winProb } from "../engine/grading";
import { buildOpeningTree, movesAt } from "./openingTree";
import { computeInsights } from "./insights";
import { aggregateExpected, expectedHeadline, expectedScoreAfterMove12, gapPoints, gapTone, moveExpected } from "./openingExpected";

const mv = (ply: number, evalAfter: number, extra: Partial<AnalyzedMove> = {}) =>
  ({ ply, moveNumber: Math.ceil(ply / 2), color: ply % 2 ? "w" : "b", evalAfter, grade: "good", ...extra }) as unknown as AnalyzedMove;
const upTo = (n: number, at24: Partial<AnalyzedMove> & { evalAfter: number }) =>
  Array.from({ length: n }, (_, i) => (i + 1 === 24 ? mv(24, at24.evalAfter, at24) : mv(i + 1, 0)));

describe("expectedScoreAfterMove12", () => {
  it("uses White's view for White and flips for Black", () => {
    const moves = upTo(30, { evalAfter: 100 });
    expect(expectedScoreAfterMove12(moves, "w")).toBeCloseTo(winProb(100));
    expect(expectedScoreAfterMove12(moves, "b")).toBeCloseTo(1 - winProb(100));
  });
  it("clamps mates via scoreAfter", () => {
    const moves = upTo(30, { evalAfter: 0, scoreAfter: { cp: 0, mate: 3 } });
    expect(expectedScoreAfterMove12(moves, "w")).toBeCloseTo(winProb(1000));
    expect(expectedScoreAfterMove12(moves, "b")).toBeCloseTo(1 - winProb(1000));
    expect(expectedScoreAfterMove12(upTo(30, { evalAfter: -99999 }), "w")).toBeCloseTo(winProb(-1000));
  });
  it("is null for short or missing analysis", () => {
    expect(expectedScoreAfterMove12(upTo(20, { evalAfter: 0 }), "w")).toBeNull();
    expect(expectedScoreAfterMove12(undefined, "w")).toBeNull();
  });
});

describe("aggregation", () => {
  it("averages per-game probabilities, not evals, and skips nulls", () => {
    const a = winProb(900), b = winProb(-900);
    const agg = aggregateExpected([a, b, null]);
    expect(agg.games).toBe(2);
    expect(agg.expected).toBeCloseTo((a + b) / 2);
    expect(aggregateExpected([null])).toEqual({ expected: null, games: 0 });
  });
  it("gap and tone", () => {
    expect(gapPoints(0.4, 0.58)).toBeCloseTo(-18);
    expect(gapPoints(0.4, null)).toBeNull();
    expect(gapTone(-18)).toBe("bad");
    expect(gapTone(12)).toBe("good");
    expect(gapTone(5)).toBe("neutral");
    expect(gapTone(null)).toBe("neutral");
  });
});

describe("expectedHeadline", () => {
  const o = (p: Partial<{ name: string; score: number; expected: number | null; expectedGames: number }>) => ({ name: "Italian Game", score: 0.4, expected: 0.58, expectedGames: 5, ...p });
  it("writes the negative wording", () => {
    expect(expectedHeadline([o({})])).toBe("In the Italian Game you average a 58% expected score after move 12 but score 40%: you give away good positions in this opening.");
  });
  it("writes the positive wording", () => {
    expect(expectedHeadline([o({ score: 0.8, expected: 0.55 })])).toContain("you convert better than the position deserves.");
  });
  it("needs 4 games and a 15 point gap", () => {
    expect(expectedHeadline([o({ expectedGames: 3 })])).toBeNull();
    expect(expectedHeadline([o({ score: 0.45 })])).toBeNull();
    expect(expectedHeadline([o({ expected: null })])).toBeNull();
    expect(expectedHeadline([o({ score: 0.43 })])).not.toBeNull(); // exactly 15
  });
  it("picks the largest gap", () => {
    expect(expectedHeadline([o({ name: "A", score: 0.4 }), o({ name: "B", score: 0.2 })])).toContain("the B");
  });
});

const PGN = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O a6 7. Bb3 Ba7 8. Re1 O-O 9. Nbd2 h6 10. Nf1 Re8 11. Ng3 Be6 12. Bxe6 Rxe6 13. h3 Qd7 *";
const SHORT = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 1-0";
function game(id: string, o: Partial<GameRecord> & { moves?: AnalyzedMove[] | null }): GameRecord {
  const { moves, ...rest } = o;
  return {
    id, platform: "chess.com", url: "", endTime: Number(id.replace(/\D/g, "")), timeClass: "blitz", initialSeconds: 300, rated: false,
    white: { name: "me", rating: 1500 }, black: { name: "op", rating: 1500 }, playerColor: "w", outcome: "win", termination: "",
    eco: "C50", openingName: "Italian Game: Giuoco", pgn: PGN,
    analysis: moves ? ({ moves, whiteAccuracy: 80, blackAccuracy: 80, gradeCounts: { w: { blunder: 0 }, b: { blunder: 0 } } } as unknown as GameRecord["analysis"]) : null,
    ...rest,
  } as GameRecord;
}

describe("Explorer move stats", () => {
  it("accumulates expected per game and excludes short and unanalyzed games", () => {
    const games = [
      game("g1", { moves: upTo(26, { evalAfter: 100 }), outcome: "loss" }),
      game("g2", { moves: upTo(26, { evalAfter: -100 }), outcome: "win" }),
      game("g3", {}), // unanalyzed
      game("g4", { pgn: SHORT, moves: upTo(8, { evalAfter: 0 }) }), // ends before move 12
    ];
    const tree = buildOpeningTree(games, { color: "w" });
    const { moves } = movesAt(tree, "w", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    const e4 = moves.find((m) => m.san === "e4")!;
    expect(e4.games).toBe(4);
    expect(e4.expectedGames).toBe(2);
    const e = moveExpected(e4)!;
    expect(e.expected).toBeCloseTo((winProb(100) + winProb(-100)) / 2);
    expect(e.actual).toBeCloseTo(0.75);
    expect(moveExpected({ games: 1, wins: 0, draws: 0, expectedSum: 0, expectedGames: 0 })).toBeNull();
  });
  it("flips for Black games", () => {
    const g = game("g1", { playerColor: "b", moves: upTo(26, { evalAfter: 100 }) });
    const tree = buildOpeningTree([g]);
    const { moves } = movesAt(tree, "b", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    expect(moveExpected(moves[0])!.expected).toBeCloseTo(1 - winProb(100));
  });
});

describe("Insights openings", () => {
  it("fills expectedScore/expectedGames from games reaching ply 24 only", () => {
    const games = [
      game("g1", { moves: upTo(26, { evalAfter: 300 }), outcome: "loss" }),
      game("g2", { moves: upTo(26, { evalAfter: 300 }), outcome: "loss" }),
      game("g3", { moves: upTo(10, { evalAfter: 0 }), outcome: "win" }),
    ];
    const op = computeInsights(games).openings[0];
    expect(op.games).toBe(3);
    expect(op.expectedGames).toBe(2);
    expect(op.expectedScore).toBeCloseTo(winProb(300));
  });
});
