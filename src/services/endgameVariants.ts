/**
 * Variants of a must-know endgame, so "Play vs Stockfish" gives a different but equivalent example.
 * Everything here is pure and offline (no network at play time); `npm run validate:endgames` checks every
 * symmetry variant of every position against the Lichess tablebase.
 *
 * Symmetries that keep the theoretical result (no castling rights exist in these endings):
 *  - mirror: a-file <-> h-file (a rook-pawn ending becomes the same ending with the h-pawn; theory is identical)
 *  - colour swap: ranks flipped and every piece changes colour, side to move and the user's colour flip
 *  - both together (the 4th variant)
 * A plain 180-degree rotation is NOT used: it would turn pawns round the wrong way.
 *
 * "Basic mates" (K+Q, K+R, K+B+B, K+B+N vs K) get a fresh random placement instead, built only from
 * constraints that guarantee a win by construction (see `randomMatePlacement`).
 */
import { Chess } from "chess.js";
import type { Endgame, RandomMate } from "../data/endgames";

export interface SymmetryChoice {
  mirror: boolean;
  swap: boolean;
}

export type VariantKind = "original" | "mirrored" | "colours-swapped" | "mirrored-swapped" | "random";

export interface EndgameVariant {
  kind: VariantKind;
  /** "Variant: ..." text for the card. */
  label: string;
  /** The idea paragraph for THIS variant (squares, colours and sides follow the symmetry; see `transformIdeaText`). */
  idea: string;
  fen: string;
  userColor: "white" | "black";
  /** The user's own moves for THIS variant (empty for a random placement, which has no stored line). */
  keyMoves: string[];
  /** Both sides' moves from `fen` (the user's moves are `keyMoves`). Empty for a random placement. */
  line: string[];
}

export const VARIANT_LABEL: Record<VariantKind, string> = {
  original: "original position",
  mirrored: "mirrored: a-file and h-file swapped",
  "colours-swapped": "colours swapped",
  "mirrored-swapped": "mirrored, colours swapped",
  random: "new random placement",
};

// ---- Seeded random numbers ----

/** Small deterministic PRNG (mulberry32): the same seed always gives the same variant. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Symmetry ----

const FILES = "abcdefgh";

export function transformSquare(sq: string, t: SymmetryChoice): string {
  const file = FILES.indexOf(sq[0]);
  const rank = Number(sq[1]) - 1;
  const nf = t.mirror ? 7 - file : file;
  const nr = t.swap ? 7 - rank : rank;
  return FILES[nf] + String(nr + 1);
}

function swapCase(ch: string): string {
  return ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase();
}

/** The FEN under the symmetry. Throws when a mirror would be applied to a position with castling rights. */
export function transformFen(fen: string, t: SymmetryChoice): string {
  const [placement, turn, castling, ep] = fen.split(" ");
  if (t.mirror && castling !== "-") throw new Error("cannot mirror a position with castling rights");
  const rows = placement.split("/").map((row) => {
    const cells: string[] = [];
    for (const ch of row) {
      if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) cells.push("");
      else cells.push(ch);
    }
    return cells;
  });
  const out: string[][] = Array.from({ length: 8 }, () => Array<string>(8).fill(""));
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const piece = rows[r][f];
      if (!piece) continue;
      const nr = t.swap ? 7 - r : r;
      const nf = t.mirror ? 7 - f : f;
      out[nr][nf] = t.swap ? swapCase(piece) : piece;
    }
  }
  const newPlacement = out
    .map((row) => {
      let s = "";
      let empty = 0;
      for (const c of row) {
        if (!c) empty++;
        else {
          if (empty) s += empty;
          empty = 0;
          s += c;
        }
      }
      return s + (empty ? empty : "");
    })
    .join("/");
  const newTurn = t.swap ? (turn === "w" ? "b" : "w") : turn;
  const newCastling = t.swap && castling !== "-" ? [...castling].map(swapCase).join("") : castling;
  const newEp = ep && ep !== "-" ? transformSquare(ep, t) : "-";
  return `${newPlacement} ${newTurn} ${newCastling} ${newEp} 0 1`;
}

/**
 * Plays `line` (SAN, from `fen`) and returns the same moves as SAN on the transformed board:
 * each move is converted to from/to squares, the squares are transformed, and the move is replayed.
 */
