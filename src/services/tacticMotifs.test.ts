import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { TACTICAL_PUZZLES } from "../data/puzzles";
import { THEME_INFO } from "../data/puzzleThemes";
import { countMotifs, detectMotifs, isMotifId, LINK_ONLY_LICHESS_THEMES, MOTIF_LICHESS_THEME, MOTIF_ORDER, motifPuzzleUrl, tacticsSummaryLine, motifsForMistake, type MotifId } from "./tacticMotifs";

interface Fixture { name: string; fen: string; line: string[]; expect: MotifId; primary?: MotifId }

/** Every fixture is replayed with chess.js first, so a typo in a FEN or line fails loudly. */
function assertLegal(fen: string, line: string[]) {
  const g = new Chess(fen);
  for (const san of line) g.move(san);
}

const FIXTURES: Fixture[] = [
  { name: "knight royal fork (king + rook)", fen: "r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1", line: ["Nc7+", "Kd7", "Nxa8"], expect: "fork", primary: "fork" },
  { name: "queen fork (king + undefended rook)", fen: "r5k1/8/8/8/8/8/8/3Q2K1 w - - 0 1", line: ["Qd5+", "Kg7", "Qxa8"], expect: "fork", primary: "fork" },
  { name: "bishop pins a knight to the king", fen: "4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", line: ["Bb5", "Kd8", "Bxc6"], expect: "pin", primary: "pin" },
  { name: "rook skewers king and queen", fen: "8/8/8/q2k4/8/8/8/6KR w - - 0 1", line: ["Rh5+", "Kc4", "Rxa5"], expect: "skewer", primary: "skewer" },
  { name: "discovered check while capturing the queen", fen: "4k3/6q1/8/4B3/8/8/8/4R1K1 w - - 0 1", line: ["Bxg7+", "Kd7"], expect: "discoveredCheck", primary: "discoveredCheck" },
  { name: "double check then the rook falls", fen: "4k3/1r6/8/8/4N3/8/8/4R1K1 w - - 0 1", line: ["Nd6+", "Kd8", "Nxb7+"], expect: "doubleCheck", primary: "doubleCheck" },
  { name: "smothered mate", fen: "6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1", line: ["Nf7#"], expect: "smotheredMate", primary: "smotheredMate" },
  { name: "back-rank mate", fen: "6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1", line: ["Ra8#"], expect: "backRankMate", primary: "backRankMate" },
  { name: "scholar's mate is a plain mate", fen: "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 2 3", line: ["Qxf7#"], expect: "mate", primary: "mate" },
  { name: "undefended queen is a hanging piece", fen: "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", line: ["Rxd5"], expect: "hangingPiece", primary: "hangingPiece" },
  { name: "capturing the defender, then the piece it guarded", fen: "4k3/1p6/2n5/1B2r3/3P4/8/8/6K1 w - - 0 1", line: ["Bxc6+", "bxc6", "dxe5"], expect: "removeDefender", primary: "removeDefender" },
  { name: "deflection (Lichess DVeQl)", fen: "3nk3/1b4pp/p3P3/8/1b6/3Q2P1/P6q/R2K4 w - - 0 1", line: ["Qd7+", "Kf8", "Qxd8#"], expect: "deflection", primary: "deflection" },
  { name: "trapped bishop on a2", fen: "4k3/8/8/8/8/1P6/b1P5/3N2K1 w - - 0 1", line: ["Nc3", "Ke7", "Nxa2"], expect: "trappedPiece", primary: "trappedPiece" },
  { name: "promotion wins a queen's worth", fen: "8/P3k3/8/8/8/8/8/4K3 w - - 0 1", line: ["a8=Q", "Kd7"], expect: "promotion", primary: "promotion" },
  { name: "black side: back-rank mate", fen: "r3k3/8/8/8/8/8/5PPP/6K1 b q - 0 1", line: ["Ra1#"], expect: "backRankMate", primary: "backRankMate" },
];

describe("detectMotifs fixtures", () => {
  for (const f of FIXTURES) {
    it(f.name, () => {
      assertLegal(f.fen, f.line);
      const r = detectMotifs(f.fen, f.line);
      expect(r.motifs).toContain(f.expect);
      if (f.primary) expect(r.primary).toBe(f.primary);
    });
  }
});

