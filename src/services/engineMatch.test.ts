import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import type { AnalyzedMove, EngineCandidateLine } from "../types/chess";
import {
  addRecent, applyGuess, clampGoal, createLineCache, defaultStats, isMatch, judgeMove, localDateKey, normalizeStoredLines,
  CLEAR_BEST_MARGIN_CP, displayEvals, hasClearBestMove, parseStats, pickEngineMatchPositions, vetPosition, recordGuess, resolveGuess, suggestedGoal, type AnalyzeLines, type MatchLine, type PickGame,
} from "./engineMatch";
import { formatMoverEval, formatPv, progressText, flameLevel, resultHeadline, matchPercent, sideToMoveLabel, sideRatesText, matchConfirmation, ENGINE_MATCH_BOARD_SIZE } from "./engineMatchDisplay";

const line = (uci: string, san: string, cp: number, mate: number | null = null): MatchLine => ({ uci, san, cp, mate, pvSan: [san], pvUci: [uci] });

describe("judgeMove / isMatch", () => {
  const lines = [line("e2e4", "e4", 30), line("d2d4", "d4", 20), line("c2c4", "c4", 10)];
  it("matches the top move and moves within 15cp", () => {
    expect(isMatch({ uci: "e2e4" }, lines, { color: "w" })).toBe(true);
    expect(isMatch({ uci: "d2d4" }, lines, { color: "w" })).toBe(true);
    expect(isMatch({ san: "c4" }, lines, { color: "w" })).toBe(false); // 20 below
  });
  it("is inclusive at exactly 15cp", () => {
    expect(isMatch({ uci: "d2d4" }, [line("e2e4", "e4", 35), line("d2d4", "d4", 20)], { color: "w" })).toBe(true);
    expect(isMatch({ uci: "d2d4" }, [line("e2e4", "e4", 36), line("d2d4", "d4", 20)], { color: "w" })).toBe(false);
  });
  it("uses the mover's point of view for Black", () => {
    const b = [line("e7e5", "e5", -30), line("c7c5", "c5", -20), line("a7a6", "a6", 40)];
    expect(isMatch({ uci: "c7c5" }, b, { color: "b" })).toBe(true);
    expect(isMatch({ uci: "a7a6" }, b, { color: "b" })).toBe(false);
  });
  it("strict mode accepts only the top move", () => {
    expect(isMatch({ uci: "d2d4" }, lines, { color: "w", strict: true })).toBe(false);
    expect(isMatch({ uci: "e2e4" }, lines, { color: "w", strict: true })).toBe(true);
    expect(judgeMove({ uci: "h2h3" }, lines, { color: "w", strict: true }).verdict).toBe("miss");
  });
  it("clamps mates: a mate ties another mate but not a +9 eval", () => {
    const m = [line("a", "Qh7#", 1000, 1), line("b", "Qh6", 1000, 3), line("c", "Qg5", 900)];
    expect(isMatch({ uci: "b" }, m, { color: "w" })).toBe(true);
    expect(isMatch({ uci: "c" }, m, { color: "w" })).toBe(false);
  });
  it("is unrated when an unlisted move could still be within tolerance, a miss when the list is already spread", () => {
    expect(judgeMove({ uci: "x" }, [line("a", "a", 30), line("b", "b", 25)], { color: "w" }).verdict).toBe("unrated");
    expect(judgeMove({ uci: "x" }, [line("a", "a", 80), line("b", "b", 25)], { color: "w" }).verdict).toBe("miss");
  });
});

describe("normalizeStoredLines", () => {
  it("converts display scores and SAN PVs", () => {
    const top: EngineCandidateLine[] = [
      { rank: 1, san: "e4", uci: "e2e4", score: 9970, isMate: true, mateIn: 3, pv: ["e4", "e5"] },
      { rank: 2, san: "d4", score: -35, pv: ["d4"] },
    ];
    const n = normalizeStoredLines(new Chess().fen(), top);
    expect(n[0]).toMatchObject({ uci: "e2e4", cp: 1000, mate: 3, pvUci: ["e2e4", "e7e5"] });
    expect(n[1]).toMatchObject({ uci: "d2d4", cp: -35, mate: null });
  });
  it("drops lines that do not replay", () => {
    expect(normalizeStoredLines(new Chess().fen(), [{ rank: 1, san: "Qh5", score: 0, pv: ["Qh5"] }])).toEqual([]);
  });
});

