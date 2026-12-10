import { Chess } from "chess.js";

/** 0 = no hint, 1 = piece to move, 2 = piece and target square, 3 = the move itself. */
export type HintTier = 0 | 1 | 2 | 3;
export const MAX_HINT_TIER: HintTier = 3;

export interface HintMove {
  from: string;
  to: string;
  san: string;
  piece?: string;
}

/** Derive the source/target squares of the solution move (SAN) for the position in `fen`. Null if it isn't legal there. */
export function hintMoveFor(fen: string, san: string | undefined): HintMove | null {
  if (!san) return null;
  try {
    const m = new Chess(fen).move(san);
    return m ? { from: m.from, to: m.to, san: m.san, piece: m.piece } : null;
  } catch {
    return null;
  }
}

/** Squares to highlight for a tier: tier 1 the piece, tiers 2 and 3 the piece and its target. */
export function hintHighlights(move: HintMove | null, tier: HintTier): { from?: string; to?: string } {
  if (!move || tier < 1) return {};
  return tier === 1 ? { from: move.from } : { from: move.from, to: move.to };
}

export function nextHintTier(tier: HintTier): HintTier {
  return (tier >= MAX_HINT_TIER ? MAX_HINT_TIER : tier + 1) as HintTier;
}

/** A solve that used any hint or the solution is practice: it does not change rating or streak. */
export function solveCountsForRating(hintUsed: boolean): boolean {
  return !hintUsed;
}

const PIECE_NAMES: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

/** Hint wording for a tier given the solution move's piece type (`piece` is a chess.js piece letter). */
export function hintText(move: (HintMove & { piece?: string }) | null, tier: HintTier): string {
  if (!move) return "Look for checks, captures and threats first.";
  if (tier <= 1) return `Look at your ${PIECE_NAMES[move.piece ?? ""] ?? "piece"} on ${move.from}.`;
  if (tier === 2) return `Move the piece on ${move.from} to ${move.to}.`;
  return `Play ${move.san}.`;
}
