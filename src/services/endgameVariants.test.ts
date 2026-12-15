import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { ENDGAMES, ENDGAME_CATEGORIES, type Endgame, type RandomMate } from "../data/endgames";
import { makeVariant, randomMatePlacement, randomMatePieces, symmetryVariants, transformFen, transformIdeaText, transformLine, transformSquare, VARIANT_LABEL } from "./endgameVariants";

const pieceCount = (fen: string) => [...fen.split(" ")[0]].filter((c) => /[a-zA-Z]/.test(c)).length;
const material = (fen: string) => [...fen.split(" ")[0]].filter((c) => /[a-zA-Z]/.test(c)).map((c) => c.toLowerCase()).sort().join("");

describe("endgame data", () => {
  it("has unique ids, known categories and 25+ positions", () => {
    expect(new Set(ENDGAMES.map((e) => e.id)).size).toBe(ENDGAMES.length);
    expect(ENDGAMES.length).toBeGreaterThanOrEqual(25);
    for (const e of ENDGAMES) expect(ENDGAME_CATEGORIES).toContain(e.category);
  });

  it.each(ENDGAMES.map((e) => [e.id, e] as const))("%s: legal FEN, <= 7 pieces, user on move, goal matches", (_id, e) => {
    const g = new Chess(e.fen);
    expect(pieceCount(e.fen)).toBeLessThanOrEqual(7);
    expect(g.turn()).toBe(e.userColor === "white" ? "w" : "b");
    expect(e.goal).toBe(e.expectedResult);
    expect(g.isGameOver()).toBe(false);
  });

  it.each(ENDGAMES.map((e) => [e.id, e] as const))("%s: the stored line replays legally and keyMoves are the user's moves", (_id, e) => {
    const g = new Chess(e.fen);
    const user = e.userColor === "white" ? "w" : "b";
    const mine: string[] = [];
    expect(e.line.length).toBeGreaterThanOrEqual(1);
    for (const san of e.line) {
      if (g.turn() === user) mine.push(san);
      expect(() => g.move(san)).not.toThrow();
    }
    expect(e.keyMoves).toEqual(mine);
    expect(e.keyMoves.length).toBeGreaterThan(0);
  });

  it.each(ENDGAMES.map((e) => [e.id, e] as const))("%s: idea is 2-4 plain sentences", (_id, e) => {
    const sentences = e.idea.split(/(?<=[.!?])\s+/).filter(Boolean);
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(sentences.length).toBeLessThanOrEqual(4);
  });

  it("no longer carries the wrong claims the review found", () => {
    const all = ENDGAMES.map((e) => e.idea + " " + e.keyMoves.join(" ")).join("\n");
    expect(all).not.toMatch(/keep the white king out of play/i);
    expect(all).not.toMatch(/Kb2\+/);
    expect(ENDGAMES.find((e) => e.id === "philidor")?.keyMoves.some((m) => m.startsWith("R"))).toBe(true);
  });
});