describe("resolveGuess", () => {
  const fen = new Chess().fen();
  const stored = [line("e2e4", "e4", 30), line("d2d4", "d4", 25)];
  const make = (lines: MatchLine[] | null, log: string[] = []): AnalyzeLines => async (f, o) => {
    log.push(`${f}|${o.multipv}|${o.depth}`);
    return lines ? { lines, available: true } : { lines: [], available: false };
  };

  it("needs no search when the guess is in the stored lines", async () => {
    const log: string[] = [];
    const r = await resolveGuess({ fen, played: { uci: "d2d4" }, stored, strict: false, analyze: make(null, log) });
    expect(log).toEqual([]);
    expect(r).toMatchObject({ status: "ok", matched: true, playedIndex: 1, searched: false });
    expect(r.matchIndexes).toEqual([0, 1]);
  });
  it("needs no search for a definite verdict, but rates the unlisted move once for the \"Your move\" eval", async () => {
    const log: string[] = [];
    const after = [line("e7e5", "e5", -12)]; // White POV after 1.a3 e5
    const r = await resolveGuess({ fen, played: { uci: "a2a3" }, stored: [line("e2e4", "e4", 80), line("d2d4", "d4", 20)], strict: false, analyze: make(after, log) });
    expect(r.matched).toBe(false);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatch(/\|1\|12$/);
    expect(r.playedCp).toBe(-12);
  });
  it("a definite miss stays a miss with no eval when the engine cannot rate the move", async () => {
    const r = await resolveGuess({ fen, played: { uci: "a2a3" }, stored: [line("e2e4", "e4", 80), line("d2d4", "d4", 20)], strict: false, analyze: make(null) });
    expect(r).toMatchObject({ status: "ok", matched: false, playedCp: null });
  });
  it("prefers three cached lines over two stored lines", async () => {
    const cache = createLineCache();
    cache.set(fen, [line("e2e4", "e4", 90), line("d2d4", "d4", 20), line("g1f3", "Nf3", 10)]);
    const r = await resolveGuess({ fen, played: { uci: "g1f3" }, stored, strict: false, analyze: make(null), cache });
    expect(r.lines).toHaveLength(3);
    expect(r.playedIndex).toBe(2);
  });
  it("runs a live depth 12 / MultiPV 3 search when the guess is unlisted, and caches by FEN", async () => {
    const log: string[] = [];
    const cache = createLineCache();
    const live = [line("e2e4", "e4", 30), line("d2d4", "d4", 25), line("g1f3", "Nf3", 22)];
    const r = await resolveGuess({ fen, played: { uci: "g1f3" }, stored, strict: false, analyze: make(live, log), cache });
    expect(log).toEqual([`${fen}|3|12`]);
    expect(r).toMatchObject({ matched: true, searched: true });
    expect(cache.get(fen)).toHaveLength(3);
    cache.set(fen, [line("e2e4", "e4", 90), line("d2d4", "d4", 25), line("g1f3", "Nf3", 22)]);
    const r2 = await resolveGuess({ fen, played: { uci: "a2a3" }, strict: false, analyze: make(null, log), cache });
    expect(log).toHaveLength(2); // cache hit for the position; only the unlisted move is rated
    expect(r2.matched).toBe(false);
  });
  it("searches positions without stored analysis", async () => {
    const live = [line("e2e4", "e4", 30), line("d2d4", "d4", 25), line("g1f3", "Nf3", 22)];
    const r = await resolveGuess({ fen, played: { san: "e4" }, strict: true, analyze: make(live) });
    expect(r.matched).toBe(true);
    expect(r.lines).toHaveLength(3);
  });
  it("rates an unlisted move by searching after it when the list is tight", async () => {
    const live = [line("e2e4", "e4", 30), line("d2d4", "d4", 28), line("g1f3", "Nf3", 27)];
    const calls: string[] = [];
    const analyze: AnalyzeLines = async (f, o) => {
      calls.push(`${o.multipv}`);
      return f === fen ? { lines: live, available: true } : { lines: [line("e7e5", "e5", 25)], available: true };
    };
    const r = await resolveGuess({ fen, played: { uci: "b1c3" }, strict: false, analyze });
    expect(calls).toEqual(["3", "1"]);
    expect(r.playedCp).toBe(25);
    expect(r.matched).toBe(true);
    expect(r.replyUci).toBe("e7e5");
  });
  it("reports an unavailable engine instead of faking an answer", async () => {
    const r = await resolveGuess({ fen, played: { uci: "e2e4" }, strict: false, analyze: make(null) });
    expect(r).toMatchObject({ status: "engine_unavailable", matched: false, lines: [] });
  });
  it("gives the reply from the played line's PV", async () => {
    const withPv = [{ ...line("e2e4", "e4", 30), pvUci: ["e2e4", "e7e5"], pvSan: ["e4", "e5"] }];
    const r = await resolveGuess({ fen, played: { uci: "e2e4" }, stored: withPv, strict: false, analyze: make(null) });
    expect(r.replyUci).toBe("e7e5");
  });
});

