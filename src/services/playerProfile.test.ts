import { beforeEach, describe, expect, it } from "vitest";
import {
  buildPlayerProfile,
  formatPlayerProfile,
  getCachedPlayerProfile,
  invalidatePlayerProfile,
  ratingForTimeClass,
  refreshPlayerProfile,
  resetPlayerProfileCache,
} from "./playerProfile";
import type { GameRecord } from "./gameTypes";

function mv(i: number, grade: string, o: Record<string, unknown> = {}) {
  return {
    ply: i + 1, moveNumber: Math.floor(i / 2) + 1, color: i % 2 ? "b" : "w", san: "e4", grade, evalBefore: 30, evalAfter: grade === "blunder" ? -400 : 30,
    winDrop: grade === "blunder" ? 0.4 : 0, accuracy: grade === "blunder" ? 20 : 90, phase: "middlegame", fenBefore: "x", fenAfter: "y", bestMoveSan: "Nf3", ...o,
  };
}
function game(i: number, o: Partial<GameRecord> & { blunders?: number; opening?: string; clock?: number } = {}): GameRecord {
  const moves = Array.from({ length: 40 }, (_, k) => {
    const bl = k % 2 === 0 && k / 2 < (o.blunders ?? 0);
    return mv(k, bl ? "blunder" : "good", bl && o.clock != null ? { clock: o.clock } : {});
  });
  return {
    id: `lichess:${i}`, platform: "lichess", url: "", endTime: 1000 + i, timeClass: "blitz", initialSeconds: 300, rated: true,
    white: { name: "me", rating: 1500 + i }, black: { name: "x", rating: 1500 }, playerColor: "w", outcome: i % 2 ? "win" : "loss", termination: "",
    eco: "C50", openingName: o.opening ?? "Italian Game", pgn: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5",
    analysis: { moves, whiteAccuracy: 88, blackAccuracy: 80, totalMoves: 40, gradeCounts: { w: { blunder: 0 }, b: { blunder: 0 } } } as never,
    ...o,
  } as GameRecord;
}
const many = (n: number, o: Parameters<typeof game>[1] = {}) => Array.from({ length: n }, (_, i) => game(i, o));

describe("buildPlayerProfile", () => {
  it("handles an empty archive", () => {
    const p = buildPlayerProfile([]);
    expect(p.gamesTotal).toBe(0);
    expect(p.reliable).toBe(false);
    expect(p.latestRating).toBeNull();
    expect(formatPlayerProfile(p)).toBe("");
  });

  it("withholds pattern claims for a small sample", () => {
    const p = buildPlayerProfile(many(2, { blunders: 5 }));
    expect(p.reliable).toBe(false);
    expect(p.topMistakes).toEqual([]);
    expect(p.phaseAccuracy).toEqual({});
    expect(p.openings.w.most).toEqual([]);
    const t = formatPlayerProfile(p);
    expect(t).toContain("not enough games yet");
    expect(t).not.toContain("Recurring mistakes");
  });

  it("reports openings, mistakes and phase accuracy once the samples are large enough", () => {
    const games = [...many(8, { blunders: 2 }), ...Array.from({ length: 3 }, (_, i) => game(100 + i, { opening: "Sicilian Defense", outcome: "win" }))];
    const p = buildPlayerProfile(games);
    expect(p.reliable).toBe(true);
    expect(p.openings.w.most[0]).toMatchObject({ name: "Italian Game", games: 8 });
    expect(p.openings.w.most.some((o) => o.name === "Sicilian Defense" && o.games === 3)).toBe(true);
    expect(p.topMistakes.length).toBeGreaterThan(0);
    expect(p.topMistakes.length).toBeLessThanOrEqual(3);
    expect(p.topMistakes[0].count).toBeGreaterThanOrEqual(3);
    expect(p.phaseAccuracy.middlegame).toBeGreaterThan(0);
    const t = formatPlayerProfile(p);
    expect(t).toContain("Italian Game 8g");
    expect(t).toContain("Accuracy by phase");
    expect(t.length).toBeLessThan(1400);
  });

  it("does not name openings with fewer than 3 games", () => {
    const p = buildPlayerProfile([...many(6), game(50, { opening: "Bird Opening" }), game(51, { opening: "Bird Opening" })]);
    expect(p.openings.w.most.map((o) => o.name)).not.toContain("Bird Opening");
  });

  it("reports time-trouble share only with enough mistakes", () => {
    expect(buildPlayerProfile(many(6, { blunders: 1 })).timeTroubleShare).toBeNull();
    const p = buildPlayerProfile(many(6, { blunders: 3, clock: 10 }));
    expect(p.timeTroubleShare).toBe(1);
  });

  it("picks the rating for the game's time control, else the latest", () => {
    const games = [...many(3), game(10, { timeClass: "rapid", endTime: 5000, white: { name: "me", rating: 1800 } })];
    const p = buildPlayerProfile(games);
    expect(ratingForTimeClass(p, "blitz")).toBe(1502);
    expect(ratingForTimeClass(p, "rapid")).toBe(1800);
    expect(ratingForTimeClass(p, "bullet")).toBe(1800); // latest overall
    expect(ratingForTimeClass(p, null)).toBe(1800);
    expect(ratingForTimeClass(null, "blitz")).toBeUndefined();
  });

  it("includes the plan focus passed in and caps it at three", () => {
    const p = buildPlayerProfile(many(6), { planFocus: ["a", "b", "c", "d"] });
    expect(p.planFocus).toEqual(["a", "b", "c"]);
  });

  it("notes an imported repertoire and how often the student leaves it", () => {
    const rep = { w: "1. e4 e5 2. Nf3 Nc6 3. d4 *", b: "" };
    const p = buildPlayerProfile(many(8), { repertoire: rep });
    expect(p.repertoire.imported).toBe(true);
    expect(p.repertoire.w?.leftGames).toBe(8);
    expect(formatPlayerProfile(p)).toContain("Repertoire (White): left in 8 of 8 games");
    expect(p.repertoire.b).toBeNull();
  });
});

