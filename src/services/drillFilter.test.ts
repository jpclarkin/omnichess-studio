import { describe, it, expect } from "vitest";
import { filterDrills, gradeCounts, typeCounts, focusCount } from "./drillFilter";
import { parseImproveState, resolveShowFilter } from "./improveState";
import type { MistakeExample, MistakeType } from "./insights";
import type { FocusArea } from "./coachPlan";

const mk = (id: string, grade: string, type: MistakeType): MistakeExample => ({ id, grade, type } as unknown as MistakeExample);
const ins = {
  mistakes: [
    mk("1", "blunder", "allowed_mate" as MistakeType),
    mk("2", "mistake", "hung_material" as MistakeType),
    mk("3", "blunder", "hung_material" as MistakeType),
    mk("4", "missed_win", "missed_tactic" as MistakeType),
  ],
  inaccuracies: [mk("5", "inaccuracy", "hung_material" as MistakeType), mk("6", "inaccuracy", "allowed_mate" as MistakeType)],
};

describe("gradeCounts", () => {
  it("unscoped equals the unfiltered totals", () => {
    expect(gradeCounts(ins)).toEqual({ all: 4, inaccuracy: 2, mistake: 1, blunder: 2, missed_win: 1 });
  });
  it("narrows by type", () => {
    expect(gradeCounts(ins, { type: "allowed_mate" as MistakeType })).toEqual({ all: 1, inaccuracy: 1, mistake: 0, blunder: 1, missed_win: 0 });
  });
});

describe("typeCounts / focusCount", () => {
  it("default grade matches mistake list by type", () => {
    expect(typeCounts(ins, "all")).toEqual({ allowed_mate: 1, hung_material: 2, missed_tactic: 1 });
  });
  it("follows the grade", () => {
    expect(typeCounts(ins, "blunder")).toEqual({ allowed_mate: 1, hung_material: 1 });
    expect(typeCounts(ins, "inaccuracy")).toEqual({ hung_material: 1, allowed_mate: 1 });
  });
  it("focus count follows the grade", () => {
    const area = { drillTypes: ["hung_material"] } as unknown as FocusArea;
    expect(focusCount(ins, "all", area)).toBe(2);
    expect(focusCount(ins, "blunder", area)).toBe(1);
    expect(filterDrills(ins, { grade: "blunder", area })).toHaveLength(1);
  });
});

describe("parseImproveState", () => {
  it("defaults on junk", () => {
    expect(parseImproveState("nope")).toEqual({ tab: "plan", filter: { kind: "all" }, grade: "all", timeControl: "all", showAll: false, inaccuracies: false, filtersOpen: false });
    expect(parseImproveState(null).tab).toBe("plan");
  });
  it("round-trips valid state and rejects bad fields", () => {
    const s = parseImproveState(JSON.stringify({ tab: "drills", grade: "blunder", filter: { kind: "type", id: "hung_material" } }));
    expect(s).toEqual({ tab: "drills", grade: "blunder", filter: { kind: "type", id: "hung_material" }, timeControl: "all", showAll: false, inaccuracies: false, filtersOpen: false });
    expect(parseImproveState(JSON.stringify({ timeControl: "blitz" })).timeControl).toBe("blitz");
    expect(parseImproveState(JSON.stringify({ timeControl: "hyperbullet" })).timeControl).toBe("all");
    expect(parseImproveState(JSON.stringify({ tab: "x", grade: "y", filter: { kind: "z", id: 1 } }))).toEqual({ tab: "plan", filter: { kind: "all" }, grade: "all", timeControl: "all", showAll: false, inaccuracies: false, filtersOpen: false });
  });
});

describe("resolveShowFilter", () => {
  it("falls back to all for stale ids", () => {
    expect(resolveShowFilter({ kind: "focus", id: "endgame" }, ["opening"], {})).toEqual({ kind: "all" });
    expect(resolveShowFilter({ kind: "focus", id: "opening" }, ["opening"], {})).toEqual({ kind: "focus", id: "opening" });
    expect(resolveShowFilter({ kind: "type", id: "bogus" as MistakeType }, [], { hung_material: 2 })).toEqual({ kind: "all" });
    expect(resolveShowFilter({ kind: "type", id: "hung_material" as MistakeType }, [], { hung_material: 0 })).toEqual({ kind: "all" });
    expect(resolveShowFilter({ kind: "type", id: "hung_material" as MistakeType }, [], { hung_material: 2 })).toEqual({ kind: "type", id: "hung_material" });
  });
});

