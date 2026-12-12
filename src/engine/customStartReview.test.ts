import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { replayToPly } from "./replayToPly";
import { moveNumberAtPly, pairMoveRows, startInfoFromFen, withStartNumbering } from "./moveNumbering";
import { parseGame } from "./gameAnalysis";
import { openingLineForView } from "../services/openingLabel";
import { moveLabel } from "../services/coachGameSummary";

const BLACK_START = "r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R b KQkq - 4 14";
const WHITE_START = "r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 4 14";

describe("replayToPly from a start FEN", () => {
  it("ply 0 is the start position, not the standard one", () => {
    expect(replayToPly(["Nxe4"], 0, BLACK_START).game.fen()).toBe(BLACK_START);
  });
  it("replays moves from the FEN and reports the last move", () => {
    const r = replayToPly(["Nxe4", "Nxe4"], 1, BLACK_START);
    expect(r.lastMove).toEqual({ from: "f6", to: "e4" });
    expect(r.game.fen().split(" ")[1]).toBe("w");
  });
  it("standard replay is unchanged", () => {
    expect(replayToPly(["e4", "e5"], 2).game.fen()).toBe(replayToPly(["e4", "e5"], 2, new Chess().fen()).game.fen());
    expect(replayToPly([], 0).game.fen()).toBe(new Chess().fen());
  });
  it("a bad FEN falls back to the standard start", () => {
    expect(replayToPly(["e4"], 1, "nonsense").game.history()).toEqual(["e4"]);
  });
});

describe("move numbering", () => {
  it("standard start numbers from 1", () => {
    expect([1, 2, 3, 4].map((p) => moveNumberAtPly(undefined, p))).toEqual([1, 1, 2, 2]);
    expect([1, 2, 3].map((p) => moveNumberAtPly(new Chess().fen(), p))).toEqual([1, 1, 2]);
  });
  it("White to move at move 14", () => {
    expect([1, 2, 3, 4].map((p) => moveNumberAtPly(WHITE_START, p))).toEqual([14, 14, 15, 15]);
  });
  it("Black to move at move 14: first move is 14...", () => {
    expect([1, 2, 3, 4].map((p) => moveNumberAtPly(BLACK_START, p))).toEqual([14, 15, 15, 16]);
    expect(startInfoFromFen(BLACK_START)).toEqual({ fullmove: 14, turn: "b" });
  });
  it("withStartNumbering fixes stored 1-based numbers and leaves standard games alone", () => {
    const stored = [1, 2, 3].map((ply) => ({ ply, moveNumber: Math.floor((ply - 1) / 2) + 1 }));
    expect(withStartNumbering(stored, BLACK_START).map((m) => m.moveNumber)).toEqual([14, 15, 15]);
    expect(withStartNumbering(stored, new Chess().fen())).toEqual(stored);
  });
  it("pairs a Black-first game into '14... Nxe4' then '15. Nxe4 a4' rows", () => {
    const mv = [
      { ply: 1, moveNumber: 14, color: "b" as const, san: "Nxe4" },
      { ply: 2, moveNumber: 15, color: "w" as const, san: "Nxe4" },
      { ply: 3, moveNumber: 15, color: "b" as const, san: "a6" },
    ];
    const rows = pairMoveRows(mv);
    expect(rows).toHaveLength(2);
    expect(rows[0].white).toBeUndefined();
    expect(rows[0].black?.san).toBe("Nxe4");
    expect(rows[1].white?.san).toBe("Nxe4");
    expect(rows[1].black?.san).toBe("a6");
    expect(moveLabel(mv[0])).toBe("14... Nxe4");
  });
});

describe("PGN with [FEN]/[SetUp] round trip", () => {
  it("parseGame keeps the start position and moves apply from it", () => {
    const g = new Chess(BLACK_START);
    g.move("Nxe4");
    g.move("Nxe4");
    const parsed = parseGame(g.pgn());
    expect(parsed.moves.map((m) => m.san)).toEqual(["Nxe4", "Nxe4"]);
    expect(parsed.moves[0].before).toBe(BLACK_START);
    expect(moveNumberAtPly(parsed.moves[0].before, 1)).toBe(14);
    const loaded = new Chess();
    loaded.loadPgn(g.pgn());
    expect(loaded.getHeaders().FEN).toBe(BLACK_START);
  });
  it("custom starts get no opening label; standard keeps it", () => {
    const g = new Chess(BLACK_START);
    g.move("Nxe4");
    expect(openingLineForView(g)).toBe("");
    const s = new Chess();
    s.move("e4");
    expect(openingLineForView(s)).toBe("e4");
  });
});