describe("profile cache", () => {
  beforeEach(() => resetPlayerProfileCache());

  it("is empty until refreshed, then synchronously readable, and loads once while fresh", async () => {
    let loads = 0;
    const load = async () => (loads++, many(6));
    expect(getCachedPlayerProfile()).toBeNull();
    await Promise.all([refreshPlayerProfile(load, () => ({})), refreshPlayerProfile(load, () => ({}))]);
    expect(getCachedPlayerProfile()?.profile.gamesTotal).toBe(6);
    await refreshPlayerProfile(load, () => ({}));
    expect(loads).toBe(1);
    invalidatePlayerProfile();
    await refreshPlayerProfile(load, () => ({}));
    expect(loads).toBe(2);
  });

  it("survives a failing load without looping", async () => {
    let loads = 0;
    await refreshPlayerProfile(async () => { loads++; throw new Error("idb"); }, () => ({}));
    expect(loads).toBe(1);
    expect(getCachedPlayerProfile()).toBeNull();
  });
});

describe("time control note", () => {
  it("is null when only one time control has games", () => {
    const p = buildPlayerProfile(many(8, { blunders: 2 }));
    expect(p.timeControlNote).toBeNull();
    expect(formatPlayerProfile(p)).not.toContain(" vs ");
  });
  it("states a clear difference between two time controls", () => {
    const blitz = Array.from({ length: 8 }, (_, i) => game(i, { blunders: 3 }));
    const rapid = Array.from({ length: 8 }, (_, i) => game(100 + i, { timeClass: "rapid", blunders: 0 }));
    const p = buildPlayerProfile([...blitz, ...rapid]);
    expect(p.timeControlNote).toMatch(/^Blitz vs rapid: .* in blitz$/);
    expect(formatPlayerProfile(p)).toContain("Blitz vs rapid:");
  });
});

