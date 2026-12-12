import { describe, it, expect } from "vitest";
import { insufficientLine, computePerformanceTrends, perfSummary, rollingMean, MIN_ESTIMATED_GAMES } from "./performanceTrend";
import type { GameRecord } from "./gameTypes";

// Build a game whose perf estimate depends on acpl via real moves: use many moves with a given loss.
function moves(n: number, grade: string) {
  return Array.from({ length: n * 2 }, (_, i) => ({
    ply: i + 1, moveNumber: Math.floor(i / 2) + 1, color: i % 2 ? "b" : "w", san: "e4", grade,
    evalBefore: 30, evalAfter: 30, winDrop: 0, accuracy: 90,
  }));
}
function game(i: number, o: Partial<GameRecord> & { nMoves?: number; rating?: number | null } = {}): GameRecord {
  const rating = o.rating === undefined ? 1500 + i : o.rating;
  return {
    id: `chess.com:${i}`, platform: "lichess", url: "", endTime: 1000 + i, timeClass: "blitz", initialSeconds: 300, rated: true,
    white: { name: "me", rating }, black: { name: "x", rating: 1500 }, playerColor: "w", outcome: "win", termination: "",
    eco: null, openingName: null, pgn: "",
    analysis: { moves: moves(o.nMoves ?? 30, "good"), whiteAccuracy: 90, blackAccuracy: 85 } as never,
    ...o,
  } as GameRecord;
}

describe("rollingMean", () => {
  it("uses a trailing window, partial at the start", () => {
    expect(rollingMean([10, 20, 30, 40], 2)).toEqual([10, 15, 25, 35]);
  });
});

describe("perfSummary", () => {
  it("states direction and rounded size", () => {
    expect(perfSummary("blitz", -83, 10)).toBe("Blitz: playing about 85 points below your rating over the last 10 games.");
    expect(perfSummary("rapid", 120, 7)).toBe("Rapid: playing about 120 points above your rating over the last 7 games.");
    expect(perfSummary("blitz", 10, 10)).toContain("about at your rating");
  });
});

describe("computePerformanceTrends", () => {
  it("builds chronological points per platform and time control", () => {
    const gs = [...Array.from({ length: 12 }, (_, i) => game(i)), ...Array.from({ length: 6 }, (_, i) => game(100 + i, { timeClass: "rapid" }))].reverse();
    const r = computePerformanceTrends(gs);
    expect(r.trends.map((t) => t.timeClass).sort()).toEqual(["blitz", "rapid"]);
    const blitz = r.trends.find((t) => t.timeClass === "blitz")!;
    expect(blitz.points.map((p) => p.t)).toEqual([...blitz.points.map((p) => p.t)].sort((a, b) => a - b));
    expect(blitz.window).toBe(10);
    expect(blitz.points[11].ratingAvg).toBeCloseTo(Array.from({ length: 10 }, (_, i) => 1502 + i).reduce((a, b) => a + b) / 10);
    expect(blitz.summary).toMatch(/^Blitz: playing about/);
  });
  it("separates platforms", () => {
    const gs = [...Array.from({ length: 6 }, (_, i) => game(i)), ...Array.from({ length: 6 }, (_, i) => game(50 + i, { platform: "chess.com" }))];
    expect(computePerformanceTrends(gs).trends).toHaveLength(2);
  });
  it("skips short games, missing ratings, unrated and unanalyzed", () => {
    const gs = [
      ...Array.from({ length: 5 }, (_, i) => game(i)),
      game(20, { nMoves: 3 }), game(21, { rating: null }), game(22, { rated: false }), game(23, { analysis: null }),
    ];
    const t = computePerformanceTrends(gs).trends[0];
    expect(t.games).toBe(5);
  });
  it("reports too few estimated games instead of a chart", () => {
    const gs = Array.from({ length: MIN_ESTIMATED_GAMES - 1 }, (_, i) => game(i));
    const r = computePerformanceTrends(gs);
    expect(r.trends).toHaveLength(0);
    expect(r.insufficient[0]).toMatchObject({ timeClass: "blitz", estimated: MIN_ESTIMATED_GAMES - 1 });
  });
  it("skips uninformative bullet games", () => {
    const gs = Array.from({ length: 8 }, (_, i) => game(i, { timeClass: "bullet" }));
    const r = computePerformanceTrends(gs);
    expect(r.trends).toHaveLength(0);
    expect(r.insufficient[0]).toMatchObject({ timeClass: "bullet", estimated: 0, analyzed: 8 });
  });
  it("uses the raw estimate unless offsets are passed explicitly", () => {
    const gs = Array.from({ length: 6 }, (_, i) => game(i));
    expect(computePerformanceTrends(gs).trends[0].offset).toBe(0);
  });
  it("applies an explicitly passed platform offset", () => {
    const gs = Array.from({ length: 6 }, (_, i) => game(i));
    const base = computePerformanceTrends(gs).trends[0].points[0].perf;
    const shifted = computePerformanceTrends(gs, new Map([["lichess|blitz", { offset: 100, n: 40 }]])).trends[0].points[0].perf;
    expect(shifted - base).toBe(100);
  });
});

describe("insufficientLine", () => {
  it("reports progress toward the minimum", () => {
    expect(insufficientLine({ platform: "lichess", timeClass: "rapid", estimated: 3, analyzed: 4 })).toBe("Lichess rapid: 3 of 5 estimated games needed (4 analyzed)");
  });
  it("says there is no estimate for bullet", () => {
    expect(insufficientLine({ platform: "chess.com", timeClass: "bullet", estimated: 0, analyzed: 12 })).toContain("no estimate for bullet");
  });
  it("lists every analyzed time control that is not charted", () => {
    const gs = [...Array.from({ length: 6 }, (_, i) => game(i)), ...Array.from({ length: 3 }, (_, i) => game(50 + i, { timeClass: "rapid" }))];
    const r = computePerformanceTrends(gs);
    expect(r.trends.map((t) => t.timeClass)).toEqual(["blitz"]);
    expect(r.insufficient.map((i) => i.timeClass)).toEqual(["rapid"]);
  });
});