import { isDue, visibleDrills, nextVisibleDrillId, nextReviewAt, formatNextReview, captionCount } from "./drillFilter";
import type { DrillProgress } from "./coachPlan";

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const pr = (dueAt: number): DrillProgress => ({ attempts: 1, solved: 1, lastAt: NOW, lastCorrect: true, box: 1, dueAt });

describe("due drills", () => {
  const progress = { "2": pr(NOW + DAY), "3": pr(NOW - 1), "4": pr(NOW) };
  it("isDue: no record, future, past, exactly now", () => {
    expect(isDue("1", progress, NOW)).toBe(true);
    expect(isDue("2", progress, NOW)).toBe(false);
    expect(isDue("3", progress, NOW)).toBe(true);
    expect(isDue("4", progress, NOW)).toBe(true);
  });
  it("counts follow the due filter; unscoped due equals none solved", () => {
    const due = { progress, now: NOW };
    expect(gradeCounts(ins, { due })).toEqual({ all: 3, inaccuracy: 2, mistake: 0, blunder: 2, missed_win: 1 });
    expect(typeCounts(ins, "all", due)).toEqual({ allowed_mate: 1, hung_material: 1, missed_tactic: 1 });
    const area = { drillTypes: ["hung_material"] } as unknown as FocusArea;
    expect(focusCount(ins, "all", area, due)).toBe(1);
    expect(filterDrills(ins, { grade: "all", due })).toHaveLength(3);
  });
  it("without a due spec the numbers are today's", () => {
    expect(gradeCounts(ins)).toEqual({ all: 4, inaccuracy: 2, mistake: 1, blunder: 2, missed_win: 1 });
  });
  const list = ins.mistakes;
  it("all view shows every drill", () => {
    expect(visibleDrills(list, progress, true, null, NOW)).toHaveLength(4);
  });
  it("pinned drill stays visible when not due; gone once unpinned", () => {
    expect(visibleDrills(list, progress, false, null, NOW).map((d) => d.id)).toEqual(["1", "3", "4"]);
    expect(visibleDrills(list, progress, false, "2", NOW).map((d) => d.id)).toEqual(["1", "2", "3", "4"]);
  });
  it("advances to the next due drill, skipping solved ones, wrapping", () => {
    expect(nextVisibleDrillId(list, progress, false, "1", NOW)).toBe("3");
    expect(nextVisibleDrillId(list, progress, false, "4", NOW)).toBe("1");
    expect(nextVisibleDrillId(list, progress, false, "2", NOW)).toBe("3");
  });
  it("advance: only due drill left is the current one, or none due", () => {
    const p = { "2": pr(NOW + DAY), "3": pr(NOW + DAY), "4": pr(NOW + DAY) };
    expect(nextVisibleDrillId(list, p, false, "1", NOW)).toBe("1");
    expect(nextVisibleDrillId(list, { ...p, "1": pr(NOW + DAY) }, false, "1", NOW)).toBeNull();
    expect(nextVisibleDrillId(list, p, true, "4", NOW)).toBe("1");
    expect(nextVisibleDrillId([], p, false, null, NOW)).toBeNull();
  });
  it("next review is the earliest future dueAt", () => {
    const p = { "1": pr(NOW + 3 * DAY), "2": pr(NOW + DAY), "3": pr(NOW - DAY) };
    expect(nextReviewAt(list, p, NOW)).toBe(NOW + DAY);
    expect(nextReviewAt(list, {}, NOW)).toBeNull();
  });

  it("formatNextReview uses calendar days and one format", () => {
    const morning = new Date(2026, 11, 11, 9, 0).getTime();
    expect(formatNextReview(new Date(2026, 11, 11, 17, 0).getTime(), morning)).toBe("today at 5 PM");
    expect(formatNextReview(morning + 20 * 60_000, morning)).toBe("within the hour");
    expect(formatNextReview(new Date(2026, 11, 12, 9, 0).getTime(), morning)).toBe("tomorrow (Dec 12)");
    expect(formatNextReview(new Date(2026, 11, 12, 0, 5).getTime(), new Date(2026, 11, 11, 23, 0).getTime())).toBe("tomorrow (Dec 12)");
    expect(formatNextReview(new Date(2026, 11, 14, 9, 0).getTime(), morning)).toBe("in 3 days (Dec 14)");
  });
});

