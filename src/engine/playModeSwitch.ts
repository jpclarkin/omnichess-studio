import type { GameMode } from "../types/chess";

export interface PlayModeSwitchState {
  /** Mode of the live game (see `liveMode` in App). */
  liveMode: GameMode | null;
  /** Tab the user is switching to. */
  nextMode: GameMode;
  gameOver: boolean;
  /** Plies played on the live board. */
  moveCount: number;
  /** Side to move now. */
  turn: "w" | "b";
  /** The human's color in a game vs the engine. */
  playerColor: "w" | "b";
  /** A new game or Retry position was set up (counts as a game before the first move). */
  gameSetUp?: boolean;
}

export interface PlayModeSwitch {
  /** Set `liveMode` to `nextMode` so it matches the mode actually being played. */
  syncLiveMode: boolean;
  /** Ask first: the switch changes who moves next. */
  confirm: boolean;
}

const isPlayMode = (m: GameMode | null): m is "vs-computer" | "pass-play" => m === "vs-computer" || m === "pass-play";

const hasEngineGame = (s: { moveCount: number; gameSetUp?: boolean }) => s.moveCount > 0 || !!s.gameSetUp;

/**
 * True while the Pass & Play tab is open but the board still belongs to an engine game (one that
 * was set up or has moves, finished or not). The tab then shows a start prompt instead of that
 * game, and the engine game's state is left untouched so Play restores it. Starting a Pass & Play
 * game replaces it, which goes through the usual replace confirmation.
 */
export function engineGameHeldOnPassPlay(s: {
  tab: GameMode;
  liveMode: GameMode | null;
  moveCount: number;
  gameSetUp?: boolean;
}): boolean {
  return s.tab === "pass-play" && s.liveMode === "vs-computer" && hasEngineGame(s);
}

/**
 * Header switch between Play vs Engine and Pass & Play. It starts nothing new (clocks, moves and
 * playerColor are untouched) but must keep `liveMode` equal to the mode being played. Only when a
 * game with moves is underway and the side to move is not the human's color does it change who
 * moves next (pass to engine: the engine takes over that side now; engine to pass: the human takes
 * over the engine's turn), so only then is a confirmation needed. A loaded game (liveMode null)
 * and non-play tabs are left alone.
 */
export function playModeSwitch(s: PlayModeSwitchState): PlayModeSwitch {
  // An engine game is on the board: Pass & Play must not adopt it (see engineGameHeldOnPassPlay).
  if (s.liveMode === "vs-computer" && s.nextMode === "pass-play" && hasEngineGame(s)) {
    return { syncLiveMode: false, confirm: false };
  }
  if (!isPlayMode(s.liveMode) || !isPlayMode(s.nextMode) || s.liveMode === s.nextMode) {
    return { syncLiveMode: false, confirm: false };
  }
  const inProgress = !s.gameOver && s.moveCount > 0;
  return { syncLiveMode: true, confirm: inProgress && s.turn !== s.playerColor };
}

export function playModeSwitchMessage(next: "vs-computer" | "pass-play"): string {
  return next === "pass-play"
    ? "Pass & Play lets you move for both sides, including the engine's turn. Switch anyway?"
    : "The engine will play the side that is to move now. Switch to Play vs Engine anyway?";
}

/**
 * Switching to Pass & Play while a PGN or stored game is on the board (`liveMode` null) must not
 * show that game: Pass & Play starts its own fresh two-player board. A live game (engine or pass
 * and play) is never replaced here; that case goes through `playModeSwitch` and its confirmation.
 */
export function shouldStartFreshPassPlay(liveMode: GameMode | null, nextMode: GameMode): boolean {
  return nextMode === "pass-play" && liveMode === null;
}

/**
 * Switching to Play vs Engine while a PGN or stored game is on the board (`liveMode` null) must not
 * show that game as an engine game: the Play tab starts its own fresh board instead.
 */
export function shouldStartFreshEnginePlay(liveMode: GameMode | null, nextMode: GameMode): boolean {
  return nextMode === "vs-computer" && liveMode === null;
}

/** Mode the New Game dialog opens in: the play tab being viewed, else the live game's mode. */
export function newGameInitialMode(tab: GameMode, liveMode: GameMode | null): "vs-computer" | "pass-play" {
  if (tab === "pass-play" || tab === "vs-computer") return tab;
  return liveMode === "pass-play" ? "pass-play" : "vs-computer";
}
