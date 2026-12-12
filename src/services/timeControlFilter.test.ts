import { describe, expect, it } from "vitest";
import type { GameRecord, TimeClass } from "./gameTypes";
import { computeInsights } from "./insights";
import { computeInsightsByTimeControl, filterByTimeControl, resolveTimeControl, tcKeyOf, timeControlOptions } from "./timeControlFilter";

const blank = { blunder: 0, missed_win: 0, mistake: 0, inaccuracy: 0 };
function game(i: number, timeClass: TimeClass, o: Partial<GameRecord> = {}): GameRecord {
  return {
    id: `lichess:${i}`, platform: "lichess", url: "", endTime: 1000 + i, timeClass, initialSeconds: 300, rated: true,
    white: { name: "me", rating: 1500 }, black: { name: "x", rating: 1500 }, playerColor: "w", outcome: "win", termination: "",
    eco: null, openingName: "Italian Game", pgn: "",
    analysis: { moves: [], whiteAccuracy: 80, blackAccuracy: 70, totalMoves: 0, gradeCounts: { w: blank, b: blank } } as never,
    ...o,
  } as GameRecord;
}

describe("time control filter", () => {
  const games = [
    ...Array.from({ length: 120 }, (_, i) => game(i, "blitz")),
    ...Array.from({ length: 10 }, (_, i) => game(500 + i, "rapid", { outcome: "loss" })),
    game(900, "daily"), game(901, "unknown", { analysis: null }),
  ];

  it("groups daily and unknown as other", () => {
    expect(tcKeyOf("daily")).toBe("other");
    expect(tcKeyOf("unknown")).toBe("other");
    expect(filterByTimeControl(games, "other")).toHaveLength(2);
  });
  it("All returns the same games and identical insights to the unfiltered computation", () => {
    expect(filterByTimeControl(games, "all")).toBe(games);
    expect(computeInsights(filterByTimeControl(games, "all"))).toEqual(computeInsights(games));
  });
  it("lists only time controls with games, with counts", () => {
    const o = timeControlOptions(games);
    expect(o.map((x) => x.key)).toEqual(["all", "blitz", "rapid", "other"]);
    expect(o.find((x) => x.key === "blitz")).toMatchObject({ games: 120, analyzed: 120 });
    expect(o.find((x) => x.key === "other")).toMatchObject({ games: 2, analyzed: 1 });
  });
  it("gives each class its own window of the most recent analyzed games", () => {
    const by = computeInsightsByTimeControl(games);
    expect(by.blitz!.windowGames).toBe(100);
    expect(by.blitz!.gamesTotal).toBe(120);
    expect(by.rapid!.windowGames).toBe(10);
    expect(by.rapid!.record).toEqual({ win: 0, loss: 10, draw: 0 });
    expect(by.bullet).toBeUndefined();
    // The rapid window is not crowded out by the 120 blitz games, unlike the all-games window.
    expect(computeInsights(games).windowGames).toBe(100);
  });
  it("falls back to All when the saved class has no games", () => {
    const o = timeControlOptions(games);
    expect(resolveTimeControl("rapid", o)).toBe("rapid");
    expect(resolveTimeControl("bullet", o)).toBe("all");
    expect(resolveTimeControl("classical", timeControlOptions([]))).toBe("all");
  });
});
