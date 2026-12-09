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
  /** Plies on the live board; with `gameSetUp` decides whether the game counts as running. */
  moveCount?: number;
  /** A new game or Retry position was set up (counts as running before the first move). */
  gameSetUp?: boolean;
}

/** Tabs that show the live game. Review is one: it shows the game, but you cannot move there. */
const GAME_SCREENS: readonly GameMode[] = ["vs-computer", "pass-play", "analysis"];

/** True while a timed live game (vs engine or pass and play) has a running clock. */
export function isTimedGameLive(s: TimedGameState): boolean {
  if (s.gameOver || !s.isClockActive) return false;
  if (s.timeControl.category === "unlimited") return false;
  return s.liveMode === "vs-computer" || s.liveMode === "pass-play";
}

export interface ReplaceGameState {
  /** Mode of the live game (see `liveMode` in App); null when a PGN or stored game was opened. */
  liveMode: GameMode | null;
  gameOver: boolean;
  /** Plies played on the live board. */
  moveCount: number;
  /**
   * A new game or Retry position was set up in this session. Such a game counts as running from
   * that moment, before the first move (a Retry position has no moves yet, but it is a game).
   * The untouched default board at app start is not "set up", so it is replaced without a prompt.
   */
  gameSetUp?: boolean;
}

/** THE definition of "a live game is running": engine or pass and play, not over, set up or with moves. */
export function isLiveGameInProgress(s: ReplaceGameState): boolean {
  if (s.gameOver) return false;
  if (s.liveMode !== "vs-computer" && s.liveMode !== "pass-play") return false;
  return s.moveCount >= 1 || !!s.gameSetUp;
}

/**
 * ONE RULE for every "are you sure?" about the live game.
 *
 * A game counts as running from the moment it is set up (new game or Retry) until it ends.
 *  - Replace: opening a stored game or pasting a PGN would end it, so confirm
 *    (shouldConfirmReplacingGame).
 *  - Leave: plain tab switches that keep the game alive do not warn, except at the single moment the
 *    user walks away from the game's screens (Play tabs and Review) to another part of the app,
 *    where a running game (and its clock, if timed) is left behind. We warn once, on that exit.
 *    Moving between Play tabs, from Review back to Play, or between tabs that are already outside the
 *    game's screens (Tactics to Openings, Openings to Review) never warns.
 *  - Play to Review is a special exit: you cannot move in Review, so it warns only when a clock is
 *    actually ticking.
 */
export function shouldWarnBeforeLeaving(s: LeaveGameState): boolean {
  const running = isLiveGameInProgress({
    liveMode: s.liveMode,
    gameOver: s.gameOver,
    moveCount: s.moveCount ?? (s.isClockActive ? 1 : 0),
    gameSetUp: s.gameSetUp,
  });
  if (!running) return false;
  if (s.mode === s.nextMode) return false;
  if (!GAME_SCREENS.includes(s.mode)) return false;
  if (s.nextMode === "analysis") return s.mode !== "analysis" && isTimedGameLive(s);
  return !GAME_SCREENS.includes(s.nextMode);
}

export function leaveWarningMessage(nextMode: GameMode, clockRunning = true): string {
  if (nextMode === "analysis") {
    return "Your clock keeps running in Game Review, and you can't move there. Open Review anyway?";
  }
  return clockRunning
    ? "Your clock keeps running while you're on another tab. Leave anyway?"
    : "Your game is still running. Leave anyway?";
}

/** Opening a stored game or pasting a PGN replaces the board: confirm first if a live game is underway. */
export function shouldConfirmReplacingGame(s: ReplaceGameState): boolean {
  return isLiveGameInProgress(s);
}

export const REPLACE_GAME_MESSAGE = "This replaces the game you're playing. Continue?";
