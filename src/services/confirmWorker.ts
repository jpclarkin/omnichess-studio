/**
 * Background loop that confirms mistakes with a deeper search (see confirmSearch.ts).
 *
 * Scheduling and pause rules are pure functions; `createConfirmWorker` is the loop with every
 * dependency injected (so tests use a fake engine); `startConfirmWorker` is the thin driver that
 * wires the stockfishService singleton, the confirmLog store and the live-game flag.
 *
 * Rules: one position at a time, LOW priority, only when the engine has nothing running or queued
 * (so a drill check, bot move, coach search or review search always goes first), paused while a
 * live game is in progress, at most `HOURLY_CAP` positions per rolling hour, due drills first and
 * the costliest (highest win-chance drop) first.
 */
import { EngineCancelled, stockfishService } from "../engine/stockfishService";
import { getConfirmContext, setConfirmContext, shouldRun, type PauseReason } from "./confirmSchedule";
import { CONFIRM_KEY, confirmLog, confirmMistake, type AnalyzeFn, type ConfirmResult, type ConfirmTarget } from "./confirmSearch";

export const HOURLY_CAP = 40;
export const BUDGET_WINDOW_MS = 60 * 60 * 1000;
const GAP_MS = 400;
const PAUSED_RECHECK_MS = 4000;

export interface ConfirmCandidate extends ConfirmTarget {
  /** Mover's win-chance drop in the stored analysis. */
  winDrop: number;
  /** The drill is due now (never attempted, or its review time has come). */
  due: boolean;
}

