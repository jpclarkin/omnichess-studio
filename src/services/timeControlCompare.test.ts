import { describe, expect, it } from "vitest";
import type { MistakeType, OpeningStat } from "./insights";
import { compareTimeControls, profileComparisonLine, type TcInsights } from "./timeControlCompare";

const types: MistakeType[] = ["hung_material", "missed_tactic", "missed_mate", "allowed_mate", "opening", "endgame", "positional"];
function col(games: number, counts: Partial<Record<MistakeType, number>>, o: { tt?: number; openings?: Partial<OpeningStat>[] } = {}) {
  const mistakeCounts = Object.fromEntries(types.map((t) => [t, counts[t] ?? 0])) as Record<MistakeType, number>;
  return {
    windowGames: games, avgAccuracy: 80, mistakeCounts, totalMistakes: Object.values(mistakeCounts).reduce((a, b) => a + b, 0),
    timeTroubleMistakes: o.tt ?? 0,
    openings: (o.openings ?? []).map((p) => ({ key: "", color: "w", name: "Italian Game", eco: null, games: 3, score: 0.5, avgEvalAt12: null, openingAccuracy: null, sampleGameIds: [], latestGameId: "", latestEndTime: 0, ...p })) as OpeningStat[],
  };
}

describe("compareTimeControls mistakes", () => {
  it("needs two time controls", () => {
    const r = compareTimeControls({ blitz: col(20, { hung_material: 10 }) });
    expect(r.mistakes).toEqual([]);
    expect(r.mistakeHeadline).toBeNull();
  });
  it("flags a type that is about twice as common in blitz and writes the headline", () => {
    const by: TcInsights = { blitz: col(20, { hung_material: 36 }, { tt: 9 }), rapid: col(20, { hung_material: 18 }) };
    const r = compareTimeControls(by);
    const row = r.mistakes.find((m) => m.type === "hung_material")!;
    expect(row.flag).toMatchObject({ worse: "blitz", better: "rapid", ratio: 2 });
    expect(r.mistakeHeadline).toBe("You hang material about twice as often in blitz (1.8 per game) than in rapid (0.9).");
    expect(r.columns.find((c) => c.key === "blitz")!.timeTroubleShare).toBeCloseTo(0.25);
    expect(profileComparisonLine(r)).toBe("Blitz vs rapid: hangs material about twice as often in blitz");
  });
  it("does not flag below the ratio, or with too few mistakes or games", () => {
    expect(compareTimeControls({ blitz: col(20, { hung_material: 14 }), rapid: col(20, { hung_material: 10 }) }).mistakeHeadline).toBeNull();
    expect(compareTimeControls({ blitz: col(20, { hung_material: 3 }), rapid: col(20, {}) }).mistakeHeadline).toBeNull();
    expect(compareTimeControls({ blitz: col(4, { hung_material: 8 }), rapid: col(20, { hung_material: 2 }) }).mistakeHeadline).toBeNull();
  });
  it("treats a zero rate on the better side as a flag when backed by 4+ mistakes", () => {
    const r = compareTimeControls({ blitz: col(10, { endgame: 4 }), rapid: col(10, {}) });
    expect(r.mistakes.find((m) => m.type === "endgame")!.flag?.worse).toBe("blitz");
    expect(r.mistakeHeadline).toContain("far more often");
  });
});

describe("compareTimeControls openings", () => {
  it("shows top openings per time control, marks low samples, and flags a 25+ point gap", () => {
    const by: TcInsights = {
      blitz: col(20, {}, { openings: [{ name: "Italian Game", games: 6, score: 0.33 }, { name: "Sicilian Defense", color: "b", games: 2, score: 1 }, { name: "Unknown opening", games: 9 }] }),
      rapid: col(20, {}, { openings: [{ name: "Italian Game", games: 4, score: 0.75 }, { name: "Sicilian Defense", color: "b", games: 5, score: 0.2 }] }),
    };
    const r = compareTimeControls(by);
    const it = r.openings.find((o) => o.name === "Italian Game")!;
    expect(it.totalGames).toBe(10);
    expect(it.flag).toMatchObject({ high: "rapid", low: "blitz" });
    const sic = r.openings.find((o) => o.name === "Sicilian Defense")!;
    expect(sic.cells.blitz!.lowSample).toBe(true);
    expect(sic.flag).toBeNull(); // only one cell with 3+ games
    expect(r.openings.some((o) => o.name === "Unknown opening")).toBe(false);
    expect(r.openingHeadline).toContain("Italian Game");
    expect(r.openingHeadline).toContain("75%");
  });
  it("reports no headline when scores are close", () => {
    const by: TcInsights = {
      blitz: col(20, {}, { openings: [{ games: 5, score: 0.5 }] }),
      rapid: col(20, {}, { openings: [{ games: 5, score: 0.6 }] }),
    };
    expect(compareTimeControls(by).openingHeadline).toBeNull();
  });
  it("keeps only the top 6 per colour", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `Op${i}`, games: 10 - i }));
    const r = compareTimeControls({ blitz: col(20, {}, { openings: many }), rapid: col(20, {}) });
    expect(r.openings).toHaveLength(6);
  });
});
