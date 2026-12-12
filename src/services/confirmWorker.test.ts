import { describe, expect, it } from "vitest";
import {
  budgetCheck, candidatesFrom, confirmStatusText, createConfirmWorker, orderCandidates, pauseReason, HOURLY_CAP,
  type ConfirmCandidate, type ConfirmWorkerDeps, type WorkerState,
} from "./confirmWorker";
import type { AnalyzeFn, ConfirmResult } from "./confirmSearch";
import type { EngineLine, SearchResult } from "../engine/stockfishService";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const cand = (id: string, winDrop: number, due: boolean): ConfirmCandidate => ({ id, gameId: "g", ply: 1, fen: START, color: "w", playedSan: "a3", winDrop, due });

describe("orderCandidates", () => {
  it("due first, then highest drop, then id; skipped ids dropped", () => {
    const out = orderCandidates([cand("a", 0.5, false), cand("b", 0.2, true), cand("c", 0.3, true), cand("d", 0.3, true), cand("e", 0.9, true)], new Set(["e"]));
    expect(out.map((c) => c.id)).toEqual(["c", "d", "b", "a"]);
  });
});

describe("pauseReason", () => {
  it("live game wins, then busy engine, else null", () => {
    expect(pauseReason({ liveGame: true, engineIdle: false })).toBe("live-game");
    expect(pauseReason({ liveGame: false, engineIdle: false })).toBe("engine-busy");
    expect(pauseReason({ liveGame: false, engineIdle: true })).toBeNull();
  });
});

describe("budgetCheck", () => {
  it("allows under the cap and reports when a slot opens", () => {
    const hour = 3_600_000;
    expect(budgetCheck([], 0, 2).allowed).toBe(true);
    expect(budgetCheck([0], 10, 2).allowed).toBe(true);
    const full = budgetCheck([0, 100], 200, 2);
    expect(full).toEqual({ allowed: false, retryAt: hour });
    expect(budgetCheck([0, 100], hour, 2).allowed).toBe(true); // the first start has left the window
    expect(HOURLY_CAP).toBe(40);
  });
});

describe("confirmStatusText", () => {
  it("quiet when nothing is pending", () => {
    expect(confirmStatusText(null)).toBe("");
    expect(confirmStatusText({ pending: 0, paused: null, running: false })).toBe("");
    expect(confirmStatusText({ pending: 12, paused: null, running: true })).toBe("Re-checking 12 positions with a deeper search…");
    expect(confirmStatusText({ pending: 1, paused: "engine-busy", running: false })).toBe("Re-checking 1 position with a deeper search…");
    expect(confirmStatusText({ pending: 3, paused: "live-game", running: false })).toContain("paused while a game");
  });
});

describe("candidatesFrom", () => {
  it("maps drills with due-ness", () => {
    const c = candidatesFrom([{ id: "g#1", gameId: "g", ply: 1, fen: START, color: "w", playedSan: "a3", winDrop: 0.2 }], (id) => id === "g#1");
    expect(c[0]).toMatchObject({ id: "g#1", due: true, winDrop: 0.2 });
  });
});

// ---- worker loop with a fake engine ----
const cp = (n: number) => ({ cp: n, mate: null });
const line = (uci: string, san: string, score: number): EngineLine => ({ rank: 1, score: cp(score), pvUci: [uci], pvSan: [san], depth: 18 });
const res = (fen: string, lines: EngineLine[]): SearchResult => ({ fen, bestMoveUci: lines[0]?.pvUci[0] ?? "", bestMoveSan: lines[0]?.pvSan[0] ?? "", lines, depth: 18, source: "stockfish" });

