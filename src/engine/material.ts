import { Chess } from "chess.js";

export type CapturablePiece = "p" | "n" | "b" | "r" | "q";

const VALUES: Record<CapturablePiece, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const START: Record<CapturablePiece, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
/** Display order: most valuable first. */
const ORDER: CapturablePiece[] = ["q", "r", "b", "n", "p"];

export interface MaterialSummary {
  /** Black pieces White has taken (what is missing from Black's starting set). */
  capturedByWhite: CapturablePiece[];
  /** White pieces Black has taken. */
  capturedByBlack: CapturablePiece[];
  /** Material on board, White minus Black (P1 N3 B3 R5 Q9). Positive means White is ahead. */
  diff: number;
}

/**
 * Captured pieces are "starting count minus pieces still on the board" per type, clamped at 0 (a
 * promotion can put more than the starting count of a type on the board). The material difference
 * is defined by material on the board, not by a capture tally, so a promoted queen counts as a
 * queen and the pawn it came from counts as already lost. A trade therefore nets to equal.
 */
export function summarizeMaterial(fen: string): MaterialSummary {
  const onBoard = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const row of new Chess(fen).board()) {
    for (const sq of row) {
      if (sq && sq.type !== "k") onBoard[sq.color][sq.type as CapturablePiece]++;
    }
  }
  const missing = (color: "w" | "b") =>
    ORDER.flatMap((t) => Array<CapturablePiece>(Math.max(0, START[t] - onBoard[color][t])).fill(t));
  const total = (color: "w" | "b") => ORDER.reduce((s, t) => s + VALUES[t] * onBoard[color][t], 0);
  return { capturedByWhite: missing("b"), capturedByBlack: missing("w"), diff: total("w") - total("b") };
}
