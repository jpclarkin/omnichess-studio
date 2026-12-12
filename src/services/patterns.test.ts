import { describe, expect, it } from "vitest";
import { minePatterns, patternTitle, patternExplanation, rankScore, shrunkRate, trendOf, trendLabel, costGamesWorth, costSentence, reliabilityOf, MAX_PATTERNS } from "./patterns";
import type { GameRecord } from "./gameTypes";

interface MoveSpec { san: string; phase?: string; bad?: boolean; clock?: number }
function build(i: number, moves: MoveSpec[], o: Partial<GameRecord> = {}): GameRecord {
  const list = moves.flatMap((m, k) => {
    const mine = {
      ply: k * 2 + 1, moveNumber: k + 1, color: "w", san: m.san, grade: m.bad ? "blunder" : "good", evalBefore: 0, evalAfter: 0,
      winDrop: m.bad ? 0.2 : 0, phase: m.phase ?? "middlegame", clock: m.clock ?? 200, fenBefore: "x", fenAfter: "y", bestMoveSan: "Nf3",
    };
    const theirs = { ...mine, ply: k * 2 + 2, color: "b", san: "e5", grade: "blunder", winDrop: 0.5 };
    return [mine, theirs];
  });
  return {
    id: `lichess:${i}`, platform: "lichess", url: "", endTime: 1000 + i, timeClass: "blitz", initialSeconds: 300, rated: true,
    white: { name: "me", rating: 1500 }, black: { name: "x", rating: 1500 }, playerColor: "w", outcome: "win", termination: "",
    eco: "C50", openingName: "Italian Game", pgn: "",
    analysis: { moves: list, whiteAccuracy: 80, blackAccuracy: 80, totalMoves: list.length, gradeCounts: {} } as never,
    ...o,
  } as GameRecord;
}

/** 30 games x 20 own moves. `queenBad` of the 3 queen moves per game are mistakes; 1 other mistake per game. */
function dataset(n: number, queenBad: (i: number) => boolean) {
  return Array.from({ length: n }, (_, i) => {
    const moves: MoveSpec[] = [];
    for (let k = 0; k < 20; k++) {
      if (k % 7 === 3) moves.push({ san: "Qd2", bad: queenBad(i) });
      else moves.push({ san: k % 2 ? "Nf3" : "e4", bad: k === 5 && i % 2 === 0 });
    }
    return build(i, moves);
  });
}

