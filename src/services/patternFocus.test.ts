import { describe, expect, it } from "vitest";
import { PATTERN_FOCUS_ENABLED, buildWeeklyPlan, drillsFor, patternFocusAreas, rankFocusAreas, refreshEvidence, reserveRuleSlot, type FocusArea, type WeeklyPlan } from "./coachPlan";
import { isSpecificPattern, nearestStaticFocus, staticFocusOf } from "./patternFocus";
import { resourcesFor } from "../data/resources";
import { patternTitle, type Pattern } from "./patterns";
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

describe("only specific patterns become Plan priorities", () => {
  it("isSpecificPattern by dimensions", () => {
    expect(isSpecificPattern({ piece: "N" })).toBe(true);
    expect(isSpecificPattern({ opening: "b|Sicilian" })).toBe(true);
    expect(isSpecificPattern({ state: "ahead" })).toBe(true);
    expect(isSpecificPattern({ state: "behind" })).toBe(true);
    expect(isSpecificPattern({ time: "low" })).toBe(true);
    expect(isSpecificPattern({ capture: "capture" })).toBe(true);
    expect(isSpecificPattern({ check: "check" })).toBe(true);
    expect(isSpecificPattern({ opponent: "higher" })).toBe(true);
    expect(isSpecificPattern({})).toBe(false);
    // A moderate clock (or plenty of time) alone names nothing to fix; it only counts next to something else.
    expect(isSpecificPattern({ time: "medium" })).toBe(false);
    expect(isSpecificPattern({ time: "plenty" })).toBe(false);
    expect(isSpecificPattern({ time: "medium", piece: "R" })).toBe(true);
    expect(isSpecificPattern({ piece: "R", phase: "endgame" } as never)).toBe(true);
    expect(isSpecificPattern({ phase: "middlegame", moveNo: "10-15", color: "w", timeControl: "blitz" } as never)).toBe(false);
    expect(isSpecificPattern({ state: "balanced" })).toBe(false);
  });

  it("phase-only and move-number-only patterns are never promoted", () => {
    const ps = [pat("p1", { dimensions: { phase: "middlegame" } }), pat("p2", { dimensions: { moveNo: "10-15", color: "w" } }), pat("p3", { dimensions: { state: "ahead", color: "b" } })];
    expect(patternFocusAreas(ps, 30).map((a) => a.pattern!.patternId)).toEqual(["p3"]);
  });

  it("titles read well and never say 'Moves in the middlegame'", () => {
    expect(patternTitle({ state: "ahead", color: "b" })).toBe("Moves when you are clearly ahead as Black");
    for (const d of [{ piece: "N", phase: "middlegame" }, { state: "behind" }, { capture: "capture", phase: "middlegame" }]) {
      expect(patternTitle(d as never)).not.toBe("Moves in the middlegame");
    }
  });

  it("a phase-only pattern does not push 'hanging pieces' out of the plan", () => {
    const i = ins();
    i.mistakeCounts.hung_material = 20;
    const ps = [pat("generic", { dimensions: { phase: "middlegame" }, mistakes: 60 })];
    const ids = buildWeeklyPlan(i, null, ps).focus.map((f) => f.id);
    expect(ids).toContain("hung_material");
    expect(ids.some((x) => x.includes("generic"))).toBe(false);
  });

  it("keeps the top rule-based area in the top 3, and lets a 1.5x pattern displace it", () => {
    const mk = (id: string, severity: number, p = false) => ({ id, severity, ...(p ? { pattern: {} } : {}) }) as unknown as FocusArea;
    const sorted = [mk("pa", 9, true), mk("pb", 8, true), mk("r1", 7), mk("r2", 1)];
    expect(reserveRuleSlot(sorted, [sorted[0], sorted[1]]).map((a) => a.id)).toEqual(["pa", "pb", "r1", "r2"]);
    const bad = [mk("pa", 9, true), mk("pb", 8.5, true), mk("x", 8, true), mk("r1", 7)];
    expect(reserveRuleSlot(bad, [bad[0], bad[1], bad[2]]).map((a) => a.id)).toEqual(["pa", "pb", "r1", "x"]);
    const strong = [mk("pa", 9, true), mk("pb", 8, true), mk("x", 7, true), mk("r1", 5)];
    expect(reserveRuleSlot(strong, [strong[0], strong[1], strong[2]]).map((a) => a.id)).toEqual(["pa", "pb", "x", "r1"]);
  });

  it("saved plans are unaffected (refreshEvidence keeps their focus)", () => {
    const saved = { weekKey: "2026-01-05", generatedAt: 1, focus: [{ id: "pattern:positional:old", title: "Moves in the middlegame", evidence: "x", severity: 1, lessonId: "positional", drillTypes: [] }], tasks: [], done: {} } as unknown as WeeklyPlan;
    expect(refreshEvidence(saved, ins(), [pat("a")]).focus.map((f) => f.id)).toEqual(["pattern:positional:old"]);
  });
});
