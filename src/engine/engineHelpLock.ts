import type { GameMode } from "../types/chess";

/**
 * What Game Review needs to know to decide whether engine help (engine lines, previews,
 * best-move hints, live eval, opening book, tablebase) may be shown.
 */
export interface EngineHelpState {
  /**
   * Mode of the game the user started with New Game (or the default game at app start), kept
   * separately from the screen mode because Review overwrites `mode` with "analysis".
   * Null when there is no live game (a PGN or stored game was opened instead).
   */
  liveMode: GameMode | null;
  /** The game has ended (checkmate, resignation, timeout, draw) or is a loaded game. */
  gameOver: boolean;
  /** The game on the board was opened for review (stored/synced game or pasted PGN). */
  openedForReview: boolean;
}

export const ENGINE_HELP_LOCKED_MESSAGE =
  "Engine help is locked while your game is in progress. It unlocks when the game ends, or you can resign or start a new game.";

/**
 * True while a live game against the engine, or a Pass & Play game, is still in progress.
 * Review stays open, but engine-derived help must not be shown. One rule, used everywhere.
 */
export function engineHelpLocked(state: EngineHelpState): boolean {
  if (state.gameOver || state.openedForReview) return false;
  return state.liveMode === "vs-computer" || state.liveMode === "pass-play";
}

export const COACH_LOCKED_MESSAGE =
  "The AI Coach can name engine moves, so it follows the same lock as engine help. It unlocks when the game ends, or you can resign or start a new game.";

/**
 * Move classifications (grade badges, stars, labels) are engine judgments, so they follow the
 * engine-help lock. Pass the result of `engineHelpLocked`; returns undefined while locked.
 */
export function gradeForDisplay<G>(grade: G | undefined, locked: boolean): G | undefined {
  return locked ? undefined : grade;
}
