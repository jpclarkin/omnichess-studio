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
    expect(parseImproveState("nope")).toEqual({ tab: "plan", filter: { kind: "all" }, grade: "all", timeControl: "all" });
    expect(parseImproveState(null).tab).toBe("plan");
  });
  it("round-trips valid state and rejects bad fields", () => {
    const s = parseImproveState(JSON.stringify({ tab: "drills", grade: "blunder", filter: { kind: "type", id: "hung_material" } }));
    expect(s).toEqual({ tab: "drills", grade: "blunder", filter: { kind: "type", id: "hung_material" }, timeControl: "all" });
    expect(parseImproveState(JSON.stringify({ timeControl: "blitz" })).timeControl).toBe("blitz");
    expect(parseImproveState(JSON.stringify({ timeControl: "hyperbullet" })).timeControl).toBe("all");
    expect(parseImproveState(JSON.stringify({ tab: "x", grade: "y", filter: { kind: "z", id: 1 } }))).toEqual({ tab: "plan", filter: { kind: "all" }, grade: "all", timeControl: "all" });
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