describe("streak and goal", () => {
  it("counts matches, resets on a miss, keeps best", () => {
    let s = { streak: 0, best: 0, daily: 0 };
    s = { ...applyGuess(s, true, 3) };
    s = { ...applyGuess(s, true, 3) };
    expect(s).toMatchObject({ streak: 2, best: 2, daily: 2 });
    const hit = applyGuess(s, true, 3);
    expect(hit.goalReached).toBe(true);
    expect(applyGuess(hit, true, 3).goalReached).toBe(false); // fires once
    const miss = applyGuess(hit, false, 3);
    expect(miss).toMatchObject({ streak: 0, best: 3, daily: 3, goalReached: false });
  });
  it("goal 1 is reached by a single match", () => {
    expect(applyGuess({ streak: 0, best: 0, daily: 0 }, true, 1).goalReached).toBe(true);
  });
  it("offers goal + 1 and stops at 10", () => {
    expect(suggestedGoal(3)).toBe(4);
    expect(suggestedGoal(10)).toBeNull();
    expect(clampGoal(99)).toBe(10);
    expect(clampGoal(0)).toBe(1);
    expect(clampGoal("x")).toBe(3);
  });
  it("recordGuess updates stats, phases and the daily count, and rolls the day", () => {
    const d1 = new Date(2026, 11, 11, 10);
    let st = defaultStats(d1);
    let streak = 0;
    for (const m of [true, true, false, true]) {
      const r = recordGuess(st, streak, m, "middlegame", d1);
      st = r.stats;
      streak = r.streak;
    }
    expect(st).toMatchObject({ best: 2, todayMatches: 3, todayGuesses: 4, totalGuesses: 4, totalMatches: 3 });
    expect(st.phases.middlegame).toEqual({ guesses: 4, matches: 3 });
    const next = recordGuess(st, streak, true, "endgame", new Date(2026, 11, 12, 9));
    expect(next.stats).toMatchObject({ dayKey: "2026-12-12", todayMatches: 1, todayGuesses: 1, totalGuesses: 5, best: 2 });
  });
});

