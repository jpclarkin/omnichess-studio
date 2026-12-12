import { describe, it, expect } from "vitest";
import { badgeCounts, dueNowCount, filterDrills, gradeCounts, practiseLabel } from "./drillFilter";
import { activeFilterCount, parseImproveState, DEFAULT_IMPROVE_STATE } from "./improveState";
import type { MistakeExample } from "./insights";
import type { DrillProgress } from "./coachPlan";

const mk = (id: string) => ({ id, grade: "mistake", type: "hung_material" } as unknown as MistakeExample);
const mistakes = ["a", "b", "c", "d", "e"].map(mk);
const ins = { mistakes, inaccuracies: [] as MistakeExample[] };
const now = 1_000_000;
const progress: Record<string, DrillProgress> = { e: { attempts: 1, solved: 1, lastAt: 0, lastCorrect: true, box: 1, dueAt: now + 5000 } };

describe("badge and Due now agree (R12-11)", () => {
  it("badge equals the Due now count for the same scope, whatever the hidden set", () => {
    for (const hidden of [undefined, new Set<string>(), new Set(["a"]), new Set(["a", "b", "e"])]) {
      const badge = badgeCounts(mistakes, hidden, progress, now);
      expect(badge.due).toBe(dueNowCount(ins, { grade: "all", hidden }, progress, now));
    }
  });
  it("updates together when the hidden set changes after a re-check result", () => {
    const before = badgeCounts(mistakes, new Set(), progress, now);
    const after = badgeCounts(mistakes, new Set(["a"]), progress, now);
    expect(before).toEqual({ due: 4, total: 5 });
    expect(after).toEqual({ due: 3, total: 4 });
    expect(dueNowCount(ins, { grade: "all", hidden: new Set(["a"]) }, progress, now)).toBe(after.due);
  });
  it("Grade counts, the list and the toggle share the same hidden-aware list", () => {
    const hidden = new Set(["b", "c"]);
    const due = { progress, now };
    expect(gradeCounts(ins, { due, hidden }).all).toBe(dueNowCount(ins, { grade: "all", hidden }, progress, now));
    expect(filterDrills(ins, { grade: "all", due, hidden })).toHaveLength(2);
  });
});

describe("practiseLabel (R12-6)", () => {
  it("shows the due count, with the total when some are not due", () => {
    expect(practiseLabel(23, 25)).toBe("Practise these (23 due of 25)");
    expect(practiseLabel(25, 25)).toBe("Practise these (25 due)");
    expect(practiseLabel(0, 4)).toBe("Practise these (0 due of 4)");
  });
});

describe("filters disclosure state", () => {
  it("counts only filters that differ from the default", () => {
    expect(activeFilterCount(DEFAULT_IMPROVE_STATE)).toBe(0);
    expect(activeFilterCount({ filter: { kind: "pattern", id: "x" }, grade: "blunder", inaccuracies: false, showAll: false })).toBe(2);
    expect(activeFilterCount({ filter: { kind: "all" }, grade: "all", inaccuracies: true, showAll: true })).toBe(2);
  });
  it("parses filtersOpen defensively", () => {
    expect(parseImproveState(JSON.stringify({ filtersOpen: true })).filtersOpen).toBe(true);
    expect(parseImproveState(JSON.stringify({ filtersOpen: "yes" })).filtersOpen).toBe(false);
    expect(parseImproveState("{bad").filtersOpen).toBe(false);
    expect(parseImproveState(null).filtersOpen).toBe(false);
  });
});
