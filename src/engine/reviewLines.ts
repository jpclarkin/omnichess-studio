/**
 * Pure helpers for the Review "Lines" selector.
 *
 * Saved analysis only stores the top 2 lines per position (MultiPV 2, see
 * gameAnalysis.ts), so asking for 3 lines needs a live search with
 * MultiPV = the selection. These helpers decide when that is needed and
 * explain a shortfall.
 */
import { Chess } from "chess.js";

export const REVIEW_LINES_KEY = "review-lines";

/** Number of legal moves in `fen` (0 if the FEN is invalid or the game is over). */
export function legalMoveCount(fen: string): number {
  try {
    return new Chess(fen).moves().length;
  } catch {
    return 0;
  }
}

/** A live search is needed only if the saved lines cannot cover min(selection, legal moves). */
export function needsLiveLines(storedCount: number, selection: number, legalMoves: number): boolean {
  return storedCount < Math.min(selection, legalMoves);
}

/** Why fewer lines than requested are shown, or null if nothing needs explaining. */
export function linesShortfallNotice(shown: number, requested: number, legalMoves: number): string | null {
  if (shown >= requested) return null;
  if (legalMoves > 0 && legalMoves <= shown) {
    return `Only ${legalMoves} legal move${legalMoves === 1 ? "" : "s"} in this position.`;
  }
  return `The engine returned ${shown} of ${requested} lines.`;
}
