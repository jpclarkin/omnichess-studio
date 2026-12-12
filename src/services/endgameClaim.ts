/**
 * "Claim the win" / "Claim the draw" in an endgame practice game.
 *
 * The tablebase answer (Lichess, <= 7 pieces; see tablebaseService) says whether the position is a proven win or draw
 * for the user. A won start position is already a win, so the button must not appear before the user has done
 * something with it: a win can be claimed only after the user has moved AND either the material has changed since
 * the start (a pawn queened, something was traded: the ending has been converted) or mate is at most MAX_CLAIM_MATE_MOVES away.
 * A draw can be claimed only when it is dead: at most 4 pieces on the board and at least 10 user moves played.
 * If the tablebase is unreachable there is no answer, so no button (the game is simply played to the end).
 */
export const MAX_CLAIM_MATE_MOVES = 6;
export const DRAW_CLAIM_MAX_PIECES = 4;
export const DRAW_CLAIM_MIN_MOVES = 10;

export interface ClaimTablebase {
  /** Result for the side to move in `fen`. */
  category: string;
  /** Distance to mate in plies, when the tablebase gives it. */
  dtm: number | null;
}

export interface ClaimInput {
  goal: "win" | "draw";
  /** The user's colour in the practice game. */
  user: "w" | "b";
  startFen: string;
  fen: string;
  userMoves: number;
  gameOver: boolean;
  tablebase: ClaimTablebase | null;
}

/** Piece letters on the board of a FEN, sorted: the material signature. */
export function materialSignature(fen: string): string {
  return [...fen.split(" ")[0]].filter((c) => /[a-zA-Z]/.test(c)).sort().join("");
}

export function pieceCountOf(fen: string): number {
  return materialSignature(fen).length;
}

/** The tablebase category from the user's point of view ("win" / "draw" / "loss" / other). */
export function userCategory(fen: string, user: "w" | "b", category: string): string {
  const turn = fen.split(" ")[1];
  if (turn === user) return category;
  return category === "win" ? "loss" : category === "loss" ? "win" : category;
}

export function claimOffer(i: ClaimInput): "win" | "draw" | null {
  if (i.gameOver || !i.tablebase || i.userMoves < 1) return null;
  const view = userCategory(i.fen, i.user, i.tablebase.category);
  if (i.goal === "win") {
    if (view !== "win") return null;
    const converted = materialSignature(i.fen) !== materialSignature(i.startFen);
    const mateSoon = i.tablebase.dtm != null && Math.abs(i.tablebase.dtm) <= MAX_CLAIM_MATE_MOVES * 2;
    return converted || mateSoon ? "win" : null;
  }
  if (view !== "draw") return null;
  return pieceCountOf(i.fen) <= DRAW_CLAIM_MAX_PIECES && i.userMoves >= DRAW_CLAIM_MIN_MOVES ? "draw" : null;
}