function harness(over: Partial<ConfirmWorkerDeps> & { cands?: ConfirmCandidate[] } = {}) {
  const saved = new Map<string, ConfirmResult>();
  const analyzed: string[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  const states: WorkerState[] = [];
  let t = 1_000;
  let cancelled = 0;
  const analyze: AnalyzeFn = async (fen) => {
    analyzed.push(fen);
    // Before-position: e4 best. After a3: Black to move, White is much worse.
    return fen === START ? res(fen, [line("e2e4", "e4", 30)]) : res(fen, [line("e7e5", "e5", -400)]);
  };
  const deps: ConfirmWorkerDeps = {
    analyze, engineName: () => "SF", isIdle: () => true, liveGame: () => false,
    candidates: () => over.cands ?? [cand("g#1", 0.2, true)],
    has: (id) => saved.has(id), save: async (r) => void saved.set(r.id, r),
    now: () => t, cancel: () => void cancelled++,
    setTimer: (fn, ms) => (timers.push({ fn, ms }), timers.length), clearTimer: () => {},
    onState: (s) => states.push(s),
    ...over,
  };
  const w = createConfirmWorker(deps);
  return { w, saved, analyzed, timers, states, advance: (ms: number) => void (t += ms), cancelled: () => cancelled };
}

describe("createConfirmWorker", () => {
  it("confirms the most urgent candidate first, one per step, and marks it done", async () => {
    const h = harness({ cands: [cand("g#2", 0.5, false), cand("g#1", 0.2, true)] });
    h.w.start();
    expect(await h.w.step()).toBe("done");
    expect([...h.saved.keys()]).toEqual(["g#1"]); // due beats larger drop
    expect(await h.w.step()).toBe("done");
    expect([...h.saved.keys()]).toEqual(["g#1", "g#2"]);
    expect(await h.w.step()).toBe("idle");
    expect(h.saved.get("g#1")?.status).toBe("confirmed");
  });
  it("does not search while the engine is busy or a live game is running, then resumes", async () => {
    let idle = false;
    let live = true;
    const h = harness({ isIdle: () => idle, liveGame: () => live });
    h.w.start();
    expect(await h.w.step()).toBe("paused");
    expect(h.w.state().paused).toBe("live-game");
    live = false;
    expect(await h.w.step()).toBe("paused");
    expect(h.w.state().paused).toBe("engine-busy");
    expect(h.analyzed).toHaveLength(0);
    idle = true;
    expect(await h.w.step()).toBe("done");
    expect(h.analyzed.length).toBeGreaterThan(0);
  });
  it("pauses while the coach is open or after recent interactive work", async () => {
    let coach = true;
    let since: number | null = 2_000;
    const h = harness({ context: () => ({ coachOpen: coach, mode: null }), sinceInteractive: () => since });
    h.w.start();
    expect(await h.w.step()).toBe("paused");
    expect(h.w.state().paused).toBe("coach-open");
    coach = false;
    expect(await h.w.step()).toBe("paused");
    expect(h.w.state().paused).toBe("recent-interactive");
    since = 11_000;
    expect(await h.w.step()).toBe("done");
  });
  it("caps work per rolling window and resumes when a slot opens", async () => {
    const cands = [cand("g#1", 0.3, true), cand("g#2", 0.2, true), cand("g#3", 0.1, true)];
    const h = harness({ cands, cap: 2 });
    h.w.start();
    expect(await h.w.step()).toBe("done");
    expect(await h.w.step()).toBe("done");
    expect(await h.w.step()).toBe("budget");
    expect(h.saved.size).toBe(2);
    h.advance(3_600_001);
    expect(await h.w.step()).toBe("done");
    expect(h.saved.size).toBe(3);
  });
  it("a failed search is not retried in the same session and does not block others", async () => {
    let first = true;
    const h = harness({
      cands: [cand("g#1", 0.9, true), cand("g#2", 0.1, true)],
      analyze: async (fen) => (first ? ((first = false), { fen, bestMoveUci: "", bestMoveSan: "", lines: [], depth: 0, source: "unavailable" as const }) : res(fen, [line("e2e4", "e4", 30)])),
    });
    h.w.start();
    expect(await h.w.step()).toBe("failed");
    expect(await h.w.step()).toBe("done");
    expect([...h.saved.keys()]).toEqual(["g#2"]);
    expect(await h.w.step()).toBe("idle");
  });
  it("stop cancels the in-flight search and later steps do nothing", async () => {
    const h = harness();
    h.w.start();
    h.w.stop();
    expect(h.cancelled()).toBe(1);
    expect(await h.w.step()).toBe("stopped");
    expect(h.analyzed).toHaveLength(0);
  });
  it("a result that arrives after stop is discarded", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const h = harness({ analyze: async (fen) => (await gate, res(fen, [line("e2e4", "e4", 30)])) });
    h.w.start();
    const p = h.w.step();
    h.w.stop();
    release();
    expect(await p).toBe("stopped");
    expect(h.saved.size).toBe(0);
  });
  it("reports pending count through onState", async () => {
    const h = harness({ cands: [cand("g#1", 0.2, true), cand("g#2", 0.1, true)] });
    h.w.start();
    await h.w.step();
    expect(h.states.some((s) => s.pending === 2)).toBe(true);
    expect(h.w.state().pending).toBe(1);
  });
});