describe("symmetry", () => {
  it("transformSquare mirrors files and flips ranks", () => {
    expect(transformSquare("a4", { mirror: true, swap: false })).toBe("h4");
    expect(transformSquare("a4", { mirror: false, swap: true })).toBe("a5");
    expect(transformSquare("c2", { mirror: true, swap: true })).toBe("f7");
  });

  it("applying a symmetry twice returns the original position", () => {
    for (const e of ENDGAMES) {
      for (const t of [{ mirror: true, swap: false }, { mirror: false, swap: true }, { mirror: true, swap: true }]) {
        const once = transformFen(e.fen, t);
        expect(transformFen(once, t).split(" ").slice(0, 4).join(" ")).toBe(e.fen.split(" ").slice(0, 4).join(" "));
      }
    }
  });

  it("refuses to mirror a position with castling rights", () => {
    expect(() => transformFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", { mirror: true, swap: false })).toThrow();
  });

  it("colour swap flips the side to move and the user's colour; the user keeps the same relation to the move", () => {
    const e = ENDGAMES.find((x) => x.id === "sq-win")!;
    const v = symmetryVariants(e).find((x) => x.kind === "colours-swapped")!;
    expect(v.fen).toBe("7k/8/8/p7/8/5K2/8/8 b - - 0 1");
    expect(v.userColor).toBe("black");
    expect(new Chess(v.fen).turn()).toBe("b");
  });

  it.each(ENDGAMES.filter((e) => !e.random).map((e) => [e.id, e] as const))("%s: all 4 variants are legal, equivalent and replay the line", (_id, e) => {
    const vs = symmetryVariants(e);
    expect(vs.map((v) => v.kind)).toEqual(["original", "mirrored", "colours-swapped", "mirrored-swapped"]);
    for (const v of vs) {
      const g = new Chess(v.fen);
      expect(material(v.fen)).toBe(material(e.fen));
      expect(g.turn()).toBe(v.userColor === "white" ? "w" : "b");
      const mine: string[] = [];
      for (const san of v.line) {
        if (g.turn() === (v.userColor === "white" ? "w" : "b")) mine.push(san);
        expect(() => g.move(san)).not.toThrow();
      }
      expect(v.keyMoves).toEqual(mine);
      expect(v.line.length).toBe(e.line.length);
    }
  });

  it("transformed lines keep checks, captures and promotions", () => {
    const e = ENDGAMES.find((x) => x.id === "sq-win")!;
    // a8=Q becomes h8=Q when mirrored and a1=q (black) when the colours are swapped
    expect(transformLine(e.fen, e.line, { mirror: true, swap: false }).at(-1)).toBe("h8=Q");
    expect(transformLine(e.fen, e.line, { mirror: false, swap: true }).at(-1)).toBe("a1=Q");
  });
});

describe("makeVariant", () => {
  it("is deterministic for a seed and covers all four symmetries across seeds", () => {
    const e = ENDGAMES.find((x) => x.id === "lucena")!;
    expect(makeVariant(e, 123)).toEqual(makeVariant(e, 123));
    const kinds = new Set(Array.from({ length: 200 }, (_, i) => makeVariant(e, i * 7919 + 1).kind));
    expect(kinds).toEqual(new Set(["original", "mirrored", "colours-swapped", "mirrored-swapped"]));
  });

  it("uses a fresh random placement for the random basic mates", () => {
    const e = ENDGAMES.find((x) => x.random === "kqk")!;
    const a = makeVariant(e, 1);
    const b = makeVariant(e, 2);
    expect(a.kind).toBe("random");
    expect(a.fen).not.toBe(b.fen);
    expect(a.keyMoves).toEqual([]);
  });
});

describe("random mate placements are wins by construction (2,000 seeds each)", () => {
  const kinds: RandomMate[] = ["kqk", "krk", "kbbk", "kbnk"];
  it.each(kinds)("%s", (kind) => {
    const expected = ["k", "k", ...randomMatePieces(kind).map((p) => p.toLowerCase())].sort().join("");
    for (let seed = 1; seed <= 2000; seed++) {
      const { fen } = randomMatePlacement(kind, seed);
      const g = new Chess(fen);
      expect(g.turn()).toBe("w");
      expect(material(fen)).toBe(expected);
      // Legal with White to move: the lone king is not in check, the kings do not touch.
      const asBlack = new Chess(fen.replace(" w ", " b "));
      expect(asBlack.isCheck()).toBe(false);
      // Nothing of the strong side can be captured by the lone king.
      expect(asBlack.moves({ verbose: true }).some((m) => m.piece === "k" && m.captured)).toBe(false);
      expect(g.isGameOver()).toBe(false);
      if (kind === "kbbk") {
        const bishops = g.board().flat().filter((s) => s?.type === "b");
        const colours = bishops.map((s) => (s!.square.charCodeAt(0) - 96 + Number(s!.square[1])) % 2);
        expect(new Set(colours).size).toBe(2);
      }
    }
  });

  it("the card's makeVariant also colour-swaps random placements for the user", () => {
    const e: Endgame = ENDGAMES.find((x) => x.random === "krk")!;
    const colours = new Set(Array.from({ length: 50 }, (_, i) => makeVariant(e, i + 1).userColor));
    expect(colours).toEqual(new Set(["white", "black"]));
    for (let i = 0; i < 50; i++) {
      const v = makeVariant(e, i + 1);
      expect(new Chess(v.fen).turn()).toBe(v.userColor === "white" ? "w" : "b");
    }
  });
});

// ---- Idea texts (R14-8, R14-9) ----

const SQUARE = /(?<![A-Za-z0-9])[a-h][1-8](?![A-Za-z0-9])/g;
const SYMS = [
  { name: "mirror", t: { mirror: true, swap: false } },
  { name: "swap", t: { mirror: false, swap: true } },
  { name: "both", t: { mirror: true, swap: true } },
];
const PIECE_LETTER: Record<string, string> = { king: "k", rook: "r", queen: "q", bishop: "b", knight: "n", pawn: "p" };

/** Every square occupied in the FEN or moved from/to along the line. */
function knownSquares(e: Endgame): Set<string> {
  const known = new Set<string>();
  const g = new Chess(e.fen);
  for (const row of g.board()) for (const c of row) if (c) known.add(c.square);
  for (const san of e.line) {
    const m = g.move(san);
    known.add(m.from);
    known.add(m.to);
  }
  return known;
}

/** Each "white king on e1" style phrase must name a square that holds that piece in the FEN. */
function phraseProblems(text: string, fen: string): string[] {
  const g = new Chess(fen);
  const bad: string[] = [];
  for (const m of text.matchAll(/\b(white|black) (king|rook|queen|bishop|knight|pawn) on ([a-h][1-8])\b/gi)) {
    const piece = g.get(m[3] as never);
    const want = PIECE_LETTER[m[2].toLowerCase()];
    const color = m[1].toLowerCase() === "white" ? "w" : "b";
    if (!piece || piece.type !== want || piece.color !== color) bad.push(m[0]);
  }
  return bad;
}

describe("idea texts", () => {
  it.each(ENDGAMES.map((e) => [e.id, e] as const))("%s: names only squares that are occupied or visited in the line", (_id, e) => {
    const known = knownSquares(e);
    const named = e.idea.match(SQUARE) ?? [];
    expect(named.filter((s) => !known.has(s))).toEqual([]);
  });

  it.each(ENDGAMES.map((e) => [e.id, e] as const))("%s: has no ellipsis and its phrases match the FEN", (_id, e) => {
    expect(e.idea).not.toContain("...");
    expect(phraseProblems(e.idea, e.fen)).toEqual([]);
  });

  it.each(ENDGAMES.map((e) => [e.id, e] as const))("%s (R15-4): every move the idea names is played in the line, and keyMoves are the user's moves", (_id, e) => {
    const g = new Chess(e.fen);
    const userTurn = e.userColor === "white" ? "w" : "b";
    const mine: string[] = [];
    for (const san of e.line) {
      if (g.turn() === userTurn) mine.push(san);
      g.move(san);
    }
    expect(e.keyMoves).toEqual(mine);
    const norm = (m: string) => m.replace(/[+#]/g, "");
    const played = new Set(e.line.map(norm));
    const named = e.idea.match(/\b(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|O-O)(?:=[QRBN])?[+#]?(?![a-z0-9])|\b[a-h][1-8](?:=[QRBN])?\+(?![a-z0-9])/g) ?? [];
    // Qf2 is named on purpose as the stalemating move to avoid.
    expect(named.filter((m) => !(e.id === "stalemate-trap" && m === "Qf2") && !played.has(norm(m)) && !e.line.some((l) => norm(l).endsWith(norm(m)))), e.id).toEqual([]);
  });

  it("random mates name no squares or moves (their placement is new every time)", () => {
    for (const e of ENDGAMES.filter((x) => x.random)) expect(e.idea.match(SQUARE) ?? []).toEqual([]);
  });

  it("the identity symmetry leaves the text unchanged", () => {
    for (const e of ENDGAMES) expect(transformIdeaText(e.idea, { mirror: false, swap: false })).toBe(e.idea);
  });

  it("every symmetry is its own inverse", () => {
    for (const e of ENDGAMES) for (const { t } of SYMS) expect(transformIdeaText(transformIdeaText(e.idea, t), t)).toBe(e.idea);
  });

  it.each(SYMS.map((x) => [x.name, x.t] as const))("%s: squares and phrases follow the transformed FEN for all positions", (_n, t) => {
    for (const e of ENDGAMES.filter((x) => !x.random)) {
      const text = transformIdeaText(e.idea, t);
      expect(phraseProblems(text, transformFen(e.fen, t)), e.id).toEqual([]);
      // every square named is the image of the square named in the original text
      const want = (e.idea.match(SQUARE) ?? []).map((s) => transformSquare(s, t));
      expect(text.match(SQUARE) ?? [], e.id).toEqual(want);
    }
  });

  it("the variants carry the transformed idea (R14-9: 'a4 to a8' follows the mirror)", () => {
    const e = ENDGAMES.find((x) => x.id === "sq-win")!;
    const vs = symmetryVariants(e);
    expect(vs[0].idea).toBe(e.idea);
    expect(vs[1].idea).toContain("h4 to h8");
    expect(vs[1].idea).toContain("black king on c6");
    expect(vs[2].idea).toContain("a5 to a1");
    expect(vs[2].idea).toContain("white king on f3");
    expect(vs[1].keyMoves.at(-1)).toBe("h8=Q");
  });

  it("moves, colours, sides and square colours are transformed together", () => {
    const text = "White's bishop (Bc1) and the a-pawn on the kingside; a light-squared bishop on a dark square, bxa6, Kxh7, a8=Q+ and Rad1.";
    expect(transformIdeaText(text, { mirror: true, swap: false })).toBe(
      "White's bishop (Bf1) and the h-pawn on the queenside; a dark-squared bishop on a light square, gxh6, Kxa7, h8=Q+ and Rhe1.",
    );
    expect(transformIdeaText(text, { mirror: false, swap: true })).toBe(
      "Black's bishop (Bc8) and the a-pawn on the kingside; a dark-squared bishop on a light square, bxa3, Kxh2, a1=Q+ and Rad8.",
    );
    // both together keep the square colour
    expect(transformIdeaText(text, { mirror: true, swap: true })).toContain("a light-squared bishop on a dark square");
  });

  it("the mirrored label has no nested parentheses (R14-16)", () => {
    expect(VARIANT_LABEL.mirrored).toBe("mirrored: a-file and h-file swapped");
    for (const l of Object.values(VARIANT_LABEL)) expect(l).not.toMatch(/\(/);
  });

  it("random variants keep the (square-free) idea", () => {
    const e = ENDGAMES.find((x) => x.random === "krk")!;
    expect(makeVariant(e, 5).idea).toBe(e.idea);
  });
});