/** Due drills first, then the largest stored drop, then id for a stable order. Skipped ids are left out. */
export function orderCandidates(list: readonly ConfirmCandidate[], skip: ReadonlySet<string> = new Set()): ConfirmCandidate[] {
  return list
    .filter((c) => !skip.has(c.id))
    .sort((a, b) => Number(b.due) - Number(a.due) || b.winDrop - a.winDrop || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export type { PauseReason };
/** Kept for callers of the old name; the rules live in confirmSchedule.shouldRun. */
export const pauseReason = shouldRun;

/** Rolling-window cap: `starts` are the times positions were started. retryAt is when the next slot opens. */
export function budgetCheck(starts: readonly number[], now: number, cap = HOURLY_CAP, windowMs = BUDGET_WINDOW_MS): { allowed: boolean; retryAt: number | null } {
  const recent = starts.filter((t) => now - t < windowMs).sort((a, b) => a - b);
  if (recent.length < cap) return { allowed: true, retryAt: null };
  return { allowed: false, retryAt: recent[recent.length - cap] + windowMs };
}

export type StepOutcome = "stopped" | "idle" | "paused" | "budget" | "done" | "failed";

export interface WorkerState {
  /** Positions still waiting for a deeper check. */
  pending: number;
  paused: PauseReason | "budget" | null;
  running: boolean;
}

export interface ConfirmWorkerDeps {
  analyze: AnalyzeFn;
  engineName: () => string;
  isIdle: () => boolean;
  liveGame: () => boolean;
  /** Coach open / current mode (App state). Optional: absent means "no extra pause rules". */
  context?: () => { coachOpen: boolean; mode: import("../types/chess").GameMode | null };
  /** ms since the last interactive (high-priority) search started, or null. */
  sinceInteractive?: () => number | null;
  candidates: () => ConfirmCandidate[];
  /** True when the id already has a stored result. */
  has: (id: string) => boolean;
  save: (r: ConfirmResult) => Promise<void>;
  now: () => number;
  /** Cancel an in-flight search of ours. */
  cancel: () => void;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (h: unknown) => void;
  cap?: number;
  onState?: (s: WorkerState) => void;
}

export function createConfirmWorker(deps: ConfirmWorkerDeps) {
  const cap = deps.cap ?? HOURLY_CAP;
  const starts: number[] = [];
  const failed = new Set<string>();
  let stopped = true;
  let started = false;
  let running = false;
  let timer: unknown = null;
  let state: WorkerState = { pending: 0, paused: null, running: false };

  const publish = (patch: Partial<WorkerState>) => {
    const next = { ...state, ...patch };
    if (next.pending === state.pending && next.paused === state.paused && next.running === state.running) return;
    state = next;
    deps.onState?.(state);
  };
  const pendingList = () => orderCandidates(deps.candidates().filter((c) => !deps.has(c.id)), failed);

  /** One scheduling decision plus at most one confirmation. */
  async function step(): Promise<StepOutcome> {
    if (stopped) return "stopped";
    const list = pendingList();
    publish({ pending: list.length });
    if (!list.length) {
      publish({ paused: null });
      return "idle";
    }
    const reason = shouldRun({ liveGame: deps.liveGame(), ...deps.context?.(), sinceInteractiveMs: deps.sinceInteractive?.() ?? null, engineIdle: deps.isIdle() });
    if (reason) {
      publish({ paused: reason });
      return "paused";
    }
    const now = deps.now();
    const budget = budgetCheck(starts, now, cap);
    if (!budget.allowed) {
      publish({ paused: "budget" });
      nextRetryAt = budget.retryAt;
      return "budget";
    }
    publish({ paused: null, running: true });
    const target = list[0];
    starts.push(now);
    let result: ConfirmResult | null = null;
    try {
      result = await confirmMistake(deps.analyze, target, deps.engineName(), deps.now());
    } catch (e) {
      if (!(e instanceof EngineCancelled)) console.warn("[confirm] search failed", e);
    }
    if (stopped) {
      publish({ running: false });
      return "stopped";
    }
    if (!result) {
      failed.add(target.id); // engine unavailable or too shallow: not retried this session
      publish({ running: false, pending: list.length - 1 });
      return "failed";
    }
    await deps.save(result);
    publish({ running: false, pending: list.length - 1 });
    return "done";
  }

  let nextRetryAt: number | null = null;

  function schedule(ms: number) {
    if (stopped) return;
    if (timer !== null) deps.clearTimer(timer);
    timer = deps.setTimer(() => {
      timer = null;
      void loop();
    }, ms);
  }

  async function loop() {
    if (running || stopped) return;
    running = true;
    let out: StepOutcome;
    try {
      out = await step();
    } finally {
      running = false;
    }
    if (out === "done" || out === "failed") schedule(GAP_MS);
    else if (out === "paused") schedule(PAUSED_RECHECK_MS);
    else if (out === "budget") schedule(Math.max(1000, (nextRetryAt ?? deps.now()) - deps.now()));
    // idle / stopped: wait for poke()
  }

  return {
    start() {
      if (started && !stopped) return;
      started = true;
      stopped = false;
      schedule(0);
    },
    /** Candidates changed (new analysis, attempts): look again soon. */
    poke() {
      if (stopped || running) return;
      publish({ pending: pendingList().length });
      schedule(0);
    },
    /** Cancel the timer and any in-flight search. Safe to call twice. */
    stop() {
      stopped = true;
      if (timer !== null) deps.clearTimer(timer);
      timer = null;
      deps.cancel();
      publish({ running: false });
    },
    step,
    state: () => state,
  };
}

export type ConfirmWorker = ReturnType<typeof createConfirmWorker>;

// ---- Driver ----

/** App reports whether a live game is in progress (isLiveGameInProgress); confirmation pauses while it is. */
export function setLiveGameInProgress(v: boolean) {
  setConfirmContext({ liveGame: v });
}

/** Wire the worker to the shared engine singleton and the confirmation store. Call `.start()`, and `.stop()` on unmount. */
export function startConfirmWorker(candidates: () => ConfirmCandidate[], onState?: (s: WorkerState) => void): ConfirmWorker {
  return createConfirmWorker({
    analyze: (fen, opts, o) => stockfishService.analyze(fen, opts, o),
    engineName: () => stockfishService.getEngineName(),
    isIdle: () => stockfishService.isIdle(),
    liveGame: () => getConfirmContext().liveGame,
    context: getConfirmContext,
    sinceInteractive: () => stockfishService.msSinceInteractive(),
    candidates,
    has: (id) => confirmLog.snapshot().has(id),
    save: (r) => confirmLog.put(r),
    now: Date.now,
    cancel: () => stockfishService.cancelKey(CONFIRM_KEY),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    onState,
  });
}

/** Drills worth confirming: mistake-class drills only (inaccuracies are not drilled by default). */
export function candidatesFrom(
  mistakes: readonly { id: string; gameId: string; ply: number; fen: string; color: "w" | "b"; playedSan: string; winDrop: number }[],
  isDueFn: (id: string) => boolean,
): ConfirmCandidate[] {
  return mistakes.map((m) => ({
    id: m.id, gameId: m.gameId, ply: m.ply, fen: m.fen, color: m.color, playedSan: m.playedSan, winDrop: m.winDrop, due: isDueFn(m.id),
  }));
}

/** Quiet one-line status for My mistakes. Empty string when there is nothing to say (the line's space is still reserved by the UI). */
export function confirmStatusText(s: WorkerState | null): string {
  if (!s || s.pending <= 0) return "";
  const n = `${s.pending} ${s.pending === 1 ? "position" : "positions"}`;
  if (s.paused === "coach-open") return `Deeper re-check of ${n} paused while the coach is open.`;
  if (s.paused === "engine-game") return `Deeper re-check of ${n} paused during engine games.`;
  if (s.paused === "live-game") return `Deeper re-check of ${n} paused while a game is in progress.`;
  if (s.paused === "budget") return `Deeper re-check of ${n} continues within the hour.`;
  return `Re-checking ${n} with a deeper search…`;
}
