import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { MIN_REPEATED_LEAK, buildOpeningTree, firstMoves, formatMove, movesAt, moveScore, positionKey, repeatedLeaks } from "../services/openingTree";
import type { AnalyzedMove, GameAnalysisReport } from "../types/chess";
import type { GameRecord, Outcome } from "../services/gameTypes";

function pgnOf(sans: string[]): string {
  const c = new Chess();
  sans.forEach((s) => c.move(s));
  return c.pgn();
}

function analysisWith(sans: string[], overrides: Record<number, Partial<AnalyzedMove>>): GameAnalysisReport {
  const moves: AnalyzedMove[] = sans.map((san, i) => ({
    ply: i + 1, moveNumber: Math.floor(i / 2) + 1, san, from: "", to: "", color: i % 2 === 0 ? "w" : "b",
    fenBefore: "", fenAfter: "", evalBefore: 0, evalAfter: 0, grade: "best", bestMoveSan: san, explanation: "",
    winDrop: 0, accuracy: 100, ...overrides[i + 1],
  }));
  return {
    whiteAccuracy: 90, blackAccuracy: 90, totalMoves: sans.length, moves,
    gradeCounts: { w: {} as never, b: {} as never }, coachOverview: "", blunderPuzzles: [],
  };
}

function game(id: string, sans: string[], color: "w" | "b", outcome: Outcome, analysis: GameAnalysisReport | null = null): GameRecord {
  return {
    id, platform: "local", url: "", endTime: Number(id.replace(/\D/g, "")) || 1, timeClass: "blitz", initialSeconds: 300,
    rated: true, white: { name: "me", rating: 1500 }, black: { name: "them", rating: 1500 }, playerColor: color,
    outcome, termination: "resigned", eco: null, openingName: null, pgn: pgnOf(sans), analysis,
  };
}

describe("buildOpeningTree", () => {
  const italian = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"];
  const scotch = ["e4", "e5", "Nf3", "Nc6", "d4", "exd4"];

  it("aggregates my moves and opponent replies at the start position", () => {
    const tree = buildOpeningTree([
      game("g1", italian, "w", "win"),
      game("g2", italian, "w", "loss"),
      game("g3", ["d4", "d5"], "w", "draw"),
    ]);
    const { node, moves } = movesAt(tree, "w", new Chess().fen());
    expect(node?.games).toBe(3);
    expect(moves.map((m) => [m.san, m.games, m.by])).toEqual([["e4", 2, "me"], ["d4", 1, "me"]]);
    expect(moveScore(moves[0])).toBe(0.5);
  });

  it("records how opponents reply to me, with my score", () => {
    const tree = buildOpeningTree([game("g1", italian, "w", "win"), game("g2", scotch, "w", "loss")]);
    const c = new Chess();
    c.move("e4");
    const { moves } = movesAt(tree, "w", c.fen());
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ san: "e5", by: "opponent", games: 2, wins: 1, losses: 1 });
  });

  it("never mixes the same position reached as White and as Black", () => {
    const tree = buildOpeningTree([game("g1", italian, "w", "win"), game("g2", italian, "b", "loss")]);
    expect(tree.nodes.get(positionKey("w", new Chess().fen()))?.games).toBe(1);
    expect(tree.nodes.get(positionKey("b", new Chess().fen()))?.games).toBe(1);
  });

  it("merges transpositions into one position", () => {
    const a = ["Nf3", "d5", "d4", "Nf6"];
    const b = ["d4", "d5", "Nf3", "Nf6"];
    const tree = buildOpeningTree([game("g1", a, "w", "win"), game("g2", b, "w", "win")]);
    const before = new Chess();
    ["Nf3", "d5", "d4"].forEach((s) => before.move(s));
    expect(movesAt(tree, "w", before.fen()).node?.games).toBe(2);
  });

  it("respects maxPly", () => {
    const tree = buildOpeningTree([game("g1", italian, "w", "win")], { maxPly: 2 });
    expect(tree.nodes.size).toBe(2);
  });

  it("filters by color", () => {
    const tree = buildOpeningTree([game("g1", italian, "w", "win"), game("g2", italian, "b", "loss")], { color: "b" });
    expect(tree.gamesUsed).toBe(1);
    expect([...tree.nodes.values()].every((n) => n.color === "b")).toBe(true);
  });

  it("skips games with unreadable PGN", () => {
    const bad = { ...game("g1", italian, "w", "win"), pgn: "1. e4 e5 2. Qxz9 garbage" };
    expect(buildOpeningTree([bad]).gamesUsed).toBe(0);
  });
});

