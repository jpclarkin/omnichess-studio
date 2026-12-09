import type { GameMode, TimeControl } from "../types/chess";

export interface TimedGameState {
  /** Mode of the live game (see `liveMode` in App); null when a PGN or stored game was opened. */
  liveMode: GameMode | null;
  timeControl: Pick<TimeControl, "category">;
  /** The clock has started (it starts with the first move). */
  isClockActive: boolean;
  gameOver: boolean;
}

export interface LeaveGameState extends TimedGameState {
  /** Tab the user is on now. */
  mode: GameMode;
  /** Tab the user is switching to. */
  nextMode: GameMode;
}

/** Tabs that show the live game. Review is one: it shows the game, but you cannot move there. */
const GAME_SCREENS: readonly GameMode[] = ["vs-computer", "pass-play", "analysis"];

/** True while a timed live game (vs engine or pass and play) has a running clock. */
export function isTimedGameLive(s: TimedGameState): boolean {
  if (s.gameOver || !s.isClockActive) return false;
  if (s.timeControl.category === "unlimited") return false;
  return s.liveMode === "vs-computer" || s.liveMode === "pass-play";
}

/**
 * True when switching tabs would walk away from a timed game whose clock keeps running.
 * Moving between the Play tabs, or from Review back to Play, stays with the game: no warning.
 * Play to Review does warn, because you cannot move in Review while your clock runs.
 */
export function shouldWarnBeforeLeaving(s: LeaveGameState): boolean {
  if (!isTimedGameLive(s)) return false;
  if (s.mode === s.nextMode) return false;
  if (!GAME_SCREENS.includes(s.mode)) return false;
  if (s.nextMode === "analysis") return s.mode !== "analysis";
  return !GAME_SCREENS.includes(s.nextMode);
}

export function leaveWarningMessage(nextMode: GameMode): string {
  return nextMode === "analysis"
    ? "Your clock keeps running in Game Review, and you can't move there. Open Review anyway?"
    : "Your clock keeps running while you're on another tab. Leave anyway?";
}

export interface ReplaceGameState {
  /** Mode of the live game (see `liveMode` in App); null when a PGN or stored game was opened. */
  liveMode: GameMode | null;
  gameOver: boolean;
  /** Plies played on the live board. */
  moveCount: number;
}

/** True while a live game (vs engine or pass and play) has moves and has not ended. */
export function isLiveGameInProgress(s: ReplaceGameState): boolean {
  if (s.gameOver || s.moveCount < 1) return false;
  return s.liveMode === "vs-computer" || s.liveMode === "pass-play";
}

/** Opening a stored game or pasting a PGN replaces the board: confirm first if a live game is underway. */
export function shouldConfirmReplacingGame(s: ReplaceGameState): boolean {
  return isLiveGameInProgress(s);
}

export const REPLACE_GAME_MESSAGE = "This replaces the game you're playing. Continue?";
