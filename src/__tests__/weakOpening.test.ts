import { describe, expect, it } from "vitest";
import { pickWeakOpening, rankFocusAreas } from "../services/coachPlan";
import type { Insights, OpeningStat } from "../services/insights";

function op(p: Partial<OpeningStat> & { name: string }): OpeningStat {
  return {
    key: `w|${p.name}`, color: "w", eco: null, games: 6, score: 0.5, avgEvalAt12: 0, expectedScore: 0.5, expectedGames: 6,
    openingAccuracy: null, sampleGameIds: ["g1"], latestGameId: "g1", latestEndTime: 1, ...p,
  };
}

describe("pickWeakOpening", () => {
  it("converting case: fine positions, poor score", () => {
    const w = pickWeakOpening([op({ name: "Italian", score: 0.4, expectedScore: 0.58, avgEvalAt12: 20 })], 20)!;
    expect(w.kind).toBe("convert");
    expect(w.opening.name).toBe("Italian");
  });

  it("bad-position case: worse after move 12", () => {
    const w = pickWeakOpening([op({ name: "Sicilian", color: "b", score: 0.4, expectedScore: 0.4, avgEvalAt12: -90 })], 20)!;
    expect(w.kind).toBe("bad_position");
  });

  it("regression: a good gap (outperforming) is not chosen, nor a small shortfall", () => {
    expect(pickWeakOpening([op({ name: "A", score: 0.7, expectedScore: 0.5 })], 20)).toBeNull();
    expect(pickWeakOpening([op({ name: "B", score: 0.5, expectedScore: 0.6 })], 20)).toBeNull(); // 10 points < 12
    // old rule would have picked a 35% score opening; with expected 35% and a level eval it is just a weak-but-fair opening
    expect(pickWeakOpening([op({ name: "C", score: 0.35, expectedScore: 0.37, avgEvalAt12: -20 })], 20)).toBeNull();
  });

  it("needs at least 3 games with an expected figure", () => {
    expect(pickWeakOpening([op({ name: "D", games: 4, expectedGames: 2, score: 0.2, expectedScore: 0.7, avgEvalAt12: -100 })], 20)).toBeNull();
    // the same opening qualifies once 3 expected games exist
    expect(pickWeakOpening([op({ name: "D", games: 4, expectedGames: 3, score: 0.2, expectedScore: 0.7 })], 20)).not.toBeNull();
  });

  it("falls back to the old rule only with 5+ games when there is no expected data", () => {
    const base = { expectedScore: null, expectedGames: 0, avgEvalAt12: -80, score: 0.3 };
    expect(pickWeakOpening([op({ name: "E", games: 4, ...base })], 20)).toBeNull();
    const w = pickWeakOpening([op({ name: "E", games: 5, ...base })], 20)!;
    expect(w.kind).toBe("fallback");
  });

  it("ranks by shortfall plus deficit, weighted by games", () => {
    const small = op({ name: "Small", games: 3, score: 0.2, expectedScore: 0.7 });
    const big = op({ name: "Big", games: 12, score: 0.4, expectedScore: 0.65 });
    expect(pickWeakOpening([small, big], 40)!.opening.name).toBe("Big");
    const deep = op({ name: "Deep", games: 8, score: 0.3, expectedScore: 0.3, avgEvalAt12: -150 });
    const mild = op({ name: "Mild", games: 8, score: 0.4, expectedScore: 0.55, avgEvalAt12: 0 });
    expect(pickWeakOpening([mild, deep], 40)!.opening.name).toBe("Deep");
  });
});

describe("opening focus area", () => {
  const ins = (openings: OpeningStat[]) => ({
    windowGames: 20, totalMistakes: 0, timeTroubleMistakes: 0, openings, mistakes: [],
    mistakeCounts: {}, phase: { opening: { mistakes: 0 }, middlegame: { mistakes: 0 }, endgame: { mistakes: 0, accuracy: null } },
    conversion: { windowGames: 20, winningGames: 0, converted: 0, thrown: [] },
  }) as unknown as Insights;

  const area = (o: OpeningStat) => { try { return rankFocusAreas(ins([o])).find((a) => a.id === "opening"); } catch { return undefined; } };

  it("keeps id and title format, with converting evidence", () => {
    const a = area(op({ name: "Italian Game", score: 0.4, expectedScore: 0.58, avgEvalAt12: 20 }));
    expect(a?.id).toBe("opening");
    expect(a?.title).toMatch(/: Italian Game \(White\)$/);
    expect(a?.evidence).toContain("You reach fine positions here (expected 58%) but score 40%");
    expect(a?.evidence).toContain("practise converting this opening");
  });

  it("bad-position evidence names the evaluation and game count", () => {
    const a = area(op({ name: "Sicilian Defense", color: "b", games: 7, expectedGames: 7, score: 0.4, expectedScore: 0.4, avgEvalAt12: -90 }));
    expect(a?.title).toMatch(/\(Black\)$/);
    expect(a?.evidence).toContain("already worse after move 12 (-0.9 on average) in 7 games");
  });

  it("no focus for an opening that beats its expectation", () => {
    expect(area(op({ name: "X", score: 0.7, expectedScore: 0.5 }))).toBeUndefined();
  });
});
