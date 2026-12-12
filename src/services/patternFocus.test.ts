import { describe, expect, it } from "vitest";
import { PATTERN_FOCUS_ENABLED, buildWeeklyPlan, drillsFor, patternFocusAreas, rankFocusAreas, refreshEvidence, type FocusArea, type WeeklyPlan } from "./coachPlan";
import { nearestStaticFocus, staticFocusOf } from "./patternFocus";
import { resourcesFor } from "../data/resources";
import type { Pattern } from "./patterns";
import type { Insights, MistakeExample } from "./insights";

const pat = (id: string, o: Partial<Pattern> = {}): Pattern => ({
  id, title: `T ${id}`, explanation: `E ${id}`, dimensions: { piece: "R", phase: "endgame" }, mistakes: 12, opportunities: 80, rate: 0.15, baselineRate: 0.05, lift: 3,
  costPct: 200, games: 8, share: 0.2, reliability: "high", drillIds: ["g#1", "g#3"], trend: { status: "steady", changePp: 0 }, score: 100, ...o,
});
const ins = (): Insights => ({
  windowGames: 30, mistakes: [{ id: "g#1", gameId: "g", ply: 1, type: "positional", timeTrouble: false, winDrop: 0.2 }, { id: "g#2", gameId: "g", ply: 2, type: "positional", timeTrouble: false, winDrop: 0.2 }, { id: "g#3", gameId: "g", ply: 3, type: "positional", timeTrouble: false, winDrop: 0.2 }],
  mistakeCounts: { hung_material: 0, missed_tactic: 0, missed_mate: 0, allowed_mate: 0, opening: 0, endgame: 0, positional: 0 },
  openings: [], phase: { opening: { moves: 0, errorsPer100: null }, middlegame: { moves: 0, errorsPer100: null }, endgame: { moves: 0, errorsPer100: null } },
  totalMistakes: 0, timeTroubleMistakes: 0, conversion: { windowGames: 30, winningGames: 0, converted: 0, thrown: [] },
} as unknown as Insights);

describe("pattern focus areas", () => {
  it("is enabled and adds at most 2 eligible patterns", () => {
    expect(PATTERN_FOCUS_ENABLED).toBe(true);
    const ps = [pat("a"), pat("b", { reliability: "low" }), pat("c", { trend: { status: "improving", changePp: -9 } }), pat("d", { reliability: "medium" }), pat("e")];
    const areas = patternFocusAreas(ps, 30);
    expect(areas.map((a) => a.pattern!.patternId)).toEqual(["a", "d"]);
    expect(areas[0].id).toBe("pattern:endgame:a");
    expect(areas[0].severity).toBeGreaterThan(areas[1].severity);
  });

  it("ranks with the rule-based areas and the plan keeps 3 total", () => {
    const i = ins();
    const ranked = rankFocusAreas(i, [pat("a"), pat("d")]);
    expect(ranked.filter((a) => a.pattern).length).toBe(2);
    const plan = buildWeeklyPlan(i, null, [pat("a"), pat("d")]);
    expect(plan.focus.length).toBeLessThanOrEqual(3);
    const f = plan.focus.find((x) => x.pattern)!;
    expect(drillsFor(f, i.mistakes).map((m) => m.id)).toEqual(["g#1", "g#3"]);
    expect(plan.tasks.some((t) => t.focusId === f.id && t.kind === "drills")).toBe(true);
  });

  it("existing saved plans without pattern fields still work", () => {
    const old: FocusArea = { id: "positional", title: "x", evidence: "old text", severity: 1, lessonId: "positional", drillTypes: ["positional"] };
    const plan = { weekKey: "2026-01-05", generatedAt: 1, focus: [old], tasks: [], done: {} } as WeeklyPlan;
    const i = ins();
    expect(drillsFor(old, i.mistakes as MistakeExample[]).length).toBe(3);
    expect(() => refreshEvidence(plan, i)).not.toThrow();
    expect(refreshEvidence(plan, i, [pat("a")]).focus[0].pattern).toBeUndefined();
  });

  it("refreshes a saved pattern focus from live patterns", () => {
    const a = patternFocusAreas([pat("a")], 30)[0];
    const plan = { weekKey: "k", generatedAt: 1, focus: [a], tasks: [], done: {} } as WeeklyPlan;
    const out = refreshEvidence(plan, ins(), [pat("a", { explanation: "NEW", drillIds: ["g#2"] })]);
    expect(out.focus[0].evidence).toBe("NEW");
    expect(out.focus[0].drillIds).toEqual(["g#2"]);
  });

  it("maps pattern dimensions to a static focus for resources", () => {
    expect(nearestStaticFocus({ time: "low" })).toBe("time_trouble");
    expect(nearestStaticFocus({ state: "ahead", phase: "endgame" })).toBe("conversion");
    expect(nearestStaticFocus({ phase: "opening" })).toBe("opening");
    expect(nearestStaticFocus({ phase: "endgame" })).toBe("endgame");
    expect(nearestStaticFocus({})).toBe("positional");
    expect(staticFocusOf("pattern:endgame:piece=R&phase=endgame")).toBe("endgame");
    expect(staticFocusOf("mates")).toBe("mates");
    expect(resourcesFor("pattern:endgame:x").length).toBe(resourcesFor("endgame").length);
    expect(resourcesFor("pattern:endgame:x").length).toBeGreaterThan(0);
  });
});
