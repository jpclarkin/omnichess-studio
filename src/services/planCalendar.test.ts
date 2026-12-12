import { describe, expect, it } from "vitest";
import type { PlanTask } from "./coachPlan";
import { isOverdue, openTasksForDay, todaySummary, weekDays, weekRangeLabel } from "./planCalendar";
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
  it("defaults on missing or bad input", () => {
    for (const raw of [null, undefined, "", "{", "null", "5"]) expect(parsePlanViewState(raw)).toEqual({ calendarOpen: false, openFocus: [] });
  });
  it("keeps valid values and drops junk", () => {
    expect(parsePlanViewState(JSON.stringify({ calendarOpen: true, openFocus: ["mates", 3, "mates", null, "opening"] }))).toEqual({ calendarOpen: true, openFocus: ["mates", "opening"] });
    expect(parsePlanViewState(JSON.stringify({ calendarOpen: "yes", openFocus: "mates" }))).toEqual({ calendarOpen: false, openFocus: [] });
  });
});
