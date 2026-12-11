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

/**
 * Charge `elapsedSec` of real (sub-second) thinking time to `side`. Clocks are kept as fractional
 * seconds so a fast engine move still costs its true time; `flagged` is the side that hit zero.
 */
export function chargeElapsed(clocks: Clocks, side: Side, elapsedSec: number): { clocks: Clocks; flagged: Side | null } {
  const spent = Number.isFinite(elapsedSec) && elapsedSec > 0 ? elapsedSec : 0;
  const next = Math.max(0, clocks[side] - spent);
  return { clocks: { ...clocks, [side]: next }, flagged: next <= 0 ? side : null };
}

/** Display text: M:SS (floored, so any spent time shows), and M:SS.t tenths under ten seconds. */
export function formatClock(seconds: number): string {
  if (!(seconds > 0)) return "0:00";
  if (seconds < 10) return `0:0${(Math.floor(seconds * 10) / 10).toFixed(1)}`;
  const whole = Math.floor(seconds);
  const secs = whole % 60;
  return `${Math.floor(whole / 60)}:${secs < 10 ? "0" : ""}${secs}`;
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

/**
 * Clock values keyed by how many plies had been played when they were true:
 * `snaps[n]` = both clocks right after ply n was played (increment included), and
 * `snaps[0]` = the clocks before the first move. Missing keys mean "unknown".
 */
export type ClockSnapshots = Readonly<Record<number, Clocks>>;

/**
 * Record the clocks after a move. `plyAfter` is the ply count once the move is on the board,
 * `clocksNow` the clocks at the moment it was made (before the increment), `mover` the side that
 * moved. The first move also records the pre-move clocks as `snaps[0]`. Any entry at or beyond
 * `plyAfter` is replaced, so a stale future can never survive a takeback-then-replay.
 */
export function recordMoveClocks(
  snaps: ClockSnapshots,
  plyAfter: number,
  clocksNow: Clocks,
  mover: Side,
  increment: number,
): ClockSnapshots {
  const next: Record<number, Clocks> = {};
  for (const [k, v] of Object.entries(snaps)) if (Number(k) < plyAfter) next[Number(k)] = v;
  if (plyAfter === 1 && !next[0]) next[0] = clocksNow;
  next[plyAfter] = applyIncrement(clocksNow, mover, increment);
  return next;
}

/**
 * After a takeback leaves `plyAfter` plies on the board: the clocks to restore (the values from
 * when that position was first reached, so thinking time spent on the undone plies is NOT
 * refunded beyond that), or null when no snapshot exists (leave the clocks alone), plus the
 * snapshots that are still valid.
 */
export function restoreClocksAfterTakeback(
  snaps: ClockSnapshots,
  plyAfter: number,
): { clocks: Clocks | null; snaps: ClockSnapshots } {
  const kept: Record<number, Clocks> = {};
  for (const [k, v] of Object.entries(snaps)) if (Number(k) <= plyAfter) kept[Number(k)] = v;
  return { clocks: kept[plyAfter] ?? null, snaps: kept };
}

/** Clock text for a card: an em dash for untimed games, never "0:00". */
export function clockText(seconds: number, untimed: boolean): string {
  return untimed ? "\u2014" : formatClock(seconds);
}

/** Low-time warning styling applies only to timed games. */
export function isLowTime(seconds: number, untimed: boolean): boolean {
  return !untimed && seconds < 30;
}
