// Pure chess-clock rules. Clocks belong to a color, never to a screen position.
export type Side = "w" | "b";

export interface Clocks {
  w: number;
  b: number;
}

/** Which color's clock runs, or null when no clock should tick. */
export function sideToTick(turn: Side, clockActive: boolean, gameOver: boolean, unlimited: boolean): Side | null {
  return clockActive && !gameOver && !unlimited ? turn : null;
}

/** One-second tick of a single clock. `flagged` is true when it reaches zero. */
export function tickSeconds(seconds: number): { seconds: number; flagged: boolean } {
  const next = seconds <= 1 ? 0 : seconds - 1;
  return { seconds: next, flagged: next === 0 };
}

/** One-second tick for `side`. `flagged` is the side that ran out, if any. */
export function tickClock(clocks: Clocks, side: Side): { clocks: Clocks; flagged: Side | null } {
  const t = tickSeconds(clocks[side]);
  return { clocks: { ...clocks, [side]: t.seconds }, flagged: t.flagged ? side : null };
}

/** Increment goes to the side that just moved. */
export function applyIncrement(clocks: Clocks, mover: Side, increment: number): Clocks {
  return increment > 0 ? { ...clocks, [mover]: clocks[mover] + increment } : clocks;
}

export function flagMessage(flagged: Side): string {
  return flagged === "w"
    ? "White flagged on time. Black wins on time."
    : "Black flagged on time. White wins on time.";
}

/** Which color's clock each card shows. Top = opponent, bottom = the player. */
export function cardSides(playerColor: Side): { top: Side; bottom: Side } {
  return { top: playerColor === "w" ? "b" : "w", bottom: playerColor };
}
