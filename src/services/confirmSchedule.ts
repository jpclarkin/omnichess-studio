/**
 * Pure scheduling rules and a small throttle for the background deeper re-check (confirmWorker).
 * No engine or React imports, so every decision is unit-testable.
 */
import type { GameMode } from "../types/chess";

/** Interactive (high-priority) engine work this recently keeps the re-check waiting. */
export const INTERACTIVE_QUIET_MS = 10_000;
/** Modes in which the engine is playing or being trained against: the re-check never runs. */
export const ENGINE_BUSY_MODES: readonly GameMode[] = ["vs-computer", "engine-match"];
/** Results and progress text reach React at most this often. */
export const UI_UPDATE_MS = 3_000;

/** App-level facts the scheduler needs. */
export interface ConfirmContext {
  coachOpen: boolean;
  mode: GameMode | null;
  liveGame: boolean;
}

export type PauseReason = "live-game" | "engine-game" | "coach-open" | "recent-interactive" | "engine-busy";

export interface ScheduleInput extends Partial<ConfirmContext> {
  engineIdle: boolean;
  /** ms since the last high-priority search started, or null if none yet. */
  sinceInteractiveMs?: number | null;
}

/** Why background confirmation must wait right now, or null when it may run (first matching rule wins). */
export function shouldRun(s: ScheduleInput): PauseReason | null {
  if (s.liveGame) return "live-game";
  if (s.mode && ENGINE_BUSY_MODES.includes(s.mode)) return "engine-game";
  if (s.coachOpen) return "coach-open";
  if (s.sinceInteractiveMs != null && s.sinceInteractiveMs < INTERACTIVE_QUIET_MS) return "recent-interactive";
  if (!s.engineIdle) return "engine-busy";
  return null;
}

// App-level store (like setLiveGameInProgress): App writes, the worker driver reads.
let ctx: ConfirmContext = { coachOpen: false, mode: null, liveGame: false };
export function setConfirmContext(patch: Partial<ConfirmContext>) {
  ctx = { ...ctx, ...patch };
}
export function getConfirmContext(): ConfirmContext {
  return ctx;
}

export interface Throttled<T> {
  push(v: T): void;
  /** Apply a pending value now. */
  flush(): void;
  cancel(): void;
}

/**
 * Leading + trailing throttle: the first value applies immediately, later ones are coalesced (latest wins)
 * and applied at most once per `ms`.
 */
export function createThrottle<T>(
  apply: (v: T) => void,
  ms: number,
  now: () => number = Date.now,
  setTimer: (fn: () => void, ms: number) => unknown = (fn, d) => setTimeout(fn, d),
  clearTimer: (h: unknown) => void = (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
): Throttled<T> {
  let last = -Infinity;
  let pending: { v: T } | null = null;
  let timer: unknown = null;
  const fire = () => {
    timer = null;
    if (!pending) return;
    const { v } = pending;
    pending = null;
    last = now();
    apply(v);
  };
  return {
    push(v) {
      pending = { v };
      if (timer !== null) return;
      const wait = last + ms - now();
      if (wait <= 0) fire();
      else timer = setTimer(fire, wait);
    },
    flush() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      fire();
    },
    cancel() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      pending = null;
    },
  };
}
