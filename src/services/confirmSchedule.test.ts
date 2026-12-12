import { describe, expect, it } from "vitest";
import { INTERACTIVE_QUIET_MS, createThrottle, getConfirmContext, setConfirmContext, shouldRun } from "./confirmSchedule";

describe("shouldRun (pause decision)", () => {
  const base = { engineIdle: true };
  it("runs when nothing is going on", () => {
    expect(shouldRun({ ...base, mode: "openings", coachOpen: false, liveGame: false, sinceInteractiveMs: null })).toBeNull();
  });
  it("pauses while the coach is open even if the engine is idle", () => {
    expect(shouldRun({ ...base, coachOpen: true })).toBe("coach-open");
  });
  it("pauses during engine games and Engine Match", () => {
    expect(shouldRun({ ...base, mode: "vs-computer" })).toBe("engine-game");
    expect(shouldRun({ ...base, mode: "engine-match" })).toBe("engine-game");
  });
  it("pauses for 10 s after interactive work, then resumes", () => {
    expect(shouldRun({ ...base, sinceInteractiveMs: INTERACTIVE_QUIET_MS - 1 })).toBe("recent-interactive");
    expect(shouldRun({ ...base, sinceInteractiveMs: INTERACTIVE_QUIET_MS })).toBeNull();
  });
  it("live game wins, then busy engine", () => {
    expect(shouldRun({ engineIdle: false, liveGame: true, coachOpen: true })).toBe("live-game");
    expect(shouldRun({ engineIdle: false })).toBe("engine-busy");
  });
  it("context store merges patches", () => {
    setConfirmContext({ coachOpen: true });
    setConfirmContext({ mode: "analysis" });
    expect(getConfirmContext()).toMatchObject({ coachOpen: true, mode: "analysis" });
    setConfirmContext({ coachOpen: false, mode: null });
  });
});

describe("createThrottle", () => {
  it("applies the first value now and coalesces the rest to one per window (latest wins)", () => {
    let t = 0;
    const timers: { fn: () => void; at: number }[] = [];
    const seen: number[] = [];
    const th = createThrottle<number>((v) => seen.push(v), 1000, () => t, (fn, ms) => (timers.push({ fn, at: t + ms }), timers.length), () => {});
    th.push(1);
    t = 100; th.push(2);
    t = 200; th.push(3);
    expect(seen).toEqual([1]);
    expect(timers).toHaveLength(1);
    t = 1000; timers[0].fn();
    expect(seen).toEqual([1, 3]);
  });
  it("cancel drops the pending value; flush applies it", () => {
    let t = 0;
    const seen: number[] = [];
    const th = createThrottle<number>((v) => seen.push(v), 1000, () => t, () => 1, () => {});
    th.push(1); t = 10; th.push(2); th.cancel();
    expect(seen).toEqual([1]);
    th.push(3); th.flush();
    expect(seen).toEqual([1, 3]);
  });
});