describe("run per line", () => {
  const d = new Date(2026, 11, 11, 10);
  it("three lines each matched once never reach goal 3 (the run restarts per line)", () => {
    let st = { ...defaultStats(d), goal: 3 };
    let reached = 0;
    for (let line = 0; line < 3; line++) {
      const r = recordGuess(st, 0, true, "middlegame", d, true); // a new line starts at 0
      st = r.stats;
      if (r.goalReached) reached++;
    }
    expect(reached).toBe(0);
    expect(st).toMatchObject({ best: 1, todayMatches: 3, todayGoals: 0 });
  });
  it("one line matched three times reaches goal 3 once and counts the goal", () => {
    let st = { ...defaultStats(d), goal: 3 };
    let run = 0;
    const hits: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      const r = recordGuess(st, run, true, "opening", d, i % 2 === 0);
      st = r.stats;
      run = r.streak;
      hits.push(r.goalReached);
    }
    expect(hits).toEqual([false, false, true, false]);
    expect(st).toMatchObject({ best: 4, todayGoals: 1 });
  });
  it("counts own-side and opponent-side plies, and leaves them alone when the side is unknown", () => {
    let st = defaultStats(d);
    st = recordGuess(st, 0, true, "opening", d, true).stats;
    st = recordGuess(st, 1, false, "opening", d, false).stats;
    st = recordGuess(st, 0, true, "opening", d).stats;
    expect(st).toMatchObject({ ownMatched: 1, ownTotal: 1, oppMatched: 0, oppTotal: 1 });
  });
});

describe("parseStats", () => {
  it("old saves parse: new counters default to zero and best is kept", () => {
    const old = JSON.stringify({ v: 1, goal: 4, strict: false, best: 6, dayKey: "2026-12-11", todayMatches: 2, todayGuesses: 3, totalGuesses: 10, totalMatches: 7, phases: {} });
    expect(parseStats(old, new Date(2026, 11, 11))).toMatchObject({ best: 6, goal: 4, ownMatched: 0, ownTotal: 0, oppMatched: 0, oppTotal: 0, todayGoals: 0 });
  });
  it("repairs the side counters", () => {
    const s = parseStats(JSON.stringify({ ownMatched: 9, ownTotal: 3, oppMatched: "x", oppTotal: -1, todayGoals: 2.7 }), new Date(2026, 11, 11));
    expect(s).toMatchObject({ ownMatched: 3, ownTotal: 3, oppMatched: 0, oppTotal: 0, todayGoals: 2 });
  });
  const now = new Date(2026, 11, 11);
  it("falls back to defaults on junk", () => {
    for (const raw of [null, "", "{", "[]", "42", '"x"']) expect(parseStats(raw, now)).toEqual(defaultStats(now));
  });
  it("repairs bad fields individually", () => {
    const s = parseStats(JSON.stringify({ goal: 50, strict: "yes", best: -3, dayKey: "nope", totalGuesses: "9", phases: { opening: { guesses: 2, matches: 9 } } }), now);
    expect(s).toMatchObject({ goal: 10, strict: false, best: 0, dayKey: "2026-12-11", totalGuesses: 0 });
    expect(s.phases.opening).toEqual({ guesses: 2, matches: 2 });
  });
  it("keeps good data and resets today's counts on a new day", () => {
    const raw = JSON.stringify({ ...defaultStats(now), goal: 5, best: 7, dayKey: "2026-12-10", todayMatches: 4, todayGuesses: 6, totalMatches: 20, totalGuesses: 30 });
    const s = parseStats(raw, now);
    expect(s).toMatchObject({ goal: 5, best: 7, todayMatches: 0, todayGuesses: 0, totalMatches: 20, totalGuesses: 30, dayKey: "2026-12-11" });
  });
  it("local date key is zero padded", () => expect(localDateKey(new Date(2026, 0, 5))).toBe("2026-01-05"));
});

// ---- picker ----

