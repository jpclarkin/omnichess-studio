import { Chess, type Move } from "chess.js";

/** Copy a game INCLUDING its move history (`new Chess(game.fen())` drops it, so undo() would do nothing). */
export function cloneWithHistory(game: Chess): Chess {
  const copy = new Chess();
  copy.loadPgn(game.pgn());
  return copy;
}

/**
 * How many plies a takeback removes. Against the computer the user gets their
 * turn back: two plies when it is the user's move (theirs + the engine reply),
 * one when the engine is still thinking (just the user's move).
 */
export function takebackPlies(game: Chess, playerColor: "w" | "b", vsComputer: boolean): number {
  const available = game.history().length;
  if (!vsComputer) return Math.min(1, available);
  return Math.min(game.turn() === playerColor ? 2 : 1, available);
}

/** True when `game` has move history to undo (a game started from a FEN has none). */
export function canTakeBack(game: Chess): boolean {
  return game.history().length > 0;
}

/** A copy of `game` with the last `plies` plies undone, or null if that isn't possible. */
export function takeBack(game: Chess, plies: number): Chess | null {
  if (plies < 1 || game.history().length < plies) return null;
  const copy = cloneWithHistory(game);
  for (let i = 0; i < plies; i++) {
    if (!copy.undo()) return null;
  }
  return copy;
}

/**
 * A copy of `game` (history preserved) with `move` played, plus the played
 * move, or null if the move is illegal. Never mutates `game`.
 */
export function playOnCopy(
  game: Chess,
  move: string | { from: string; to: string; promotion?: string },
): { game: Chess; move: Move } | null {
  const copy = cloneWithHistory(game);
  try {
    return { game: copy, move: copy.move(move) };
  } catch {
    return null;
  }
}