describe("improve state showAll", () => {
  it("defaults to due and parses defensively", () => {
    expect(parseImproveState(null).showAll).toBe(false);
    expect(parseImproveState(JSON.stringify({ showAll: true })).showAll).toBe(true);
    expect(parseImproveState(JSON.stringify({ showAll: "yes" })).showAll).toBe(false);
    expect(parseImproveState("{bad").showAll).toBe(false);
  });
});

describe("captionCount and scoped grade counts", () => {
  const mk = (id: string, grade: string, type: string) => ({ id, grade, type, timeTrouble: false }) as unknown as MistakeExample;
  const ins = {
    mistakes: [mk("1", "blunder", "missed_mate"), mk("2", "mistake", "hung_material")],
    inaccuracies: [mk("3", "inaccuracy", "missed_mate"), mk("4", "inaccuracy", "hung_material")],
  };
  it("caption counts due drills only, ignoring the pinned attempted one", () => {
    const progress = { "1": pr(NOW + DAY) }; // just attempted, no longer due
    const drills = ins.mistakes;
    expect(visibleDrills(drills, progress, false, "1", NOW)).toHaveLength(2); // still on screen
    expect(captionCount(drills, progress, false, NOW)).toBe(1);
    expect(captionCount(drills, progress, true, NOW)).toBe(2);
    expect(captionCount(drills, { "1": pr(NOW - 1) }, false, NOW)).toBe(2); // pinned but still due
  });
  it("every grade count follows the Show filter and the due toggle", () => {
    expect(gradeCounts(ins, { type: "missed_mate" })).toMatchObject({ all: 1, inaccuracy: 1, blunder: 1, mistake: 0 });
    const due = { progress: { "1": pr(NOW + DAY), "3": pr(NOW + DAY) }, now: NOW };
    expect(gradeCounts(ins, { type: "missed_mate", due })).toMatchObject({ all: 0, inaccuracy: 0 });
    expect(filterDrills(ins, { grade: "inaccuracy", due })).toHaveLength(1);
  });
});

describe("Include inaccuracies reconciles in every combination", () => {
  const NOW = 1_000_000;
  const progress = { "2": { dueAt: NOW + 86_400_000 }, "5": { dueAt: NOW + 86_400_000 } } as never;
  const area = { drillTypes: ["hung_material"] } as unknown as FocusArea;
  const shows = [{}, { type: "hung_material" as MistakeType }, { area }];
  const dues = [undefined, { progress, now: NOW }];
  for (const [si, show] of shows.entries()) {
    for (const [di, due] of dues.entries()) {
      for (const inc of [false, true]) {
        it(`show ${si} due ${di} box ${inc}`, () => {
          const scope = { ...show, due, inaccuracies: inc };
          const c = gradeCounts(ins, scope);
          expect(c.mistake + c.blunder + c.missed_win + (inc ? c.inaccuracy : 0)).toBe(c.all);
          expect(filterDrills(ins, { ...scope, grade: "all" })).toHaveLength(c.all);
          expect(Object.values(typeCounts(ins, "all", due, inc)).reduce((a, b) => a + b, 0)).toBe(
            filterDrills(ins, { ...scope, grade: "all", type: undefined, area: undefined }).length,
          );
          if (show.area) expect(focusCount(ins, "all", area, due, inc)).toBe(c.all);
          expect(filterDrills(ins, { ...scope, grade: "inaccuracy" })).toHaveLength(c.inaccuracy);
        });
      }
    }
  }
  it("1 mistake + 2 inaccuracies case", () => {
    const one = { mistakes: [mk("m", "mistake", "missed_tactic" as MistakeType)], inaccuracies: [mk("i1", "inaccuracy", "missed_tactic" as MistakeType), mk("i2", "inaccuracy", "missed_tactic" as MistakeType)] };
    expect(gradeCounts(one, { type: "missed_tactic" as MistakeType, inaccuracies: true })).toMatchObject({ all: 3, inaccuracy: 2, mistake: 1 });
    expect(typeCounts(one, "all", undefined, true)).toEqual({ missed_tactic: 3 });
    expect(typeCounts(one, "all")).toEqual({ missed_tactic: 1 });
  });
  it("inaccuracies flag parses defensively", () => {
    expect(parseImproveState('{"inaccuracies":true}').inaccuracies).toBe(true);
    expect(parseImproveState('{"inaccuracies":"yes"}').inaccuracies).toBe(false);
    expect(parseImproveState("junk").inaccuracies).toBe(false);
  });
});