/** Build an analysed game from SANs; every ply gets stored lines unless `lines` says otherwise. */
function makeGame(id: string, sans: string[], playerColor: "w" | "b", lines: (i: number, san: string, fen: string) => EngineCandidateLine[] | undefined): PickGame {
  const g = new Chess();
  const moves: AnalyzedMove[] = [];
  sans.forEach((san, i) => {
    const fenBefore = g.fen();
    const m = g.move(san);
    moves.push({
      ply: i + 1, moveNumber: Math.floor(i / 2) + 1, san: m.san, from: m.from, to: m.to, color: m.color, fenBefore, fenAfter: g.fen(),
      evalBefore: 0, evalAfter: 0, grade: "good", bestMoveSan: m.san, explanation: "", topLines: lines(i, m.san, fenBefore),
    });
  });
  return { id, playerColor, analysis: { moves } };
}
const SANS = "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8".split(" ");
const plain = (_i: number, san: string, fen: string): EngineCandidateLine[] => {
  const g = new Chess(fen);
  const moves = g.moves();
  const alt = moves.find((m) => m !== san) ?? san;
  const sign = g.turn() === "w" ? 1 : -1; // stored scores are White's view; the played move is the mover's clear best
  return [{ rank: 1, san, score: 30 * sign, pv: [san] }, { rank: 2, san: alt, score: -30 * sign, pv: [alt] }];
};

