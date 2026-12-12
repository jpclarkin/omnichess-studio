import { Chess } from "chess.js";

export interface ReplayedPosition {
  game: Chess;
  lastMove: { from: string; to: string } | null;
}

/**
 * Replay the first `ply` moves of `sans` on a fresh board (from `startFen` for a game that began from a custom position). Pure: never touches
 * any live game, so Game Review can keep its own view of a position.
 */
export function replayToPly(sans: readonly string[], ply: number, startFen?: string): ReplayedPosition {
  let game: Chess;
  try {
    game = startFen ? new Chess(startFen) : new Chess();
  } catch {
    game = new Chess();
  }
  for (const san of sans.slice(0, Math.max(0, ply))) {
    try {
      game.move(san);
    } catch {
      // Skip a move that doesn't apply; the rest of the replay still runs.
    }
  }
  const last = game.history({ verbose: true }).at(-1);
  return { game, lastMove: last ? { from: last.from, to: last.to } : null };
}
