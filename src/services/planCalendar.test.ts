import { describe, expect, it } from "vitest";
import type { PlanTask } from "./coachPlan";
import {
  chipModels, isOverdue, liveDetail, nextChipIndex, openTasksForDay, priorityColor, priorityIndexFor, priorityShortName,
  isWeeklyGoalTask, taskTag, WEEKLY_GOAL_TAG,
  resolveSelectedDay, resolveTaskGameId, todaySummary, weekDays, weekRangeLabel,
} from "./planCalendar";
import { parsePlanViewState } from "./planViewState";

const task = (id: string, day: number): PlanTask => ({ id, day, kind: "lesson", focusId: "mates", title: id, detail: "" });

describe("weekDays", () => {
  it("returns Mon-Sun with date labels and marks today", () => {
    const d = weekDays("2026-12-07", new Date(2026, 11, 9, 15, 0));
    expect(d.map((x) => x.weekday)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(d[0].dateLabel).toBe("Dec 7");
    expect(d[6].dateLabel).toBe("Dec 13");
    expect(d.findIndex((x) => x.isToday)).toBe(2);
    expect(d.map((x) => x.isPast)).toEqual([true, true, false, false, false, false, false]);
    expect(weekRangeLabel(d)).toBe("Dec 7 - Dec 13");
  });
  it("crosses month and year boundaries", () => {
    const d = weekDays("2026-12-28", new Date(2026, 11, 28));
    expect(d.map((x) => x.dateLabel)).toEqual(["Dec 28", "Dec 29", "Dec 30", "Dec 31", "Jan 1", "Jan 2", "Jan 3"]);
    expect(d[0].isToday).toBe(true);
  });
  it("is DST-safe (US spring forward and fall back)", () => {
    const spring = weekDays("2026-03-02", new Date(2026, 2, 8, 12));
    expect(spring.map((x) => x.dateLabel)).toEqual(["Mar 2", "Mar 3", "Mar 4", "Mar 5", "Mar 6", "Mar 7", "Mar 8"]);
    expect(spring[6].isToday).toBe(true);
    const fall = weekDays("2026-10-26", new Date(2026, 10, 1, 0, 30));
    expect(fall.map((x) => x.dateLabel)).toEqual(["Oct 26", "Oct 27", "Oct 28", "Oct 29", "Oct 30", "Oct 31", "Nov 1"]);
    expect(fall[6].isToday).toBe(true);
  });
  it("has no today for a previous or future week", () => {
    const past = weekDays("2026-11-30", new Date(2026, 11, 9));
    expect(past.some((x) => x.isToday)).toBe(false);
    expect(past.every((x) => x.isPast)).toBe(true);
    const future = weekDays("2026-12-14", new Date(2026, 11, 9));
    expect(future.some((x) => x.isToday || x.isPast)).toBe(false);
  });
  it("returns nothing for a malformed key", () => {
    expect(weekDays("nope")).toEqual([]);
    expect(weekDays("2026-02-31")).toEqual([]);
  });
});

describe("summary and overdue", () => {
  const days = weekDays("2026-12-07", new Date(2026, 11, 9));
  const tasks = [task("a", 0), task("b", 2), task("c", 2), task("d", 4)];
  it("counts today's open tasks", () => {
    expect(todaySummary(days, tasks, {})).toBe("Today: 2 tasks to do");
    expect(todaySummary(days, tasks, { b: true })).toBe("Today: 1 task to do");
    expect(todaySummary(days, tasks, { b: true, c: true })).toBe("Today: all done");
  });
  it("handles no tasks today or no today", () => {
    expect(todaySummary(days, [task("a", 0)], {})).toBe("Nothing scheduled today");
    expect(todaySummary(weekDays("2026-11-30", new Date(2026, 11, 9)), tasks, {})).toBe("Nothing scheduled today");
  });
  it("flags past days with unfinished tasks as overdue", () => {
    expect(isOverdue(days[0], tasks, {})).toBe(true);
    expect(isOverdue(days[0], tasks, { a: true })).toBe(false);
    expect(isOverdue(days[2], tasks, {})).toBe(false);
    expect(openTasksForDay(tasks, { b: true }, 2).map((t) => t.id)).toEqual(["c"]);
  });
});

describe("parsePlanViewState", () => {
  const dflt = { calendarOpen: true, selectedDay: null, openLesson: null };
  it("defaults on missing or bad input", () => {
    for (const raw of [null, undefined, "", "{", "null", "5"]) expect(parsePlanViewState(raw)).toEqual(dflt);
  });
  it("keeps valid values and drops junk", () => {
    expect(parsePlanViewState(JSON.stringify({ calendarOpen: false, selectedDay: 3, openLesson: "mates" }))).toEqual({ calendarOpen: false, selectedDay: 3, openLesson: "mates" });
    expect(parsePlanViewState(JSON.stringify({ calendarOpen: "yes", selectedDay: 9, openLesson: 4 }))).toEqual(dflt);
    expect(parsePlanViewState(JSON.stringify({ selectedDay: 1.5, openLesson: "" }))).toEqual(dflt);
  });
});

describe("chip model", () => {
  const focus = [{ id: "mates" }, { id: "opening" }, { id: "endgame" }];
  const mk = (id: string, day: number, focusId: PlanTask["focusId"]): PlanTask => ({ id, day, kind: "lesson", focusId, title: id, detail: "" });
  const tasks = [mk("a", 4, "mates"), mk("b", 4, "endgame"), mk("c", 1, "opening")];
  const days = weekDays("2026-12-07", new Date(2026, 11, 11));
  const chips = chipModels(days, tasks, { b: true }, focus);
  it("builds status, label and dots for today", () => {
    const fri = chips[4];
    expect(fri.status).toBe("Today · 1/2");
    expect(fri.label).toBe("Friday, Dec 11, today, 1 of 2 done");
    expect(fri.dateNum).toBe(11);
    expect(fri.dots).toEqual([{ priority: 0, done: false }, { priority: 2, done: true }]);
  });
  it("marks overdue, plain and rest days", () => {
    expect(chips[1].status).toBe("Overdue · 0/1");
    expect(chips[1].label).toBe("Tuesday, Dec 8, overdue, 0 of 1 done");
    expect(chips[5].status).toBe("Rest");
    expect(chips[5].dots).toEqual([]);
    expect(chips[5].label).toBe("Saturday, Dec 12, rest day");
    expect(chipModels(days, [mk("a", 5, "mates")], {}, focus)[5].status).toBe("0/1");
  });
  it("maps priority by rank, not wording", () => {
    expect(priorityIndexFor(focus, "opening")).toBe(1);
    expect(priorityIndexFor(focus, "nope")).toBe(-1);
    expect(priorityColor(-1).color).toBe("#38bdf8");
    expect(priorityColor(2).color).toBe("#c4b5fd");
    expect(priorityShortName("Opening: Englund (Black)")).toBe("Opening");
  });
  it("tags play (weekly goal) tasks neutrally, with no P-number, and greys their dot", () => {
    const play = { ...mk("p", 4, "mates"), kind: "play" } as PlanTask;
    expect(isWeeklyGoalTask(play)).toBe(true);
    expect(taskTag([{ id: "mates", title: "Mates" }], play)).toEqual({ kind: "goal", label: WEEKLY_GOAL_TAG });
    expect(taskTag([{ id: "mates", title: "Mates" }], mk("a", 4, "mates"))).toEqual({ kind: "priority", rank: 0, title: "Mates" });
    expect(taskTag([], mk("a", 4, "mates"))).toBeNull();
    const dots = chipModels(days, [play, mk("a", 4, "mates")], {}, focus)[4].dots;
    expect(dots.map((d) => !!d.neutral)).toEqual([true, false]);
  });
  it("selects the remembered day, else today", () => {
    expect(resolveSelectedDay(null, days)).toBe(4);
    expect(resolveSelectedDay(2, days)).toBe(2);
    expect(resolveSelectedDay(9, days)).toBe(4);
    expect(resolveSelectedDay(null, weekDays("2026-11-02", new Date(2026, 11, 11)))).toBe(0);
  });
});

describe("nextChipIndex", () => {
  it("moves and clamps", () => {
    expect(nextChipIndex(3, "ArrowRight", 7)).toBe(4);
    expect(nextChipIndex(6, "ArrowRight", 7)).toBe(6);
    expect(nextChipIndex(0, "ArrowLeft", 7)).toBe(0);
    expect(nextChipIndex(3, "Home", 7)).toBe(0);
    expect(nextChipIndex(3, "End", 7)).toBe(6);
    expect(nextChipIndex(3, "a", 7)).toBeNull();
  });
});

describe("liveDetail", () => {
  it("substitutes the live count, including legacy saved text", () => {
    expect(liveDetail("Find the move (153 available).", 60)).toBe("Find the move (60 available).");
    expect(liveDetail("Themed puzzles.", 60)).toBe("Themed puzzles.");
  });
});

describe("resolveTaskGameId", () => {
  const have = new Set(["g1", "g2"]);
  it("prefers the task's game, falls back to live candidates, else null", () => {
    expect(resolveTaskGameId("g2", ["g1"], have)).toBe("g2");
    expect(resolveTaskGameId("gone", [undefined, "x", "g1"], have)).toBe("g1");
    expect(resolveTaskGameId(undefined, [], have)).toBeNull();
  });
});