describe("opening leaks", () => {
  const line = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd5", "Nxd5", "Nxf7"];
  // Ply 11 (white's Nxf7) is a known blunder in the Fried Liver-ish line; mark it as mine.
  const blunder = { 11: { grade: "blunder" as const, bestMoveSan: "d4", winDrop: 0.3 } };

  it("flags repeated mistakes and prefers the most common engine alternative", () => {
    const g1 = game("g1", line, "w", "loss", analysisWith(line, blunder));
    const g2 = game("g2", line, "w", "loss", analysisWith(line, blunder));
    const g3 = game("g3", line, "w", "win", analysisWith(line, {}));
    const tree = buildOpeningTree([g1, g2, g3]);
    expect(tree.analyzedGamesUsed).toBe(3);
    expect(tree.leaks).toHaveLength(1);
    expect(tree.leaks[0]).toMatchObject({ san: "Nxf7", bestSan: "d4", games: 3, mistakes: 2, color: "w" });
    expect(tree.leaks[0].avgWinDrop).toBeCloseTo(0.3);
    expect(tree.leaks[0].score).toBeCloseTo(1 / 3);
    expect(tree.leaks[0].lineSan).toEqual(line.slice(0, 10));
  });

  it("lists only repeated mistakes (a single slip is not a pattern) and counts the hidden ones", () => {
    expect(MIN_REPEATED_LEAK).toBe(2);
    const once = buildOpeningTree([game("g1", line, "w", "loss", analysisWith(line, blunder)), game("g2", line, "w", "win", analysisWith(line, {}))]);
    expect(once.leaks).toHaveLength(1); // still tracked in the tree
    expect(repeatedLeaks(once.leaks, "w")).toEqual({ shown: [], single: 1 });
    const twice = buildOpeningTree([game("g1", line, "w", "loss", analysisWith(line, blunder)), game("g2", line, "w", "loss", analysisWith(line, blunder))]);
    const r = repeatedLeaks(twice.leaks, "w");
    expect(r.shown).toHaveLength(1);
    expect(r.shown[0]).toMatchObject({ san: "Nxf7", mistakes: 2 });
    expect(r.single).toBe(0);
    expect(repeatedLeaks(twice.leaks, "b")).toEqual({ shown: [], single: 0 });
  });

  it("ignores mistakes made by the opponent", () => {
    const g = game("g1", line, "b", "win", analysisWith(line, blunder)); // ply 11 is White's move; I'm Black
    expect(buildOpeningTree([g]).leaks).toHaveLength(0);
  });

  it("works without analysis (no leaks, stats still counted)", () => {
    const tree = buildOpeningTree([game("g1", line, "w", "win")]);
    expect(tree.leaks).toHaveLength(0);
    expect(tree.analyzedGamesUsed).toBe(0);
  });
});

describe("firstMoves", () => {
  const chesscom = `[Event "Live Chess"]
[White "me"]
[Black "them"]
[Result "1-0"]

1. e4 {[%clk 0:09:58.9]} 1... e5 {[%clk 0:09:57.1]} 2. Nf3 $1 {[%clk 0:09:50]} (2. f4 exf4) 2... Nc6?! 3. Bb5 a6 4. Ba4 1-0`;

  it("matches a full chess.js parse for the same moves, ignoring clocks, NAGs and variations", () => {
    const full = new Chess();
    full.loadPgn(chesscom);
    const expected = full.history();
    expect(firstMoves(chesscom, 24)!.map((m) => m.san)).toEqual(expected);
  });

  it("stops at maxPly", () => {
    expect(firstMoves(chesscom, 3)!.map((m) => m.san)).toEqual(["e4", "e5", "Nf3"]);
  });

  it("handles a game shorter than maxPly and a result-only game", () => {
    expect(firstMoves("1. e4 e5 1-0", 24)!).toHaveLength(2);
    expect(firstMoves("[Event \"x\"]\n\n*", 24)!).toHaveLength(0);
  });

  it("skips games that start from a custom position", () => {
    const pgn = '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K2R w K - 0 1"]\n\n1. Rh8+ Kd7 *';
    expect(firstMoves(pgn, 24)).toBeNull();
    expect(buildOpeningTree([{ ...game("g1", ["e4"], "w", "win"), pgn }]).gamesUsed).toBe(0);
  });

  it("throws on an illegal move so the game is skipped", () => {
    expect(() => firstMoves("1. e4 e5 2. Qxz9", 24)).toThrow();
  });
});

describe("Black's own mistakes and labels", () => {
  const line = ["e4", "e5", "Nf3", "Nc6", "Bc4", "h6"];
  it("attributes even-ply mistakes to a Black user, and only to them", () => {
    const a = analysisWith(line, { 6: { grade: "mistake", bestMoveSan: "Nf6", winDrop: 0.15 } });
    const asBlack = buildOpeningTree([game("g1", line, "b", "loss", a)]);
    expect(asBlack.leaks).toHaveLength(1);
    expect(asBlack.leaks[0]).toMatchObject({ san: "h6", bestSan: "Nf6", color: "b", games: 1, mistakes: 1, score: 0 });
    const asWhite = buildOpeningTree([game("g2", line, "w", "win", a)]);
    expect(asWhite.leaks).toHaveLength(0);
  });

  it("counts games and analyzed games per color", () => {
    const a = analysisWith(line, {});
    const tree = buildOpeningTree([game("g1", line, "w", "win", a), game("g2", line, "b", "loss"), game("g3", line, "b", "win", a)]);
    expect(tree.gamesByColor).toEqual({ w: 1, b: 2 });
    expect(tree.analyzedByColor).toEqual({ w: 1, b: 1 });
  });

  it("numbers the flagged move with its own move number", () => {
    expect(formatMove([], "e4")).toBe("1. e4");
    expect(formatMove(["e4", "e5"], "Nf3")).toBe("2. Nf3");
    expect(formatMove(["e4"], "e5")).toBe("1... e5");
    expect(formatMove(["e4", "e5", "Nf3"], "Nc6")).toBe("2... Nc6");
  });

  it("records no alternative when the engine's best move equals the move played", () => {
    const a = analysisWith(line, { 6: { grade: "blunder", bestMoveSan: "h6", winDrop: 0.2 } });
    expect(buildOpeningTree([game("g1", line, "b", "loss", a)]).leaks[0].bestSan).toBeNull();
  });
});