export function transformLine(fen: string, line: readonly string[], t: SymmetryChoice): string[] {
  const src = new Chess(fen);
  const dst = new Chess(transformFen(fen, t));
  const out: string[] = [];
  for (const san of line) {
    const m = src.move(san);
    const mv = dst.move({ from: transformSquare(m.from, t), to: transformSquare(m.to, t), ...(m.promotion ? { promotion: m.promotion } : {}) });
    out.push(mv.san);
  }
  return out;
}

function matchCase(from: string, to: string): string {
  return from[0] === from[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to;
}

// A square or SAN move such as "a4", "Kd3", "bxa6", "a8=Q": the optional piece letter and file prefix are kept
// (the prefix file is mirrored too), the square is transformed. "..." is never used in idea texts.
const MOVE_OR_SQUARE = /(?<![A-Za-z0-9])([KQRBN]?)([a-h]?)(x?)([a-h][1-8])(=[QRBN])?(?![A-Za-z0-9])/g;
const FILE_WORD = /\b([a-h])-(file|pawn)\b/g;
const COLOUR_WORD = /\b(white|black)\b/gi;
const SIDE_WORD = /\b(kingside|queenside)\b/gi;
const SQUARE_COLOUR = /\b(light|dark)(?=[- ]square)/gi;

/**
 * An idea text under a symmetry. Idea texts are written so that this is exact:
 *  - every square and SAN move ("e4", "Kd3", "bxa6", "a8=Q") is mapped through the symmetry; moves never carry "...";
 *  - white/black (and White's, Black's) swap on a colour swap;
 *  - a mirror swaps kingside/queenside and the file letter of "a-file", "h-pawn", ...;
 *  - light/dark before "square(s)" or "-squared" flips when exactly one of mirror and colour swap applies (each of them
 *    turns a1 into a square of the other colour);
 *  - ordinals ("sixth rank", "seventh") count from the side of the original White, which a colour swap hands to Black,
 *    so they stay as they are.
 * Random placements are not transformed (their idea has no squares).
 */
export function transformIdeaText(text: string, t: SymmetryChoice): string {
  if (!t.mirror && !t.swap) return text;
  let out = text.replace(MOVE_OR_SQUARE, (_m, piece: string, file: string, x: string, square: string, promo: string | undefined) => {
    const f = file && t.mirror ? FILES[7 - FILES.indexOf(file)] : file;
    return `${piece}${f}${x}${transformSquare(square, t)}${promo ?? ""}`;
  });
  if (t.mirror) {
    out = out.replace(FILE_WORD, (_m, f: string, w: string) => `${FILES[7 - FILES.indexOf(f)]}-${w}`);
    out = out.replace(SIDE_WORD, (m: string) => matchCase(m, m.toLowerCase() === "kingside" ? "queenside" : "kingside"));
  }
  if (t.swap) out = out.replace(COLOUR_WORD, (m: string) => matchCase(m, m.toLowerCase() === "white" ? "black" : "white"));
  if (t.mirror !== t.swap) out = out.replace(SQUARE_COLOUR, (m: string) => matchCase(m, m.toLowerCase() === "light" ? "dark" : "light"));
  return out;
}

const SYMMETRIES: { kind: VariantKind; t: SymmetryChoice }[] = [
  { kind: "original", t: { mirror: false, swap: false } },
  { kind: "mirrored", t: { mirror: true, swap: false } },
  { kind: "colours-swapped", t: { mirror: false, swap: true } },
  { kind: "mirrored-swapped", t: { mirror: true, swap: true } },
];

function symmetryVariant(e: Endgame, index: number): EndgameVariant {
  const { kind, t } = SYMMETRIES[index];
  const line = t.mirror || t.swap ? transformLine(e.fen, e.line, t) : [...e.line];
  const userColor = t.swap ? (e.userColor === "white" ? "black" : "white") : e.userColor;
  const fen = t.mirror || t.swap ? transformFen(e.fen, t) : e.fen;
  const userFirst = new Chess(fen).turn() === (userColor === "white" ? "w" : "b");
  return { kind, label: VARIANT_LABEL[kind], idea: transformIdeaText(e.idea, t), fen, userColor, line, keyMoves: line.filter((_, i) => (i % 2 === 0) === userFirst) };
}

/** All four symmetric variants of an endgame (identity, mirror, colour swap, both). */
export function symmetryVariants(e: Endgame): EndgameVariant[] {
  return SYMMETRIES.map((_, i) => symmetryVariant(e, i));
}

// ---- Random placements for the basic mates ----

function sq(file: number, rank: number): string {
  return FILES[file] + String(rank + 1);
}

function squareIsLight(s: string): boolean {
  return (FILES.indexOf(s[0]) + Number(s[1])) % 2 === 1;
}

function adjacent(a: string, b: string): boolean {
  return Math.abs(FILES.indexOf(a[0]) - FILES.indexOf(b[0])) <= 1 && Math.abs(Number(a[1]) - Number(b[1])) <= 1;
}

function buildFen(pieces: Record<string, string>, turn: "w" | "b"): string {
  const rows: string[] = [];
  for (let rank = 8; rank >= 1; rank--) {
    let s = "";
    let empty = 0;
    for (const f of FILES) {
      const p = pieces[f + rank];
      if (p) {
        if (empty) s += empty;
        empty = 0;
        s += p;
      } else empty++;
    }
    rows.push(s + (empty ? empty : ""));
  }
  return `${rows.join("/")} ${turn} - - 0 1`;
}

const MATE_PIECES: Record<RandomMate, string[]> = {
  kqk: ["Q"],
  krk: ["R"],
  kbbk: ["B", "B"],
  kbnk: ["B", "N"],
};

/** The white pieces (besides the king) in a random mate. */
export function randomMatePieces(kind: RandomMate): readonly string[] {
  return MATE_PIECES[kind];
}

/**
 * A random legal placement with WHITE (the strong side) to move that is a forced win by construction:
 *  - the kings are not adjacent and the lone king is not in check (so the position is legal with White to move);
 *  - none of the strong side's pieces can be captured by the lone king (nothing is "en prise"),
 *    which is the only way these endings are ever not won with the strong side to move;
 *  - K+B+B: the bishops stand on opposite colours (same-coloured bishops cannot mate);
 *  - K+B+N: needs nothing more, it is won from every position that obeys the rules above.
 * The caller colour-swaps it when the user should play Black.
 */
export function randomMatePlacement(kind: RandomMate, seed: number): { fen: string } {
  const next = rng(seed);
  const pick = () => sq(Math.floor(next() * 8), Math.floor(next() * 8));
  for (let attempt = 0; attempt < 5000; attempt++) {
    const wk = pick();
    const bk = pick();
    if (wk === bk || adjacent(wk, bk)) continue;
    const used = new Set([wk, bk]);
    const placed: { sq: string; piece: string }[] = [];
    let ok = true;
    for (const piece of MATE_PIECES[kind]) {
      const s = pick();
      if (used.has(s)) {
        ok = false;
        break;
      }
      used.add(s);
      placed.push({ sq: s, piece });
    }
    if (!ok) continue;
    if (kind === "kbbk") {
      const [a, b] = placed;
      if (squareIsLight(a.sq) === squareIsLight(b.sq)) continue;
    }
    const pieces: Record<string, string> = { [wk]: "K", [bk]: "k" };
    for (const p of placed) pieces[p.sq] = p.piece;
    // Black to move would show check / captures: reject those (White is to move in the real position).
    let probe: Chess;
    try {
      probe = new Chess(buildFen(pieces, "b"));
    } catch {
      continue;
    }
    if (probe.isCheck()) continue;
    if (probe.moves({ verbose: true }).some((m) => m.piece === "k" && m.captured)) continue;
    return { fen: buildFen(pieces, "w") };
  }
  // Practically unreachable (about 1 in 3 attempts succeeds); a fixed known-good position keeps the caller total.
  return { fen: "8/8/8/4k3/8/8/8/R3K3 w - - 0 1" };
}

// ---- The entry point ----

/**
 * One equivalent example of `e`, chosen by `seed` (use Date.now() when starting a game; the same seed
 * always reproduces the same variant, which is how the card re-shows the line after a practice game).
 */
export function makeVariant(e: Endgame, seed: number): EndgameVariant {
  const next = rng(seed);
  if (e.random) {
    const swapped = next() < 0.5;
    const placement = randomMatePlacement(e.random, Math.floor(next() * 4294967296));
    const fen = swapped ? transformFen(placement.fen, { mirror: false, swap: true }) : placement.fen;
    return { kind: "random", label: VARIANT_LABEL.random, idea: e.idea, fen, userColor: swapped ? "black" : "white", keyMoves: [], line: [] };
  }
  return symmetryVariant(e, Math.floor(next() * SYMMETRIES.length));
}
