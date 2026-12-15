/**
 * How long a bot thinks before replying (the engine's `go movetime`).
 *
 * The bot's STRENGTH still comes from its UCI_Elo / Skill Level option; this only decides WHEN it
 * answers, so a bot feels like it is playing the selected time control instead of snapping back in
 * 150-500 ms. Caveat: Stockfish's limited modes get slightly stronger with more time, so the ladder
 * was re-checked with this policy (`npm run bot:ladder`, see scripts/bot-ladder.mjs).
 *
 * Pure and dependency-free (the ladder script imports this file directly under Node).
 */

export interface BotThinkInput {
  /** The bot's configured movetime (ms); scales the untimed think time. */
  baseMs: number;
  timeControl: { minutes: number; increment: number; category: string };
  /** The bot's clock in ms; null/undefined when the game is untimed. */
  remainingMs: number | null | undefined;
  opponentRemainingMs?: number | null;
  /** Half-moves played so far. */
  ply: number;
  /** Unlimited (full strength) bot. */
  isEngineFull?: boolean;
  /** Number of legal moves in the position; 1 means the move is forced. */
  legalMoveCount?: number;
}

export const THINK = {
  minMs: 150,
  maxMs: 20_000,
  untimedFloorMs: 1200,
  untimedFullMs: 1500,
  /** Share of the "ideal" per-move budget actually spent (keeps 15+10 at ~3-12 s per move). */
  scale: 0.4,
  openingPlies: 20,
  openingFactor: 0.6,
  /** Divisors of the remaining time by game phase (opening/middlegame/late). */
  divisors: { opening: 40, middle: 30, late: 20 },
  lateFromPly: 60,
  incrementShare: 0.8,
  maxShareOfRemaining: 0.2,
  lowClockMs: 10_000,
  lowClockFraction: 0.1,
  lowClockMaxMs: 400,
  jitter: 0.15,
} as const;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** `rng` returns [0,1); injectable so tests are deterministic. */
export function botThinkMs(input: BotThinkInput, rng: () => number = Math.random): number {
  const { baseMs, timeControl, remainingMs, ply, legalMoveCount } = input;
  if (legalMoveCount === 1) return THINK.minMs;
  const jitter = 1 + (rng() * 2 - 1) * THINK.jitter;

  const untimed = remainingMs == null || timeControl.category === "unlimited";
  if (untimed) {
    const floor = input.isEngineFull ? THINK.untimedFullMs : THINK.untimedFloorMs;
    return Math.round(clamp(Math.max(baseMs, floor) * jitter, THINK.minMs, THINK.maxMs));
  }

  const remaining = Math.max(0, remainingMs);
  const phase = ply < THINK.openingPlies ? "opening" : ply < THINK.lateFromPly ? "middle" : "late";
  let think = THINK.scale * (remaining / THINK.divisors[phase] + timeControl.increment * 1000 * THINK.incrementShare);
  if (phase === "opening") think *= THINK.openingFactor;
  think *= jitter;

  const baseTotalMs = timeControl.minutes * 60_000;
  const low = remaining < THINK.lowClockMs || remaining < baseTotalMs * THINK.lowClockFraction;
  let cap = Math.min(THINK.maxMs, remaining * THINK.maxShareOfRemaining);
  if (low) cap = Math.min(cap, THINK.lowClockMaxMs);
  // The floor wins over the cap: never below 150 ms even with a nearly empty clock.
  return Math.round(Math.max(THINK.minMs, Math.min(think, cap)));
}
