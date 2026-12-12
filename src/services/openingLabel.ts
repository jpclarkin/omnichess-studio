import type { Chess } from "chess.js";

/**
 * The move line the opening label is derived from. A previewed engine line is built from a FEN,
 * so its history is just the previewed moves ("g4" would read as the Grob); instead the label
 * keeps the real game's line (`baseLine`, the moves up to the viewed ply). A game that did not
 * start from the standard position has no opening at all.
 */
export function openingLineForView(game: Chess, baseLine?: string): string {
  if (baseLine !== undefined) return baseLine;
  if (game.getHeaders().FEN) return "";
  return game.history().join(" ");
}
