import { describe, it, expect } from "vitest";
import {
  advance, buildSession, completeTask, currentStep, dayKey, dueTomorrow, endSession, parseToday, practiceDays, practiceStreak,
  progressLabel, recordDrill, sessionDrillCap, stepsOf, summarize, drillsLeft, taskAction, dueHeaderText, stepTab, reminderVisible, planTaskCounts, tasksLine,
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

describe("R13-4 helpers", () => {
  const play = { label: "Play on Lichess", url: "https://lichess.org/" };
  it("a play task offers the play link and never a game", () => {
    expect(taskAction({ kind: "play", gameId: "g1" }, play)).toEqual({ kind: "link", label: "Play on Lichess", url: "https://lichess.org/", external: true });
    expect(taskAction({ kind: "play" }, null)).toBeNull();
  });
  it("review tasks open their game, link tasks open the link", () => {
    expect(taskAction({ kind: "review", gameId: "g1" }, play)).toEqual({ kind: "game", label: "Open game" });
    expect(taskAction({ kind: "resource", url: "https://x.test" }, play)?.kind).toBe("link");
    expect(taskAction({ kind: "lesson" }, play)).toBeNull();
  });
  it("header says how many of the due drills are in the session", () => {
    expect(dueHeaderText(126, null)).toBe("126 due today");
    expect(dueHeaderText(122, { left: 7 })).toBe("7 left in this session · 122 due today");
    expect(dueHeaderText(122, { left: 0 })).toBe("Session drills done · 122 due today");
  });
  it("maps steps to sub-tabs and shows the reminder only before the summary", () => {
    expect(stepTab({ kind: "drills", id: "drills" })).toBe("drills");
    expect(stepTab({ kind: "repertoire", id: "repertoire" })).toBe("repertoire");
    expect(stepTab({ kind: "summary", id: "summary" })).toBeNull();
    const s = buildSession({ now: Date.now(), dueIds: ["a"], tasks: [] });
    expect(reminderVisible(s)).toBe(true);
    expect(reminderVisible(endSession(s))).toBe(false);
    expect(reminderVisible(null)).toBe(false);
  });
});

describe("summary task count uses the plan's effective done (R15-6)", () => {
  const empty = buildSession({ now: 0, dueIds: [], tasks: [{ id: "a", title: "A", kind: "play", done: true }, { id: "b", title: "B", kind: "drills" }] });
  it("session tasks exclude done and drill tasks, so the session alone would say 0 of 0", () => {
    expect(summarize(empty, { streakDays: 0, tomorrowDue: 0 })).toMatchObject({ tasksCompleted: 0, tasksTotal: 0 });
  });
  it("planTaskCounts counts auto-ticked tasks", () => {
    expect(planTaskCounts([{ id: "a" }, { id: "b" }], { a: true, b: true })).toEqual({ done: 2, total: 2 });
    expect(planTaskCounts([{ id: "a" }, { id: "b" }], { a: true })).toEqual({ done: 1, total: 2 });
  });
  it("summarize prefers the plan counts and the line reads naturally", () => {
    const sum = summarize(empty, { streakDays: 0, tomorrowDue: 0, plan: { done: 2, total: 2 } });
    expect(tasksLine(sum)).toBe("Tasks: 2 of 2 done");
    expect(tasksLine(summarize(empty, { streakDays: 0, tomorrowDue: 0, plan: { done: 0, total: 0 } }))).toBe("No plan tasks today");
  });
});