describe("minePatterns", () => {
  it("finds queen moves in the middlegame with real rates", () => {
    const r = minePatterns(dataset(30, () => true));
    expect(r.enough).toBe(true);
    expect(r.ownMoves).toBe(30 * 20);
    const p = r.patterns.find((x) => x.dimensions.piece === "Q")!;
    expect(p).toBeTruthy();
    expect(p.rate).toBe(1);
    expect(p.opportunities).toBe(90);
    expect(p.mistakes).toBe(90);
    expect(p.lift).toBeGreaterThan(5);
    expect(p.costPct).toBeCloseTo(90 * 20);
    expect(p.games).toBe(30);
    expect(p.drillIds[0]).toMatch(/^lichess:\d+#\d+$/);
    expect(p.reliability).toBe("high");
    expect(p.share).toBeCloseTo(90 / r.mistakes);
  });

  it("returns the empty state below the minimum game count", () => {
    const r = minePatterns(dataset(12, () => true));
    expect(r.enough).toBe(false);
    expect(r.patterns).toEqual([]);
    expect(r.analyzedGames).toBe(12);
    expect(minePatterns(dataset(12, () => true), { minGames: 10 }).patterns.length).toBeGreaterThan(0);
  });

  it("ignores slices that are too small or too few games", () => {
    // Only 2 games have queen mistakes, so >= 3 games is not met.
    const r = minePatterns(dataset(30, (i) => i < 2));
    expect(r.patterns.find((x) => x.dimensions.piece === "Q")).toBeUndefined();
  });

  it("does not report slices at the baseline rate", () => {
    const r = minePatterns(dataset(30, () => false));
    expect(r.patterns.find((x) => x.dimensions.piece === "Q")).toBeUndefined();
  });

  it("caps patterns and keeps ids stable", () => {
    const a = minePatterns(dataset(30, () => true));
    const b = minePatterns(dataset(30, () => true));
    expect(a.patterns.map((p) => p.id)).toEqual(b.patterns.map((p) => p.id));
    expect(a.patterns.length).toBeLessThanOrEqual(MAX_PATTERNS);
    expect(new Set(a.patterns.map((p) => p.id)).size).toBe(a.patterns.length);
  });

  it("drops a pair explained by one of its singles", () => {
    // Every queen move is bad whatever the phase, so queen+middlegame must not appear next to queen.
    const r = minePatterns(dataset(30, () => true));
    expect(r.patterns.some((p) => p.dimensions.piece === "Q" && Object.keys(p.dimensions).length === 2 && p.dimensions.phase)).toBe(false);
  });

  it("slices by clock bucket, capture and check", () => {
    const games = Array.from({ length: 30 }, (_, i) =>
      build(i, Array.from({ length: 20 }, (_, k) => {
        const low = k >= 14;
        return { san: low ? "Bxe5+" : "Nf3", clock: low ? 10 : 250, bad: low };
      })));
    const r = minePatterns(games);
    const t = r.patterns.find((p) => p.dimensions.time === "low");
    expect(t).toBeTruthy();
    expect(t!.title).toContain("low on time");
  });

  it("counts engine-top-move flags as non-mistakes", () => {
    const games = dataset(30, () => true).map((g) => {
      g.analysis!.moves.forEach((m) => {
        if (m.color === "w" && m.san === "Qd2") Object.assign(m, { bestMoveSan: "Qd2" });
      });
      return g;
    });
    const r = minePatterns(games);
    expect(r.patterns.find((p) => p.dimensions.piece === "Q")).toBeUndefined();
  });
});

describe("shrinkage ranking", () => {
  it("a big-lift tiny-sample slice loses to a moderate-lift well-sampled one", () => {
    const base = 0.05;
    const tiny = rankScore(5 * 20, 5, 25, base); // 20% rate, 4x, cost 100
    const solid = rankScore(40 * 20, 40, 400, base); // 10% rate, 2x, cost 800
    expect(solid).toBeGreaterThan(tiny);
    // Equal costPct: the larger sample scores higher.
    expect(rankScore(100, 5, 25, base)).toBeLessThan(rankScore(100, 20, 100, base));
  });
  it("shrinks toward the baseline", () => {
    expect(shrunkRate(5, 25, 0.05)).toBeLessThan(0.2);
    expect(shrunkRate(5, 25, 0.05)).toBeGreaterThan(0.05);
    expect(shrunkRate(0, 0, 0.05)).toBeCloseTo(0.05);
  });
});

describe("trend", () => {
  it("classifies halves with a tolerance", () => {
    expect(trendOf(40, 4, 40, 12).status).toBe("improving");
    expect(trendOf(40, 12, 40, 4).status).toBe("worsening");
    expect(trendOf(40, 8, 40, 9).status).toBe("steady");
    expect(trendOf(40, 5, 40, 0).status).toBe("new");
    expect(trendOf(5, 2, 40, 4)).toEqual({ status: "unknown", changePp: null });
    expect(trendOf(40, 12, 40, 4).changePp).toBeCloseTo(20);
  });
  it("is worsening for a pattern concentrated in recent games", () => {
    const games = Array.from({ length: 30 }, (_, i) => build(i, Array.from({ length: 20 }, (_, k) => ({ san: k % 4 === 0 ? "Rd1" : "e4", bad: k % 4 === 0 && i >= 12 && i % 2 === 0 }))));
    const r = minePatterns(games);
    const p = r.patterns.find((x) => x.dimensions.piece === "R");
    expect(p?.trend.status).toBe("worsening");
  });
});

describe("text", () => {
  it("writes plain-language titles and explanations", () => {
    expect(patternTitle({ piece: "Q", phase: "middlegame" })).toBe("Queen moves in the middlegame");
    expect(patternTitle({ piece: "R", capture: "capture", time: "low" })).toBe("Rook captures when low on time");
    expect(patternTitle({ opening: "b|Sicilian Defense" })).toBe("Moves as Black in the Sicilian Defense");
    const t = patternExplanation({ title: "Rook moves in the endgame", rate: 0.18, baselineRate: 0.07, lift: 2.6, costPct: 140, games: 9 });
    expect(t).toBe("Rook moves in the endgame: 18% of these moves are mistakes versus 7% overall (2.6x), costing you about 1.4 games' worth of win chances over 9 games.");
  });
  it("grades reliability", () => {
    expect(reliabilityOf(25, 4, 3)).toBe("low");
    expect(reliabilityOf(50, 7, 5)).toBe("medium");
    expect(reliabilityOf(100, 12, 8)).toBe("high");
  });
});

describe("performance", () => {
  it("mines 5000 own moves quickly", () => {
    const games = Array.from({ length: 100 }, (_, i) =>
      build(i, Array.from({ length: 50 }, (_, k) => ({ san: ["e4", "Nf3", "Qd2", "Bxc6", "Rd1"][k % 5], bad: (k * 7 + i) % 9 === 0 }))));
    const t = performance.now();
    minePatterns(games);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

import { filterDrills } from "./drillFilter";
import { parseImproveState, resolveShowFilter } from "./improveState";

describe("pattern drill filter", () => {
  it("filters by exact ids and keeps the pattern filter in saved state", () => {
    const ms = ["a", "b", "c"].map((id) => ({ id, grade: "blunder", type: "positional" })) as never[];
    const ids = new Set(["a", "c"]);
    expect(filterDrills({ mistakes: ms, inaccuracies: [] }, { grade: "all", ids }).map((m) => m.id)).toEqual(["a", "c"]);
    const s = parseImproveState(JSON.stringify({ tab: "drills", filter: { kind: "pattern", id: "phase=endgame" } }));
    expect(s.filter).toEqual({ kind: "pattern", id: "phase=endgame" });
    expect(resolveShowFilter(s.filter, [], {}, ["phase=endgame"])).toEqual(s.filter);
    expect(resolveShowFilter(s.filter, [], {}, [])).toEqual({ kind: "all" });
  });
});

describe("plain-words trend and cost", () => {
  it("states the rates and the span for a known trend", () => {
    const t = trendOf(100, 20, 100, 30, 15);
    expect(t.status).toBe("improving");
    expect(trendLabel(t)).toBe("Improving: mistake rate down from 30% to 20% over your last 15 games with this pattern");
    expect(trendLabel(trendOf(100, 40, 100, 30, 12))).toBe("Getting worse: mistake rate up from 30% to 40% over your last 12 games with this pattern");
    expect(trendLabel(trendOf(40, 5, 40, 0, 8))).toBe("New lately: mistake rate was 0% before, now 13% over your last 8 games with this pattern");
  });

  it("has no label when unknown, plain Steady, and never mentions points", () => {
    expect(trendLabel(trendOf(5, 2, 40, 4, 8))).toBeNull();
    expect(trendLabel(trendOf(40, 8, 40, 9, 8))).toBe("Steady");
    expect(trendLabel(trendOf(40, 12, 40, 4))).not.toMatch(/points/);
  });

  it("converts win-chance points to games' worth", () => {
    expect(costGamesWorth(1557)).toBe("16 games'");
    expect(costGamesWorth(340)).toBe("3.4 games'");
    expect(costGamesWorth(100)).toBe("1 game's");
    expect(costGamesWorth(3)).toBe("less than a tenth of a game's");
    expect(costSentence(340)).toBe("These mistakes cost you about 3.4 games' worth of win chances.");
  });
});
