import { describe, it, expect } from "vitest";
import { drillsFor, wasAhead, type FocusArea } from "./coachPlan";
import { filterDrills, focusCount } from "./drillFilter";
import type { MistakeExample, MistakeType } from "./insights";

const mk = (id: string, color: "w" | "b", cp: number | null, grade = "blunder", type = "hung_material"): MistakeExample =>
  ({ id, color, grade, type: type as MistakeType, scoreBefore: cp === null ? null : { cp, mate: null } } as unknown as MistakeExample);

const conversion = { id: "conversion", drillTypes: [] } as unknown as FocusArea;
const mistakes = [
  mk("a", "w", 450), // white clearly ahead
  mk("b", "b", -520, "missed_win"), // black clearly ahead (White POV negative)
  mk("c", "w", 120), // ordinary
  mk("d", "b", 450), // black clearly behind
  mk("e", "w", null), // no engine score
];

describe("conversion focus drills", () => {
  it("selects only mistakes made while clearly ahead, from the mover's side", () => {
    expect(drillsFor(conversion, mistakes).map((m) => m.id)).toEqual(["a", "b"]);
    expect(wasAhead(mk("x", "w", 300))).toBe(true);
    expect(wasAhead(mk("y", "w", 299))).toBe(false);
  });
  it("counts a forced mate for the mover as ahead", () => {
    const m = { color: "b", scoreBefore: { cp: 0, mate: -3 } } as unknown as MistakeExample;
    expect(wasAhead(m)).toBe(true);
  });
  it("drillsFor, focusCount and filterDrills agree", () => {
    const ins = { mistakes, inaccuracies: [] };
    expect(focusCount(ins, "all", conversion)).toBe(2);
    expect(filterDrills(ins, { grade: "all", area: conversion }).map((m) => m.id)).toEqual(["a", "b"]);
    expect(focusCount(ins, "missed_win", conversion)).toBe(1);
  });
});
