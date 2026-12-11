import type { GameMode } from "../types/chess";

/**
 * The only side Retry may start from, or null when there is no single user side (Pass & Play,
 * pasted PGNs). A stored game or a game vs the engine has a known human color; retrying the
 * opponent's mistake would otherwise put the user on the opponent's side.
 */
export function retrySide(s: {
  liveMode: GameMode | null;
  storedGameId: string | null;
  playerColor: "w" | "b";
}): "w" | "b" | null {
  if (s.storedGameId) return s.playerColor;
  if (s.liveMode === "vs-computer") return s.playerColor;
  return null;
}

/** Retry is offered on a move only when it was played by the user's side (or no side is known). */
export function canRetryMove(moveColor: "w" | "b", side: "w" | "b" | null): boolean {
  return side === null || moveColor === side;
}
