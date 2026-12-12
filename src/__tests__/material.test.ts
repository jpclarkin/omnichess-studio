import { describe, it, expect } from "vitest";
import { Chess } from "chess.js";
import { summarizeMaterial } from "../engine/material";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function play(...sans: string[]): string {
  const g = new Chess();
  for (const s of sans) g.move(s);
  return g.fen();
}

describe("summarizeMaterial", () => {
  it("start position has no captures and no difference", () => {
    expect(summarizeMaterial(START_FEN)).toEqual({ capturedByWhite: [], capturedByBlack: [], diff: 0 });
  });

  it("after 1.e4 d5 2.exd5 White has captured a pawn and leads by 1", () => {
    expect(summarizeMaterial(play("e4", "d5", "exd5"))).toEqual({ capturedByWhite: ["p"], capturedByBlack: [], diff: 1 });
  });

  it("a trade (1.e4 d5 2.exd5 Qxd5) is equal, each side having captured a pawn", () => {
    const s = summarizeMaterial(play("e4", "d5", "exd5", "Qxd5"));
    expect(s.capturedByWhite).toEqual(["p"]);
    expect(s.capturedByBlack).toEqual(["p"]);
    expect(s.diff).toBe(0);
  });

  it("promotion: extra queen counts by material on board, no negative captures", () => {
    // White's h-pawn became a queen: White is missing one pawn but has two queens.
    const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPQ/RNBQKBNR w KQkq - 0 1";
    const s = summarizeMaterial(fen);
    expect(s.capturedByBlack).toEqual(["p"]);
    expect(s.capturedByWhite).toEqual([]);
    expect(s.diff).toBe(9 - 1);
  });
});

describe("summarizeMaterial from a custom start", () => {
  const START_ENDGAME = "8/8/8/4k3/8/8/4P3/R3K3 w - - 0 1";
  it("shows nothing captured at the start of a custom position", () => {
    expect(summarizeMaterial(START_ENDGAME, START_ENDGAME)).toEqual({ capturedByWhite: [], capturedByBlack: [], diff: 6 });
  });
  it("without a start position the full set is assumed (old behaviour)", () => {
    expect(summarizeMaterial(START_ENDGAME).capturedByBlack.length).toBeGreaterThan(10);
  });
  it("counts only pieces that left the board since the start", () => {
    const s = summarizeMaterial("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", START_ENDGAME);
    expect(s.capturedByBlack).toEqual(["r"]);
    expect(s.capturedByWhite).toEqual([]);
  });
  it("startFenOf reads the start position of a game loaded from a FEN, and survives a PGN clone", async () => {
    const { Chess } = await import("chess.js");
    const { startFenOf } = await import("../engine/material");
    expect(startFenOf(new Chess())).toBeNull();
    const g = new Chess(START_ENDGAME);
    expect(startFenOf(g)).toBe(START_ENDGAME);
    g.move("Ra5+");
    const copy = new Chess();
    copy.loadPgn(g.pgn());
    expect(startFenOf(copy)).toBe(START_ENDGAME);
    expect(summarizeMaterial(copy.fen(), startFenOf(copy)).capturedByWhite).toEqual([]);
  });
});
