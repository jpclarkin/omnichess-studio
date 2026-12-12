import { describe, it, expect } from "vitest";
import {
  advance, buildSession, completeTask, currentStep, dayKey, dueTomorrow, endSession, parseToday, practiceDays, practiceStreak,
  progressLabel, recordDrill, sessionDrillCap, stepsOf, summarize, drillsLeft,
} from "./todaySession";

const now = new Date(2026, 11, 11, 10, 0).getTime();
const task = (id: string, kind: string, extra = {}) => ({ id, title: `T ${id}`, kind, ...extra });
const ids = (n: number) => Array.from({ length: n }, (_, i) => `d${i}`);

describe("sessionDrillCap", () => {
  it("defaults to 10 drills for a 60 minute day and never exceeds 20 or the due count", () => {
    expect(sessionDrillCap(undefined, 100)).toBe(10);
    expect(sessionDrillCap(60, 100)).toBe(10);
    expect(sessionDrillCap(240, 100)).toBe(20);
    expect(sessionDrillCap(60, 4)).toBe(4);
    expect(sessionDrillCap(0, 100)).toBe(3);
    expect(sessionDrillCap(60, 0)).toBe(0);
  });
});

describe("session queue and steps", () => {
  const s = buildSession({ now, dueIds: ids(30), tasks: [task("t1", "resource", { url: "https://x" }), task("t2", "drills"), task("t3", "review", { done: true }), task("t4", "review", { gameId: "g" })], minutes: 60 });
  it("caps drills, drops drill-kind and finished tasks", () => {
    expect(s.drillIds).toHaveLength(10);
    expect(s.tasks.map((t) => t.id)).toEqual(["t1", "t4"]);
    expect(stepsOf(s).map((x) => x.id)).toEqual(["drills", "t1", "t4", "summary"]);
  });
  it("labels progress", () => {
    expect(progressLabel(s)).toBe("Today: step 1 of 4 · 10 drills left");
    expect(progressLabel(advance(recordDrill(s, "d0", { correct: true, solved: true })))).toBe("Today: step 2 of 4 · 9 drills left");
  });
  it("no due drills: starts at the tasks", () => {
    const n = buildSession({ now, dueIds: [], tasks: [task("a", "resource")] });
    expect(currentStep(n).id).toBe("a");
  });
  it("advance walks to the summary and ends", () => {
    let x = s;
    x = advance(x);
    x = advance(x);
    expect(x.ended).toBe(false);
    x = advance(x);
    expect(currentStep(x).kind).toBe("summary");
    expect(x.ended).toBe(true);
    expect(advance(x).stepIndex).toBe(x.stepIndex);
  });
  it("completing the current task marks it and moves on; other ids are untouched", () => {
    const at = advance(s);
    const done = completeTask(at, "t1");
    expect(done.doneTasks).toEqual(["t1"]);
    expect(currentStep(done).id).toBe("t4");
    expect(completeTask(at, "nope")).toBe(at);
    expect(completeTask(done, "t1").doneTasks).toEqual(["t1"]);
  });
  it("endSession jumps to the summary", () => {
    const e = endSession(s);
    expect(currentStep(e).kind).toBe("summary");
    expect(e.ended).toBe(true);
  });
});

describe("drill results and summary", () => {
  it("first result sticks, solved can turn true, outsiders are ignored", () => {
    let s = buildSession({ now, dueIds: ids(3), tasks: [task("t", "resource")] });
    s = recordDrill(s, "d0", { correct: false, solved: false });
    s = recordDrill(s, "d0", { correct: true, solved: true });
    s = recordDrill(s, "d1", { correct: true, solved: true });
    expect(recordDrill(s, "zzz", { correct: true, solved: true })).toBe(s);
    expect(s.attempts.d0).toEqual({ correct: false, solved: true });
    expect(drillsLeft(s)).toBe(1);
    s = completeTask(advance(s), "t");
    expect(summarize(s, { streakDays: 3, tomorrowDue: 12 })).toEqual({ drillsSolved: 2, drillsTried: 2, firstTryPct: 50, tasksCompleted: 1, tasksTotal: 1, streakDays: 3, tomorrowDue: 12 });
  });
  it("null accuracy with no drills tried", () => {
    expect(summarize(buildSession({ now, dueIds: [], tasks: [] }), { streakDays: 0, tomorrowDue: 0 }).firstTryPct).toBeNull();
  });
});

describe("streak and tomorrow", () => {
  const at = (d: number) => new Date(2026, 11, d, 9).getTime();
  it("counts consecutive days ending today or yesterday", () => {
    const days = practiceDays([
      { kind: "drill_attempt", at: at(11) }, { kind: "puzzle_attempt", at: at(10) }, { kind: "task_done", at: at(9), payload: { done: true } },
      { kind: "task_done", at: at(8), payload: { done: false } }, { kind: "plan_built", at: at(7) },
    ]);
    expect(practiceStreak(days, now)).toBe(3);
    expect(practiceStreak(new Set([dayKey(at(10))]), now)).toBe(1);
    expect(practiceStreak(new Set([dayKey(at(8))]), now)).toBe(0);
  });
  it("tomorrow's due counts new, due and next-day drills", () => {
    const dueAt: Record<string, number> = { a: now - 1, b: now + 86_400_000, c: now + 5 * 86_400_000 };
    expect(dueTomorrow(["a", "b", "c", "n"], (id) => dueAt[id], now)).toBe(3);
  });
});

describe("parseToday", () => {
  it("round-trips a session from today and drops other days and junk", () => {
    const s = advance(buildSession({ now, dueIds: ids(2), tasks: [task("t", "resource", { url: "https://x" })] }));
    expect(parseToday(JSON.stringify(s), now)).toEqual(s);
    expect(parseToday(JSON.stringify(s), now + 2 * 86_400_000)).toBeNull();
    for (const bad of [null, "", "{x", "[]", "7", JSON.stringify({ v: 2 })]) expect(parseToday(bad, now)).toBeNull();
    const weird = parseToday(JSON.stringify({ v: 1, day: dayKey(now), tasks: "x", drillIds: [1], stepIndex: "q", attempts: 5 }), now);
    expect(weird?.drillIds).toEqual([]);
    expect(weird?.stepIndex).toBe(0);
  });
  it("clamps an out-of-range step", () => {
    const s = buildSession({ now, dueIds: ids(1), tasks: [] });
    expect(parseToday(JSON.stringify({ ...s, stepIndex: 99 }), now)!.stepIndex).toBe(1);
  });
});