describe("pickEngineMatchPositions", () => {
  const game = makeGame("g1", SANS, "w", plain);
  const bank = [{ id: "a", fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3" }, { id: "b", fen: "8/8/8/p7/6KP/1k6/8/8 w - - 1 68" }];

  it("is deterministic for a seed and varies across seeds", () => {
    const a = pickEngineMatchPositions([game], bank, { seed: 7 });
    expect(pickEngineMatchPositions([game], bank, { seed: 7 })).toEqual(a);
    const ids = (s: number) => pickEngineMatchPositions([game], bank, { seed: s }).map((p) => p.id).join();
    expect(new Set([1, 2, 3, 4, 5].map(ids)).size).toBeGreaterThan(1);
  });
  it("uses only the player's own moves, past ply 4, and leads with own games", () => {
    const q = pickEngineMatchPositions([game], bank, { seed: 1 });
    const own = q.filter((p) => p.source === "game");
    expect(own.length).toBeGreaterThan(0);
    for (const p of own) {
      const ply = Number(p.id.split(":")[2]);
      expect(ply).toBeGreaterThan(4);
      expect(ply % 2).toBe(1); // white's moves
      expect(p.lines?.length).toBeGreaterThan(0);
    }
    expect(q[0].source).toBe("game");
    expect(q.some((p) => p.source === "puzzle")).toBe(true);
    expect(q.some((p) => p.source === "opening")).toBe(true);
  });
  it("excludes decided positions, forced recaptures, only moves and plies without stored lines", () => {
    const decided = makeGame("d", SANS, "w", (_i, san) => [{ rank: 1, san, score: 900, pv: [san] }]);
    expect(pickEngineMatchPositions([decided], [], { seed: 1, includeOpenings: false })).toEqual([]);
    const lost = makeGame("l", SANS, "w", (_i, san) => [{ rank: 1, san, score: -900, pv: [san] }]);
    expect(pickEngineMatchPositions([lost], [], { seed: 1, includeOpenings: false })).toEqual([]);
    const none = makeGame("n", SANS, "w", () => undefined);
    expect(pickEngineMatchPositions([none], [], { seed: 1, includeOpenings: false })).toEqual([]);
    // Recapture: 1.e4 d5 2.exd5 Qxd5 3.Nc3 Qxd5? use a real recapture sequence
    const rec = makeGame("r", "e4 d5 exd5 Qxd5 Nc3 Qd8 d4 Nf6 Nf3 Bg4 Be2 e6 O-O Nc6".split(" "), "b", (i, san, fen) => {
      // Black's best at ply 4 (index 3) is the recapture Qxd5; give every black ply stored lines
      return plain(i, san, fen);
    });
    const ids = pickEngineMatchPositions([rec], [], { seed: 1, includeOpenings: false }).map((p) => p.id);
    expect(ids).not.toContain("g:r:4");
    // single legal reply is skipped: a king in check with one escape
    const forced = makeGame("f", "e4 f6 d4 g5 Qh5".split(" "), "b", plain);
    expect(pickEngineMatchPositions([forced], [], { seed: 1, includeOpenings: false })).toEqual([]);
  });
  it("avoids recent ids unless nothing else is left, and never repeats within a queue", () => {
    const all = pickEngineMatchPositions([game], bank, { seed: 3 });
    const ids = all.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const skip = ids.slice(0, 5);
    const q = pickEngineMatchPositions([game], bank, { seed: 3, recent: skip });
    expect(q.map((p) => p.id).filter((i) => skip.includes(i))).toEqual([]);
    const everything = pickEngineMatchPositions([game], bank, { seed: 3, recent: ids, count: 500 });
    expect(everything.length).toBeGreaterThan(0);
  });
  it("falls back to puzzles and openings with no games, and honours includeOpenings=false", () => {
    const q = pickEngineMatchPositions([], bank, { seed: 2 });
    expect(q.every((p) => p.source !== "game")).toBe(true);
    expect(pickEngineMatchPositions([], bank, { seed: 2, includeOpenings: false }).every((p) => p.source === "puzzle")).toBe(true);
  });
  it("caps the queue at count", () => {
    expect(pickEngineMatchPositions([game], bank, { seed: 2, count: 3 })).toHaveLength(3);
  });
  it("addRecent caps and dedupes", () => {
    let r: string[] = [];
    for (let i = 0; i < 400; i++) r = addRecent(r, `x${i % 350}`);
    expect(r.length).toBeLessThanOrEqual(300);
    expect(addRecent(["a", "b"], "a")).toEqual(["b", "a"]);
  });
});

describe("display helpers", () => {
  it("formats evals from the mover's side", () => {
    expect(formatMoverEval({ cp: 35, mate: null }, "w")).toBe("+0.35");
    expect(formatMoverEval({ cp: 35, mate: null }, "b")).toBe("-0.35");
    expect(formatMoverEval({ cp: 0, mate: null }, "w")).toBe("0.00");
    expect(formatMoverEval({ cp: 1000, mate: 3 }, "w")).toBe("#3");
    expect(formatMoverEval({ cp: 1000, mate: 3 }, "b")).toBe("#-3");
  });
  it("progress, flame, headline, percent", () => {
    expect(progressText(2, 3)).toBe("In this line: 2 / 3 plies");
    expect(progressText(5, 3)).toBe("In this line: 3 / 3 plies");
    expect(progressText(1, 1)).toBe("In this line: 1 / 1 ply");
    expect([0, 1, 3, 6].map(flameLevel)).toEqual([0, 1, 2, 3]);
    expect(resultHeadline(false, false)).toBe("Not quite");
    expect(resultHeadline(true, true)).toMatch(/top move/);
    expect(matchPercent(3, 4)).toBe("75%");
    expect(matchPercent(0, 0)).toBe("-");
  });
});

describe("engine-match tab wiring", () => {
  it("coach sees no board until the tab publishes one, and is never help-locked", async () => {
    const { selectCoachContext, coachContextLocked } = await import("./coachContext");
    const inputs = { live: { fen: "x", movesSan: [] }, review: { fen: "x", movesSan: [] }, isFlipped: false, published: {}, openingFor: () => undefined };
    expect(selectCoachContext("engine-match", inputs)).toBeNull();
    const ctx = selectCoachContext("engine-match", { ...inputs, published: { "engine-match": { fen: new Chess().fen(), movesSan: [], orientation: "w" as const, label: "Engine match", threadId: "g:1:7" } } });
    expect(ctx).toMatchObject({ tab: "engine-match", source: "engine-match", label: "Engine match" });
    expect(coachContextLocked(ctx, true)).toBe(false);
  });
  it("the tab is restorable on reload", async () => {
    const { parseLastTab } = await import("./lastTab");
    expect(parseLastTab("engine-match")).toBe("engine-match");
  });
});

describe("follow-up positions are judged without the clarity filter", () => {
  const fen = new Chess().fen();
  const flat = [line("e2e4", "e4", 30), line("d2d4", "d4", 28), line("g1f3", "Nf3", 25)]; // three moves within tolerance
  it("the position would be skipped as a start but accepts every near-best move", async () => {
    expect(hasClearBestMove(flat, { color: "w" })).toBe(false);
    for (const uci of ["e2e4", "d2d4", "g1f3"]) {
      const r = await resolveGuess({ fen, played: { uci }, stored: flat, strict: false, analyze: async () => ({ lines: [], available: false }) });
      expect(r.matched).toBe(true);
    }
  });
  it("vetPosition requires a long enough engine line only when asked", async () => {
    const short = async () => ({ lines: [line("e2e4", "e4", 100), line("d2d4", "d4", 20), line("g1f3", "Nf3", 10)], available: true });
    expect((await vetPosition(fen, short)).status).toBe("clear");
    expect((await vetPosition(fen, short, undefined, { minPlies: 3 })).status).toBe("unclear");
    const long = async () => ({ lines: [{ ...line("e2e4", "e4", 100), pvSan: ["e4", "e5", "Nf3"], pvUci: ["e2e4", "e7e5", "g1f3"] }, line("d2d4", "d4", 20), line("g1f3", "Nf3", 10)], available: true });
    expect((await vetPosition(fen, long, undefined, { minPlies: 3 })).status).toBe("clear");
  });
});

describe("hasClearBestMove", () => {
  const l3 = (a: number, b: number, c: number) => [line("a", "a", a), line("b", "b", b), line("c", "c", c)];
  it("exports the thresholds", () => expect(CLEAR_BEST_MARGIN_CP).toBe(50));
  it("needs the best to beat the third-best by the margin (inclusive)", () => {
    expect(hasClearBestMove(l3(100, 80, 50), { color: "w" })).toBe(true); // 50 exactly
    expect(hasClearBestMove(l3(100, 80, 51), { color: "w" })).toBe(false);
  });
  it("rejects three moves within the tolerance of the best, accepts two", () => {
    expect(hasClearBestMove(l3(100, 90, 88), { color: "w", marginCp: 5 })).toBe(false);
    expect(hasClearBestMove(l3(100, 90, 20), { color: "w" })).toBe(true); // two matches, third far behind
  });
  it("uses the mover's view for Black and clamps mates", () => {
    expect(hasClearBestMove(l3(-100, -60, -20), { color: "b" })).toBe(true);
    expect(hasClearBestMove(l3(100, 90, 85), { color: "b" })).toBe(false);
    expect(hasClearBestMove([line("a", "a", 1000, 1), line("b", "b", 1000, 3), line("c", "c", 900)], { color: "w" })).toBe(true); // two mates match, third is 100 behind
    expect(hasClearBestMove([line("a", "a", 1000, 1), line("b", "b", 1000, 3), line("c", "c", 1000, 5)], { color: "w" })).toBe(false); // three mates
  });
  it("with only two lines uses best vs second conservatively; fewer is never enough", () => {
    expect(hasClearBestMove([line("a", "a", 100), line("b", "b", 50)], { color: "w" })).toBe(true);
    expect(hasClearBestMove([line("a", "a", 100), line("b", "b", 51)], { color: "w" })).toBe(false);
    expect(hasClearBestMove([line("a", "a", 100)], { color: "w" })).toBe(false);
    expect(hasClearBestMove([], { color: "w" })).toBe(false);
  });
});

describe("position filter", () => {
  it("skips own-game positions whose stored lines are not clear", () => {
    const flat = makeGame("flat", SANS, "w", (_i, san, fen) => {
      const alt = new Chess(fen).moves().find((m) => m !== san) ?? san;
      return [{ rank: 1, san, score: 20, pv: [san] }, { rank: 2, san: alt, score: 10, pv: [alt] }];
    });
    expect(pickEngineMatchPositions([flat], [], { seed: 1, includeOpenings: false })).toEqual([]);
    const clear = makeGame("clear", SANS, "w", plain);
    expect(pickEngineMatchPositions([clear], [], { seed: 1, includeOpenings: false }).length).toBeGreaterThan(0);
  });
});

describe("vetPosition", () => {
  const fen = new Chess().fen();
  const stub = (lines: MatchLine[] | null, log: string[] = []): AnalyzeLines => async (f, o) => {
    log.push(`${f}|${o.multipv}`);
    return lines ? { lines, available: true } : { lines: [], available: false };
  };
  it("accepts a clear position, caches the lines and does not search twice", async () => {
    const log: string[] = [];
    const cache = createLineCache();
    const lines = [line("e2e4", "e4", 80), line("d2d4", "d4", 20), line("g1f3", "Nf3", 10)];
    expect((await vetPosition(fen, stub(lines, log), cache)).status).toBe("clear");
    expect((await vetPosition(fen, stub(lines, log), cache)).status).toBe("clear");
    expect(log).toEqual([`${fen}|3`]);
  });
  it("rejects a flat position and reports an unavailable engine without faking lines", async () => {
    const flat = [line("e2e4", "e4", 30), line("d2d4", "d4", 25), line("g1f3", "Nf3", 22)];
    expect((await vetPosition(fen, stub(flat))).status).toBe("unclear");
    expect(await vetPosition(fen, stub(null))).toEqual({ status: "unavailable", lines: [] });
  });
});

describe("displayEvals (equal display)", () => {
  it("raises best to the played eval when search noise rates the guess higher", () => {
    expect(displayEvals(-3, -1)).toEqual({ bestCp: -1, playedCp: -1, alsoBest: true });
    expect(displayEvals(20, 20)).toMatchObject({ alsoBest: true });
  });
  it("keeps best when the guess is worse or unrated", () => {
    expect(displayEvals(20, -40)).toEqual({ bestCp: 20, playedCp: -40, alsoBest: false });
    expect(displayEvals(20, null)).toEqual({ bestCp: 20, playedCp: null, alsoBest: false });
  });
});

describe("miss card data and labels", () => {
  it("side-to-move label follows the position on the board", () => {
    const g = new Chess();
    expect(sideToMoveLabel(g.fen())).toBe("White to move");
    g.move("e4");
    expect(sideToMoveLabel(g.fen())).toBe("Black to move");
    expect(sideToMoveLabel(null)).toBe("Loading…");
  });
  it("formats the engine line as numbered SAN, first six plies", () => {
    expect(formatPv(new Chess().fen(), "e4 e5 Nf3 Nc6 Bb5 a6 Ba4".split(" "))).toBe("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6");
    const g = new Chess();
    g.move("e4");
    expect(formatPv(g.fen(), ["e5", "Nf3"])).toBe("1... e5 2. Nf3");
    expect(formatPv(g.fen(), ["Qh5"])).toBe("");
  });
  it("a miss carries the played move's eval and the engine's lines", async () => {
    const fen = new Chess().fen();
    const top = [{ ...line("e2e4", "e4", 80), pvSan: ["e4", "e5", "Nf3"], pvUci: ["e2e4", "e7e5", "g1f3"] }, line("d2d4", "d4", 20), line("g1f3", "Nf3", 10)];
    const r = await resolveGuess({ fen, played: { uci: "d2d4" }, stored: top, strict: false, analyze: async () => ({ lines: [], available: false }) });
    expect(r).toMatchObject({ matched: false, playedIndex: 1, playedCp: 20, bestCp: 80 });
    expect(r.lines).toHaveLength(3);
    expect(formatPv(fen, r.lines[0].pvSan)).toBe("1. e4 e5 2. Nf3");
  });
  it("side rates show only with ten of each, and the confirmation hides other moves", () => {
    expect(sideRatesText({ ownMatched: 8, ownTotal: 10, oppMatched: 5, oppTotal: 9 })).toBeNull();
    expect(sideRatesText({ ownMatched: 78, ownTotal: 100, oppMatched: 54, oppTotal: 100 })).toBe("Your moves 78% \u00b7 opponent's replies 54%");
    expect(matchConfirmation("Nf3", true, "Nf3")).toBe("Match: Nf3 was the engine's choice");
    expect(matchConfirmation("Nc3", false, "Nf3")).toBe("Match: Nc3 (within 0.15 of the engine's best Nf3)");
  });
  it("the board size constant caps at 640px", () => expect(ENGINE_MATCH_BOARD_SIZE).toContain("640px"));
});
