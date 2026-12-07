import type { Chess } from "chess.js";

export interface StatusText {
  /** "White to move", or the result when the position is over ("Checkmate — Black wins"). */
  turnText: string;
  /** "Move 3": the full-move number of the position, read from the position itself. */
  moveText: string;
  /** Appended after the turn text while the side to move is in check (not checkmated). */
  checkText: string;
}

/** Status-bar text for one position, so it can follow whichever position the board shows. */
export function statusText(game: Chess): StatusText {
  const moveNumber = Number(game.fen().split(" ")[5]) || 1;
  const side = game.turn() === "w" ? "White" : "Black";
  const winner = game.turn() === "w" ? "Black" : "White";
  let turnText = `${side} to move`;
  let checkText = "";
  if (game.isCheckmate()) turnText = `Checkmate — ${winner} wins`;
  else if (game.isStalemate()) turnText = "Stalemate — draw";
  else if (game.isDraw()) turnText = "Draw";
  else if (game.inCheck()) checkText = " — In Check";
  return { turnText, moveText: `Move ${moveNumber}`, checkText };
}

/** One-line form, e.g. "White to move, Move 3". */
export function statusLine(game: Chess): string {
  const s = statusText(game);
  return `${s.turnText}${s.checkText}, ${s.moveText}`;
}
