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
