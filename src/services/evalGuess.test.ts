import { beforeEach, describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import type { AnalyzedMove } from "../types/chess";
import {
  adjacent, applyOutcome, bandLabel, bandOf, BANDS, biasSummary, createTruthCache, defaultStats, findVettedPosition, formatTruth, describeTruth, hasStaticTactic, isFairPosition,
  MAX_SKIPS, parseStats, pickEvalPositions, preciseTolerance, recordEvalGuess, scorePrecise, scoreQuick, teachingLine, vetEvalPosition, loadStats, saveStats, STATS_KEY,
  type Band, type EvalAnalyze, type EvalLine, type EvalPosition, type Streaks,
} from "./evalGuess";
import { localDateKey, type PickGame } from "./engineMatch";
import { bandForKey } from "./evalGuessDisplay";

const mkLine = (cp: number, mate: number | null = null, san = "e4"): EvalLine => ({ uci: "e2e4", san, cp, mate, pvSan: [san], pvUci: ["e2e4"] });

describe("bands", () => {
  it("has the boundaries: 0.5 small, 1.5 clear, 3.0 clear, above winning", () => {
    expect(bandOf(0)).toBe(0);
    expect(bandOf(49)).toBe(0);
    expect(bandOf(50)).toBe(1);
    expect(bandOf(149)).toBe(1);
    expect(bandOf(150)).toBe(2);
    expect(bandOf(300)).toBe(2);
    expect(bandOf(301)).toBe(3);
    expect(bandOf(-49)).toBe(0);
    expect(bandOf(-50)).toBe(-1);
    expect(bandOf(-150)).toBe(-2);
    expect(bandOf(-301)).toBe(-3);
  });
  it("puts mates (clamped to 1000) in winning", () => {
    expect(bandOf(1000)).toBe(3);
    expect(bandOf(-1000)).toBe(-3);
    expect(bandOf(99999)).toBe(3);
  });
  it("labels the seven bands in order and knows adjacency", () => {
    expect(BANDS.map(bandLabel)).toEqual(["Black winning", "Black clear edge", "Black small edge", "Equal", "White small edge", "White clear edge", "White winning"]);
    expect(adjacent(0, 1)).toBe(true);
    expect(adjacent(1, 0)).toBe(true);
    expect(adjacent(-1, 1)).toBe(false);
    expect(adjacent(2, 2)).toBe(false);
  });
  it("maps keys 1-7 to bands", () => {
    expect(bandForKey("1")).toBe(-3);
    expect(bandForKey("4")).toBe(0);
    expect(bandForKey("7")).toBe(3);
    expect(bandForKey("8")).toBeNull();
    expect(bandForKey("0")).toBeNull();
    expect(bandForKey("a")).toBeNull();
  });
  it("formats the truth", () => {
    expect(formatTruth({ cp: 130, mate: null })).toBe("+1.3");
    expect(formatTruth({ cp: -40, mate: null })).toBe("-0.4");
    expect(formatTruth({ cp: 1000, mate: 3 })).toBe("Mate in 3 for White");
    expect(formatTruth({ cp: -1000, mate: -2 })).toBe("Mate in 2 for Black");
    expect(describeTruth({ cp: 130, mate: null })).toBe("White is better by about 1.3 pawns");
    expect(describeTruth({ cp: -20, mate: null })).toBe("The position is about equal");
  });
});

describe("quick scoring", () => {
  it("exact is correct, next band is close, further is off", () => {
    expect(scoreQuick(1, 100)).toMatchObject({ result: "correct", score: 1 });
    expect(scoreQuick(0, 100)).toMatchObject({ result: "close", score: 0.5 });
    expect(scoreQuick(2, 100)).toMatchObject({ result: "close", score: 0.5 });
    expect(scoreQuick(3, 100)).toMatchObject({ result: "off", score: 0 });
    expect(scoreQuick(-1, 100).result).toBe("off");
  });
  it("is off on the wrong side when the truth is at least 1.5 pawns, even for neighbouring bands", () => {
    expect(scoreQuick(-1, 180).result).toBe("off");
    expect(scoreQuick(1, -150).result).toBe("off");
    // equal vs small on the other side stays close below 1.5 pawns
    expect(scoreQuick(-1, 20).result).toBe("close");
    expect(scoreQuick(1, -20).result).toBe("close");
  });
  it("treats a mate as winning", () => {
    expect(scoreQuick(3, 1000).result).toBe("correct");
    expect(scoreQuick(2, 1000).result).toBe("close");
    expect(scoreQuick(-3, 1000).result).toBe("off");
  });
});

describe("precise scoring", () => {
  it("tolerance is max(0.5, 20% of |truth|)", () => {
    expect(preciseTolerance(1)).toBe(0.5);
    expect(preciseTolerance(2.5)).toBe(0.5);
    expect(preciseTolerance(5)).toBe(1);
    expect(preciseTolerance(-8)).toBeCloseTo(1.6);
  });
  it("hits within the tolerance, inclusive, with a linear score", () => {
    expect(scorePrecise(1.3, 130)).toMatchObject({ result: "hit", score: 1, error: 0 });
    expect(scorePrecise(1.8, 130)).toMatchObject({ result: "hit", score: 0.5 });
    const m = scorePrecise(2.1, 130);
    expect(m.result).toBe("miss");
    expect(m.score).toBe(0.2);
    expect(scorePrecise(3.5, 130)).toMatchObject({ result: "miss", score: 0, near: false });
    expect(m.near).toBe(true);
  });
  it("clamps the truth to +-8 pawns and works for negative evals", () => {
    expect(scorePrecise(8, 1000)).toMatchObject({ result: "hit", truth: 8 });
    expect(scorePrecise(6.5, 1000).result).toBe("hit"); // tolerance 1.6
    expect(scorePrecise(-1.2, -100)).toMatchObject({ result: "hit" });
    expect(scorePrecise(0.5, -100).result).toBe("miss");
  });
  it("reports the bands of the guess and the truth", () => {
    expect(scorePrecise(0.1, 200)).toMatchObject({ guessedBand: 0, actualBand: 2 });
  });
});

describe("streaks", () => {
  const s0: Streaks = { exact: 0, within: 0 };
  it("exact extends both, close only the within streak (and ends the exact one), off resets both", () => {
    let s = applyOutcome(s0, "exact", 3);
    s = applyOutcome(s, "exact", 3);
    expect(s).toMatchObject({ exact: 2, within: 2, goalReached: false });
    const c = applyOutcome(s, "near", 3);
    expect(c).toMatchObject({ exact: 0, within: 3, goalReached: false });
    expect(applyOutcome(c, "exact", 3)).toMatchObject({ exact: 1, within: 4 });
    expect(applyOutcome(s, "off", 3)).toMatchObject({ exact: 0, within: 0 });
  });
  it("fires goalReached once, when the exact streak first reaches the goal", () => {
    const s = applyOutcome({ exact: 2, within: 5 }, "exact", 3);
    expect(s.goalReached).toBe(true);
    expect(applyOutcome(s, "exact", 3).goalReached).toBe(false);
  });
});

describe("stats", () => {
  const now = new Date(2026, 11, 14, 10);
  it("parses defensively", () => {
    expect(parseStats(null, now)).toEqual(defaultStats(now));
    expect(parseStats("not json", now)).toEqual(defaultStats(now));
    expect(parseStats("[1]", now)).toEqual(defaultStats(now));
    const p = parseStats(JSON.stringify({ goal: 99, inputMode: "precise", best: -4, exact: "x", close: 2.7, confusion: [[1, "a"], 5], phases: { opening: { guesses: 2, exact: 9 } }, dayKey: "bad" }), now);
    expect(p).toMatchObject({ goal: 10, inputMode: "precise", best: 0, exact: 0, close: 2 });
    expect(p.confusion).toHaveLength(7);
    expect(p.confusion[0][0]).toBe(1);
    expect(p.confusion[0][1]).toBe(0);
    expect(p.phases.opening).toEqual({ guesses: 2, exact: 2 });
    expect(p.dayKey).toBe(localDateKey(now));
  });
  it("rolls the day: today's count restarts, totals stay", () => {
    const s = parseStats(JSON.stringify({ ...defaultStats(now), dayKey: "2026-12-13", today: 5, exact: 7 }), now);
    expect(s.today).toBe(0);
    expect(s.exact).toBe(7);
    const kept = parseStats(JSON.stringify({ ...defaultStats(now), today: 5 }), now);
    expect(kept.today).toBe(5);
  });
  it("records quick guesses: counts, confusion, bias sums, phase and source", () => {
    const r = recordEvalGuess(defaultStats(now), { exact: 0, within: 0 }, { mode: "quick", outcome: "near", guessedBand: 2, actualBand: 1, phase: "endgame", source: "puzzle" }, now);
    expect(r.stats).toMatchObject({ close: 1, exact: 0, off: 0, today: 1, quickN: 1, quickBandSum: 1 });
    expect(r.stats.confusion[2 + 3][1 + 3]).toBe(1);
    expect(r.stats.phases.endgame).toEqual({ guesses: 1, exact: 0 });
    expect(r.stats.sources.puzzle).toEqual({ guesses: 1, exact: 0 });
    expect(r.streaks).toEqual({ exact: 0, within: 1 });
  });
  it("records precise guesses: signed error, hits as exact, partial credit as off", () => {
    let r = recordEvalGuess(defaultStats(now), { exact: 0, within: 0 }, { mode: "precise", outcome: "exact", guessedBand: 1, actualBand: 1, signedErrorPawns: 0.4, phase: "opening", source: "game" }, now);
    expect(r.stats).toMatchObject({ exact: 1, preciseN: 1, best: 1 });
    expect(r.stats.preciseSum).toBeCloseTo(0.4);
    r = recordEvalGuess(r.stats, r.streaks, { mode: "precise", outcome: "near", guessedBand: 2, actualBand: 1, signedErrorPawns: 0.9, phase: "opening", source: "game" }, now);
    expect(r.stats).toMatchObject({ off: 1, close: 0, best: 1, bestWithin: 2 });
  });
  it("persists through localStorage", () => {
    const m = new Map<string, string>();
    (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    const s = { ...defaultStats(now), exact: 4, goal: 5 };
    saveStats(s);
    expect(m.has(STATS_KEY)).toBe(true);
    expect(loadStats(now)).toMatchObject({ exact: 4, goal: 5 });
  });
});

describe("biasSummary", () => {
  const base = defaultStats();
  it("needs 15 guesses", () => {
    expect(biasSummary({ ...base, exact: 14 })).toBe("Keep guessing: need 15 for a pattern");
    expect(biasSummary({ ...base, exact: 15 })).toContain("No clear lean");
  });
  it("reports the precise bias in pawns toward White or Black", () => {
    expect(biasSummary({ ...base, exact: 15, preciseN: 10, preciseSum: 6 })).toBe("You tend to overrate White's advantage by about 0.6 pawns");
    expect(biasSummary({ ...base, exact: 15, preciseN: 10, preciseSum: -4 })).toBe("You tend to overrate Black's advantage by about 0.4 pawns");
  });
  it("falls back to the band bias for quick mode", () => {
    expect(biasSummary({ ...base, exact: 15, quickN: 10, quickBandSum: 7 })).toContain("White's advantage by about 0.7 of a band");
    expect(biasSummary({ ...base, exact: 15, quickN: 10, quickBandSum: 1 })).toContain("No clear lean");
  });
});

describe("teachingLine", () => {
  const fenUp1 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"; // level
  const whiteUpPawn = "rnbqkbnr/ppppppp1/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"; // Black missing h-pawn
  it("material level, equal eval", () => {
    expect(teachingLine(fenUp1, { cp: 20, mate: null })).toBe("Material is level and the engine agrees: about equal (+0.2).");
  });
  it("material level, eval for one side", () => {
    const t = teachingLine(fenUp1, { cp: 130, mate: null });
    expect(t).toContain("Material is level");
    expect(t).toContain("White +1.3");
  });
  it("material up but the eval is the other way", () => {
    expect(teachingLine(whiteUpPawn, { cp: -80, mate: null })).toBe("Material: White is up 1 pawn, but the engine says -0.8: Black's position outweighs the material.");
  });
  it("material up and the eval about equal", () => {
    expect(teachingLine(whiteUpPawn, { cp: 10, mate: null })).toContain("about equal (+0.1)");
  });
  it("material up and eval agrees: more, less, or the same", () => {
    expect(teachingLine(whiteUpPawn, { cp: 250, mate: null })).toContain("above the material count");
    expect(teachingLine(whiteUpPawn, { cp: 110, mate: null })).toContain("explains most of it");
    const threeUp = "rnbqkbnr/pppp4/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    expect(teachingLine(threeUp, { cp: 60, mate: null })).toContain("off the material edge");
  });
  it("mate", () => {
    expect(teachingLine(fenUp1, { cp: 1000, mate: 3 })).toBe("Material is level, but the engine sees a forced mate for White.");
    expect(teachingLine(whiteUpPawn, { cp: -1000, mate: -2 })).toContain("forced mate for Black");
  });
});

describe("vetEvalPosition", () => {
  const fen = new Chess().fen();
  const fake = (values: number[], mates: (number | null)[] = []): { analyze: EvalAnalyze; calls: { depth: number; movetime?: number; multipv: number }[] } => {
    const calls: { depth: number; movetime?: number; multipv: number }[] = [];
    let i = 0;
    return {
      calls,
      analyze: async (_f, o) => {
        calls.push(o);
        const k = i++;
        return { available: true, lines: [mkLine(values[k] ?? values[values.length - 1], mates[k] ?? null)] };
      },
    };
  };
  it("searches at depth 14 with a 1.5 s cap, MultiPV 1, then a quick depth 10 check", async () => {
    const f = fake([130, 100]);
    const r = await vetEvalPosition(fen, f.analyze);
    expect(r.status).toBe("ok");
    expect(r.truth).toMatchObject({ cp: 130, band: 2 - 1, checkCp: 100 });
    expect(f.calls[0]).toEqual({ depth: 14, movetime: 1500, multipv: 1 });
    expect(f.calls[1]).toMatchObject({ depth: 10, multipv: 1 });
  });
  it("uses a stored value instead of a second search", async () => {
    const f = fake([130]);
    const r = await vetEvalPosition(fen, f.analyze, { knownCp: 100 });
    expect(r.status).toBe("ok");
    expect(f.calls).toHaveLength(1);
  });
  it("skips when the two readings differ by more than 0.5 pawns, accepts exactly 0.5", async () => {
    expect((await vetEvalPosition(fen, fake([130, 79]).analyze)).status).toBe("unstable");
    expect((await vetEvalPosition(fen, fake([130, 80]).analyze)).status).toBe("ok");
    expect((await vetEvalPosition(fen, fake([130]).analyze, { knownCp: -100 })).status).toBe("unstable");
  });
  it("treats a mate against a modest stored eval as unstable and keeps the mate", async () => {
    expect((await vetEvalPosition(fen, fake([1000], [3]).analyze, { knownCp: 200 })).status).toBe("unstable");
    const ok = await vetEvalPosition(fen, fake([1000], [3]).analyze, { knownCp: 1000 });
    expect(ok.truth).toMatchObject({ cp: 1000, mate: 3, band: 3 });
  });
  it("skips game-over positions without searching", async () => {
    const f = fake([0]);
    const mated = "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3";
    expect((await vetEvalPosition(mated, f.analyze)).status).toBe("over");
    expect(f.calls).toHaveLength(0);
  });
  it("reports an unavailable engine, never faking a value", async () => {
    expect((await vetEvalPosition(fen, async () => ({ lines: [], available: false }))).status).toBe("unavailable");
    let n = 0;
    const second: EvalAnalyze = async () => (n++ === 0 ? { lines: [mkLine(10)], available: true } : { lines: [], available: false });
    expect((await vetEvalPosition(fen, second)).status).toBe("unavailable");
  });
  it("caches the verdict by FEN", async () => {
    const f = fake([10, 10]);
    const cache = createTruthCache();
    await vetEvalPosition(fen, f.analyze, { cache });
    await vetEvalPosition(fen, f.analyze, { cache });
    expect(f.calls).toHaveLength(2);
  });
});

describe("findVettedPosition", () => {
  const pos = (id: string): EvalPosition => ({ id, fen: new Chess().fen(), source: "opening", phase: "opening", label: "x" });
  const truth = { cp: 0, mate: null, band: 0 as Band, bestSan: "e4", bestUci: "e2e4", pvSan: [], pvUci: [], checkCp: 0, depth: 14 };
  it("skips unstable positions silently and returns the first good one", async () => {
    const q = [pos("a"), pos("b"), pos("c")];
    const r = await findVettedPosition(() => q.shift(), async (p) => (p.id === "c" ? { status: "ok", truth } : { status: "unstable" }));
    expect(r).toMatchObject({ status: "ok", skips: 2 });
  });
  it("gives up after the skip cap", async () => {
    let n = 0;
    const r = await findVettedPosition(() => pos(String(n++)), async () => ({ status: "unstable" }));
    expect(r.status).toBe("exhausted");
    expect(n).toBe(MAX_SKIPS + 1);
  });
  it("stops at once when the engine is unavailable and when the queue is empty", async () => {
    const q = [pos("a"), pos("b")];
    expect((await findVettedPosition(() => q.shift(), async () => ({ status: "unavailable" }))).status).toBe("unavailable");
    expect(q).toHaveLength(1);
    expect((await findVettedPosition(() => undefined, async () => ({ status: "ok", truth }))).status).toBe("exhausted");
  });
  it("reports cancellation", async () => {
    expect((await findVettedPosition(() => pos("a"), async () => ({ status: "ok", truth }), () => true)).status).toBe("cancelled");
  });
});

describe("picker", () => {
  const line = "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7".split(" ");
  const mkGame = (id: string, cp: number): PickGame => {
    const g = new Chess();
    const moves: AnalyzedMove[] = [];
    line.forEach((san, i) => {
      const fenBefore = g.fen();
      const m = g.move(san);
      moves.push({
        ply: i + 1, moveNumber: Math.floor(i / 2) + 1, san, from: m.from, to: m.to, color: m.color, fenBefore, fenAfter: g.fen(), evalBefore: cp, evalAfter: cp,
        grade: "good", bestMoveSan: san, explanation: "", scoreBefore: { cp, mate: null },
      });
    });
    return { id, playerColor: "w", analysis: { moves } };
  };
  const games = [mkGame("A", 0), mkGame("B", 200), mkGame("C", -400), mkGame("D", 80)];

  it("only uses positions before the player's move from ply 6, with the stored eval", () => {
    const out = pickEvalPositions([games[0]], [], { seed: 1, count: 100, includeOpenings: false });
    expect(out.length).toBeGreaterThan(0);
    for (const p of out) {
      expect(p.source).toBe("game");
      expect(Number(p.id.split(":")[2])).toBeGreaterThanOrEqual(6);
      expect(new Chess(p.fen).turn()).toBe("w");
      expect(p.knownCp).toBe(0);
    }
  });
  it("balances by band: the first positions cover different bands", () => {
    const out = pickEvalPositions(games, [], { seed: 5, count: 8, includeOpenings: false });
    const bands = out.slice(0, 4).map((p) => bandOf(p.knownCp ?? 0));
    expect(new Set(bands).size).toBe(4);
    expect(bands[0]).toBe(0);
  });
  it("is deterministic for a seed and varies across seeds", () => {
    const a = pickEvalPositions(games, [], { seed: 9, count: 12 }).map((p) => p.id);
    expect(pickEvalPositions(games, [], { seed: 9, count: 12 }).map((p) => p.id)).toEqual(a);
    expect(pickEvalPositions(games, [], { seed: 10, count: 12 }).map((p) => p.id)).not.toEqual(a);
  });
  it("adds puzzle and opening positions (unknown band) and respects count and uniqueness", () => {
    const bank = [{ id: "z1", fen: "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4" }];
    const out = pickEvalPositions([], bank, { seed: 2, count: 5 });
    expect(out.some((p) => p.source === "puzzle")).toBe(true);
    expect(out.some((p) => p.source === "opening")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(5);
    expect(new Set(out.map((p) => p.id)).size).toBe(out.length);
  });
  it("leaves out recents unless nothing else is left", () => {
    const all = pickEvalPositions([games[0]], [], { seed: 3, count: 100, includeOpenings: false });
    const seen = all.slice(0, 2).map((p) => p.id);
    const out = pickEvalPositions([games[0]], [], { seed: 3, count: 100, includeOpenings: false, recent: seen });
    expect(out.map((p) => p.id)).not.toEqual(expect.arrayContaining(seen));
    const every = pickEvalPositions([games[0]], [], { seed: 3, count: 100, includeOpenings: false, recent: all.map((p) => p.id) });
    expect(every.length).toBe(all.length);
  });
  it("excludes checks, game over and positions where a piece hangs", () => {
    const inCheck = "4k3/8/8/8/8/8/4r3/4K3 w - - 0 1";
    const hanging = "4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1"; // Qxd5 wins a queen
    const over = "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3";
    const fine = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
    expect(hasStaticTactic(inCheck)).toBe(true);
    expect(hasStaticTactic(hanging)).toBe(true);
    expect(isFairPosition(over)).toBe(false);
    expect(isFairPosition(fine)).toBe(true);
    const bank = [inCheck, hanging, over, fine].map((f, i) => ({ id: `b${i}`, fen: f }));
    const out = pickEvalPositions([], bank, { seed: 1, count: 50, includeOpenings: false });
    expect(out.map((p) => p.id)).toEqual(["p:b3"]);
  });
  it("does not treat an even trade as a tactic", () => {
    expect(hasStaticTactic("4k3/8/4p3/3q4/8/8/3Q4/4K3 w - - 0 1")).toBe(false); // Qxd5 exd5 is an even trade
  });
});

beforeEach(() => {
  /* keep the module-level storage tests isolated */
});