describe("profile sample-size and per-time-control lines", () => {
  const mixed = () => [
    ...many(7, { timeClass: "bullet", blunders: 3, clock: 4 }),
    ...Array.from({ length: 7 }, (_, i) => game(50 + i, { timeClass: "blitz", blunders: 3 })),
  ];

  it("states the sample size and a small-sample caution", () => {
    const t = formatPlayerProfile(buildPlayerProfile(many(8, { blunders: 2 })));
    expect(t).toContain("based on 8 analysed game(s)");
    expect(t).toContain("Caution: small sample");
    expect(t).toContain("Ratings: blitz");
    expect(t).toContain("As White: Italian Game 8g");
    const big = formatPlayerProfile(buildPlayerProfile(many(20, { blunders: 2 })));
    expect(big).toContain("based on 20 analysed game(s)");
    expect(big).not.toContain("Caution: small sample");
  });

  it("adds one line per time control with enough games, with that control's own time-trouble share", () => {
    const p = buildPlayerProfile(mixed());
    expect(p.byTimeControl.map((t) => t.timeClass)).toEqual(["bullet", "blitz"]);
    const t = formatPlayerProfile(p);
    expect(t).toMatch(/Bullet: 7 games, accuracy \d+%, 100% of 21 mistakes in time trouble/);
    expect(t).toMatch(/Blitz: 7 games, accuracy \d+%, 0% of 21 mistakes in time trouble/);
    expect(t).toContain("Time trouble overall:");
  });

  it("omits per-time-control lines for controls under the minimum or when only one qualifies", () => {
    expect(buildPlayerProfile(many(8, { blunders: 2 })).byTimeControl).toEqual([]);
    const p = buildPlayerProfile([...many(7, { blunders: 2 }), ...Array.from({ length: 3 }, (_, i) => game(70 + i, { timeClass: "rapid" }))]);
    expect(p.byTimeControl).toEqual([]);
  });

  it("stays compact (about 250-350 tokens or fewer)", () => {
    expect(formatPlayerProfile(buildPlayerProfile(mixed())).length / 4).toBeLessThan(350);
  });

  it("includes plan priorities and the conversion line, within the size cap", () => {
    const games = mixed().map((g) => ({ ...g, analysis: { ...g.analysis!, moves: g.analysis!.moves.map((m, i) => (i === 0 ? { ...m, evalAfter: 500 } : m)) } })) as GameRecord[];
    const plan = ["Stop leaving pieces hanging — 45% of your mistakes (30 of 66)", "Managing the clock — 50% of mistakes in time trouble", "Plans and piece placement — 39 drills"];
    const p = buildPlayerProfile(games, { planFocus: plan });
    const t = formatPlayerProfile(p);
    expect(t).toMatch(/Converted \d+ of \d+ winning positions \(reached \+3 or better\)\./);
    expect(t).toContain("Current weekly plan priorities (1 = most important): 1. Stop leaving pieces hanging");
    expect(t).toContain("3. Plans and piece placement");
    expect(t.length / 4).toBeLessThan(350);
    // every per-control line names its own top mistake with a count
    expect(t).toMatch(/Bullet: .*top mistake [^,]+ \(\d+\)/);
  });
});

describe("patterns line", () => {
  it("adds a compact Patterns line within the token cap when a pattern exists", () => {
    const games = Array.from({ length: 30 }, (_, i) => {
      const g = game(i);
      g.analysis!.moves.forEach((m, k) => {
        Object.assign(m, { san: k % 4 === 0 ? "Qd2" : "e4", grade: k % 4 === 0 ? "blunder" : "good", winDrop: k % 4 === 0 ? 0.2 : 0 });
      });
      return g;
    });
    const p = buildPlayerProfile(games);
    const t = formatPlayerProfile(p);
    expect(p.patterns.length).toBeGreaterThan(0);
    expect(t).toMatch(/Patterns: queen moves/);
    expect(p.patterns.length).toBeLessThanOrEqual(2);
    expect(t.length / 4).toBeLessThan(350);
  });
});

describe("measured progress line", () => {
  // game(i) starts at endTime 1000 + i; the first 25 games have 4 blunders (positional), the last 25 have 1.
  const improving = () => Array.from({ length: 50 }, (_, i) => game(i, { blunders: i < 25 ? 4 : 1 }));

  it("adds one compact line naming the clearly improving area, within the token cap", () => {
    const p = buildPlayerProfile(improving());
    expect(p.progressLine).toMatch(/^Measured progress \(last 25 vs previous 25 blitz games\): improving: positional play 20.0 to 5.0 per 100 moves\.$/);
    const t = formatPlayerProfile(p);
    expect(t.split("\n").filter((l) => l.startsWith("Measured progress"))).toHaveLength(1);
    expect(t.length / 4).toBeLessThan(350);
  });

  it("names a worsening area too, and stays absent without a clear change or enough games", () => {
    const worse = Array.from({ length: 50 }, (_, i) => game(i, { blunders: i < 25 ? 1 : 4 }));
    expect(buildPlayerProfile(worse).progressLine).toMatch(/worse: positional play 5.0 to 20.0 per 100 moves/);
    expect(buildPlayerProfile(many(50, { blunders: 2 })).progressLine).toBeNull();
    expect(buildPlayerProfile(improving().slice(0, 10)).progressLine).toBeNull();
    expect(formatPlayerProfile(buildPlayerProfile(many(50, { blunders: 2 })))).not.toContain("Measured progress");
  });
});