describe("detectMotifs is conservative", () => {
  it("tags nothing for a quiet developing move", () => {
    const fen = new Chess().fen();
    expect(detectMotifs(fen, ["e4", "e5", "Nf3"])).toEqual({ motifs: [], primary: null });
  });

  it("does not call a defended queen capture a hanging piece", () => {
    const fen = "3rk3/8/8/3q4/8/8/8/3RK3 w - - 0 1";
    const line = ["Rxd5", "Rxd5"];
    assertLegal(fen, line);
    expect(detectMotifs(fen, line).motifs).not.toContain("hangingPiece");
  });

  it("does not tag a fork when the forking piece is simply captured", () => {
    // Nc7+ forks, but black's reply takes the knight.
    const fen = "r2qk3/8/8/3N4/8/8/8/4K3 w - - 0 1";
    const line = ["Nc7+", "Qxc7"];
    assertLegal(fen, line);
    expect(detectMotifs(fen, line).motifs).not.toContain("fork");
  });

  it("tags nothing for an even trade", () => {
    const fen = "4k3/8/8/3r4/8/8/8/3RK3 w - - 0 1";
    const line = ["Rxd5"];
    assertLegal(fen, line);
    expect(detectMotifs(fen, line).motifs).toContain("hangingPiece"); // free rook is still free...
    const trade = "3rk3/8/8/3r4/8/8/8/3RK3 w - - 0 1";
    expect(detectMotifs(trade, ["Rxd5", "Rxd5"]).motifs).not.toContain("hangingPiece");
  });

  it("falls back to bestSan when the line is missing, and returns nothing for no data", () => {
    const fen = "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1";
    expect(detectMotifs(fen, undefined, { bestSan: "Rxd5" }).primary).toBe("hangingPiece");
    expect(detectMotifs(fen, [], { bestSan: "Rxd5" }).primary).toBe("hangingPiece");
    expect(detectMotifs(fen, [])).toEqual({ motifs: [], primary: null });
  });

  it("survives illegal moves and bad FENs without throwing", () => {
    expect(detectMotifs("not a fen", ["e4"])).toEqual({ motifs: [], primary: null });
    expect(detectMotifs(new Chess().fen(), ["Qxh7"]).motifs).toEqual([]);
    // Replay stops at the illegal move; the legal prefix still counts.
    expect(detectMotifs("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", ["Rxd5", "Zz9"]).primary).toBe("hangingPiece");
  });

  it("is deterministic", () => {
    const f = FIXTURES[0];
    expect(detectMotifs(f.fen, f.line)).toEqual(detectMotifs(f.fen, f.line));
  });

  it("handles castling and en passant in the line", () => {
    const castle = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    expect(() => detectMotifs(castle, ["O-O", "O-O-O", "Rf8+"])).not.toThrow();
    const ep = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1";
    assertLegal(ep, ["exd6"]);
    expect(() => detectMotifs(ep, ["exd6"])).not.toThrow();
  });

  it("orders motifs by priority", () => {
    const r = detectMotifs("4k3/1r6/8/8/4N3/8/8/4R1K1 w - - 0 1", ["Nd6+", "Kd8", "Nxb7+"]);
    expect(r.motifs).toEqual(MOTIF_ORDER.filter((m) => r.motifs.includes(m)));
  });
});

describe("real Lichess puzzles", () => {
  const byTheme = (t: string) => TACTICAL_PUZZLES.filter((p) => p.theme === t);

  it("never throws and only returns known ids on the curated library", () => {
    for (const p of TACTICAL_PUZZLES) {
      const r = detectMotifs(p.fen, p.moves);
      for (const m of r.motifs) expect(isMotifId(m)).toBe(true);
    }
  });

  it("agrees with the puzzle's own label on the clear-cut themes", () => {
    for (const p of byTheme("Smothered Mate")) expect(detectMotifs(p.fen, p.moves).motifs).toContain("smotheredMate");
    for (const p of byTheme("Back-Rank Mate")) expect(detectMotifs(p.fen, p.moves).motifs).toContain("backRankMate");
    for (const p of byTheme("Mate in 1")) expect(detectMotifs(p.fen, p.moves).motifs).toContain("mate");
  });
});

describe("theme mapping", () => {
  it("only links Lichess themes the app already uses", () => {
    const known = new Set(Object.values(THEME_INFO).map((t) => t.angle).concat("mate", ...LINK_ONLY_LICHESS_THEMES));
    for (const t of Object.values(MOTIF_LICHESS_THEME)) expect(known.has(t!)).toBe(true);
  });
  it("builds Lichess URLs, and has none only for other", () => {
    expect(motifPuzzleUrl("fork")).toBe("https://lichess.org/training/fork");
    expect(motifPuzzleUrl("other")).toBeNull();
    expect(motifPuzzleUrl("removeDefender")).toBe("https://lichess.org/training/capturingDefender");
    expect(motifPuzzleUrl("promotion")).toBe("https://lichess.org/training/promotion");
  });
  it("keeps link-only themes out of the puzzle bank's theme list", () => {
    const angles = new Set(Object.values(THEME_INFO).map((t) => t.angle));
    for (const t of LINK_ONLY_LICHESS_THEMES) expect(angles.has(t)).toBe(false);
  });
  it("summary line lists every row", () => {
    const rows = [{ label: "Hanging pieces", count: 7 }, { label: "Forks", count: 1 }, { label: "Pins", count: 1 }, { label: "Removing the defender", count: 1 }, { label: "Promotions", count: 1 }, { label: "Checkmates", count: 1 }];
    expect(tacticsSummaryLine(rows).split(", ")).toHaveLength(6);
    expect(tacticsSummaryLine(rows)).toBe("Hanging pieces 7, Forks 1, Pins 1, Removing the defender 1, Promotions 1, Checkmates 1");
  });
});

describe("motifsForMistake / countMotifs", () => {
  it("memoizes and returns undefined when nothing is found", () => {
    const fen = "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1";
    const a = motifsForMistake("g1#10", fen, ["Rxd5"], "Rxd5");
    const b = motifsForMistake("g1#10", fen, ["Rxd5"], "Rxd5");
    expect(a?.primary).toBe("hangingPiece");
    expect(b).toBe(a);
    expect(motifsForMistake("g1#11", new Chess().fen(), ["e4"], "e4")).toBeUndefined();
  });

  it("counts primary motifs, most frequent first", () => {
    expect(countMotifs([{ motif: "pin" }, { motif: "fork" }, { motif: "fork" }, {}, { motif: "mate" }])).toEqual([
      { id: "fork", count: 2 },
      { id: "pin", count: 1 },
      { id: "mate", count: 1 },
    ]);
  });
});
