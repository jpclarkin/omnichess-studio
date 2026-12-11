import { describe, expect, it } from "vitest";
import { filterDrills, gradeCounts } from "../services/drillFilter";
import type { FocusArea } from "../services/coachPlan";
import type { MistakeExample } from "../services/insights";

const d = (id: string, grade: MistakeExample["grade"], type: MistakeExample["type"] = "positional") =>
  ({ id, grade, type, timeTrouble: false }) as MistakeExample;

const ins = {
  mistakes: [d("a", "blunder", "hung_material"), d("b", "mistake"), d("c", "missed_win", "missed_tactic"), d("e", "blunder")],
  inaccuracies: [d("i1", "inaccuracy"), d("i2", "inaccuracy", "hung_material")],
};

describe("drill grade filter", () => {
  it("counts per grade; all excludes inaccuracies", () => {
    expect(gradeCounts(ins)).toEqual({ all: 4, inaccuracy: 2, mistake: 1, blunder: 2, missed_win: 1 });
  });

  it("default (all) is exactly the mistakes list", () => {
    expect(filterDrills(ins, { grade: "all" })).toBe(ins.mistakes);
    expect(filterDrills(ins, { grade: "all" }).some((m) => m.grade === "inaccuracy")).toBe(false);
  });

  it("isolates each grade", () => {
    expect(filterDrills(ins, { grade: "blunder" }).map((m) => m.id)).toEqual(["a", "e"]);
    expect(filterDrills(ins, { grade: "mistake" }).map((m) => m.id)).toEqual(["b"]);
    expect(filterDrills(ins, { grade: "missed_win" }).map((m) => m.id)).toEqual(["c"]);
    expect(filterDrills(ins, { grade: "inaccuracy" }).map((m) => m.id)).toEqual(["i1", "i2"]);
  });

  it("combines with the type filter", () => {
    expect(filterDrills(ins, { grade: "blunder", type: "hung_material" }).map((m) => m.id)).toEqual(["a"]);
    expect(filterDrills(ins, { grade: "inaccuracy", type: "hung_material" }).map((m) => m.id)).toEqual(["i2"]);
    expect(filterDrills(ins, { grade: "mistake", type: "hung_material" })).toEqual([]);
  });

  it("combines with a focus area", () => {
    const area = { drillTypes: ["hung_material", "missed_tactic"] } as FocusArea;
    expect(filterDrills(ins, { grade: "all", area }).map((m) => m.id)).toEqual(["a", "c"]);
    expect(filterDrills(ins, { grade: "inaccuracy", area }).map((m) => m.id)).toEqual(["i2"]);
  });
});
