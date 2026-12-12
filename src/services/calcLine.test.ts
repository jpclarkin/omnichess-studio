import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import {
  calcHeadline, calcMissNote, calcStatusText, clampCalcLen, defaultCalcStats, gradeCalcLine, isCalcComplete, parseCalcStats, playCalcMove, plyLabels, recordCalcLine,
  startCalc, suggestedCalcGoal, takeBackCalc, type CalcLen, type CalcState,
} from "./calcLine";
import { createLineCache, type AnalyzeLines, type MatchLine } from "./engineMatch";

const mk = (uci: string, san: string, cp: number, pvSan = [san]): MatchLine => ({ uci, san, cp, mate: null, pvSan, pvUci: [uci] });
const START = new Chess().fen();
const after = (...sans: string[]) => {
  const g = new Chess();
  for (const s of sans) g.move(s);
  return g.fen();
};
const mv = (s: CalcState, from: string, to: string) => {
  const n = playCalcMove(s, { from, to });
  if (!n) throw new Error(`illegal ${from}${to}`);
  return n;
};
/** A scripted engine: lines by FEN (White POV cp), counting searches. */
const scripted = (table: Record<string, MatchLine[]>) => {
  const calls: string[] = [];
  const analyze: AnalyzeLines = async (fen) => {
    calls.push(fen);
    const lines = table[fen];
    return lines ? { lines, available: true } : { lines: [], available: false };
  };
  return { analyze, calls };
};
const TABLE = {
  [START]: [mk("e2e4", "e4", 40, ["e4", "e5", "Nf3", "Nc6"]), mk("d2d4", "d4", 35), mk("g1f3", "Nf3", -50)],
  [after("e4")]: [mk("e7e5", "e5", 30, ["e5", "Nf3", "Nc6"]), mk("c7c5", "c5", 35), mk("a7a6", "a6", 150)],
  [after("e4", "e5")]: [mk("g1f3", "Nf3", 30, ["Nf3", "Nc6"]), mk("f1c4", "Bc4", 25), mk("a2a3", "a3", -80)],
};

describe("calc line state machine", () => {
  it("alternates the sides, records the user's own moves, and stops at the length (cap)", () => {
    let s = startCalc(START, 3);
    expect(calcStatusText(s)).toBe("Ply 1 of 3 · White to move");
    s = mv(s, "e2", "e4");
    expect(calcStatusText(s)).toBe("Ply 2 of 3 · Black to move");
    s = mv(s, "e7", "e5");
    s = mv(s, "g1", "f3");
    expect(s.plies.map((p) => [p.san, p.side])).toEqual([["e4", "w"], ["e5", "b"], ["Nf3", "w"]]);
    expect(isCalcComplete(s)).toBe(true);
    expect(calcStatusText(s)).toBe("3 of 3 plies entered");
    expect(playCalcMove(s, { from: "b8", to: "c6" })).toBeNull();
  });
  it("rejects an illegal move without changing the state", () => {
    const s = startCalc(START, 3);
    expect(playCalcMove(s, { from: "e2", to: "e5" })).toBeNull();
    expect(playCalcMove(s, { from: "e7", to: "e5" })).toBeNull(); // not White's piece
  });
  it("take back removes the last ply, restores the position, and is a no-op at the start", () => {
    let s = startCalc(START, 3);
    expect(takeBackCalc(s)).toBe(s);
    s = mv(mv(s, "e2", "e4"), "e7", "e5");
    const back = takeBackCalc(s);
    expect(back.plies).toHaveLength(1);
    expect(back.fen).toBe(after("e4"));
    expect(calcStatusText(back)).toBe("Ply 2 of 3 · Black to move");
    expect(takeBackCalc(takeBackCalc(back)).fen).toBe(START);
  });
  it("a game that ends early completes the line with fewer plies", () => {
    const fen = after("f3", "e5", "g4");
    let s = startCalc(fen, 5);
    s = mv(s, "d8", "h4");
    expect(new Chess(s.fen).isCheckmate()).toBe(true);
    expect(isCalcComplete(s)).toBe(true);
    expect(calcStatusText(s)).toBe("1 of 5 plies entered (the game ends here)");
    expect(playCalcMove(s, { from: "a2", to: "a3" })).toBeNull();
  });
  it("labels plies with move numbers from any start", () => {
    expect(plyLabels(after("e4"), ["e5", "Nf3"]).map((p) => p.label)).toEqual(["1... e5", "2. Nf3"]);
  });
  it("only 3, 5 and 7 are valid lengths", () => {
    expect([3, 5, 7, 4, "7", null].map(clampCalcLen)).toEqual([3, 5, 7, 5, 5, 5]);
  });
});

const play = (len: CalcLen, ...moves: [string, string][]) => moves.reduce((s, [a, b]) => mv(s, a, b), startCalc(START, len));

describe("grading a submitted line", () => {
  it("every ply matched: unbroken run equals the plies, no divergence, the engine line comes from the start search", async () => {
    const e = scripted(TABLE);
    const cache = createLineCache();
    cache.set(START, TABLE[START]);
    const g = await gradeCalcLine({ state: play(3, ["e2", "e4"], ["e7", "e5"], ["g1", "f3"]), strict: false, analyze: e.analyze, cache });
    expect(g).toMatchObject({ status: "ok", run: 3, graded: 3, divergence: null, sharedPlies: 0 });
    expect(g.plies.every((p) => p.graded && p.matched)).toBe(true);
    expect(g.engineSans).toEqual(["e4", "e5", "Nf3"]);
    expect(g.own).toEqual({ matched: 2, total: 2 });
    expect(g.opp).toEqual({ matched: 1, total: 1 });
    expect(calcHeadline(g)).toBe("Calculated 3 of 3 plies · every ply matched");
    expect(calcMissNote(g)).toBeNull();
    expect(e.calls).toEqual([after("e4"), after("e4", "e5")]); // the start position was cached by vetting
  });
  it("divergence at ply 1: nothing else is graded or searched", async () => {
    const e = scripted(TABLE);
    const g = await gradeCalcLine({ state: play(3, ["a2", "a3"], ["e7", "e5"], ["g1", "f3"]), strict: false, analyze: e.analyze, cache: createLineCache() });
    expect(g).toMatchObject({ status: "ok", run: 0, graded: 1 });
    expect(g.divergence).toMatchObject({ ply: 1, own: true, san: "a3", fen: START });
    expect(g.plies.map((p) => [p.graded, p.matched])).toEqual([[true, false], [false, false], [false, false]]);
    expect(g.engineSans).toEqual(["e4", "e5", "Nf3", "Nc6"].slice(0, 3));
    // only the start position and the position after the missed move (for "your move's eval") are searched; plies 2 and 3 never are
    expect(e.calls).toEqual([START, after("a3")]);
    expect(calcHeadline(g)).toBe("Calculated 0 of 3 plies · first divergence at ply 1 (your move)");
    expect(calcMissNote(g)).toBe("You missed the best first move.");
  });
  it("divergence in the middle: counts the run before it, skips the rest, and shares the matched plies with the engine row", async () => {
    const e = scripted(TABLE);
    const g = await gradeCalcLine({ state: play(5, ["e2", "e4"], ["e7", "e5"], ["a2", "a3"], ["b8", "c6"], ["g1", "f3"]), strict: false, analyze: e.analyze, cache: createLineCache() });
    expect(g.run).toBe(2);
    expect(g.graded).toBe(3);
    expect(g.divergence).toMatchObject({ ply: 3, own: true, san: "a3", fen: after("e4", "e5") });
    expect(g.plies.map((p) => [p.graded, p.matched])).toEqual([[true, true], [true, true], [true, false], [false, false], [false, false]]);
    expect(g.sharedPlies).toBe(2);
    expect(g.engineSans).toEqual(["e4", "e5", "Nf3", "Nc6"]);
    expect(g.own).toEqual({ matched: 1, total: 2 });
    expect(g.opp).toEqual({ matched: 1, total: 1 });
    expect(e.calls).toHaveLength(3); // start, after e4, after e4 e5; plies 4 and 5 never searched
    expect(calcHeadline(g)).toBe("Calculated 2 of 5 plies · first divergence at ply 3 (your move)");
    expect(calcMissNote(g)).toContain("missed your own best continuation");
  });
  it("a missed opponent reply is reported as the opponent's ply", async () => {
    const e = scripted(TABLE);
    const g = await gradeCalcLine({ state: play(3, ["e2", "e4"], ["a7", "a6"], ["g1", "f3"]), strict: false, analyze: e.analyze, cache: createLineCache() });
    expect(g.divergence).toMatchObject({ ply: 2, own: false });
    expect(calcHeadline(g)).toContain("(opponent's reply)");
    expect(calcMissNote(g)).toContain("missed the opponent's best reply");
    expect(g.opp).toEqual({ matched: 0, total: 1 });
  });
  it("strict mode accepts only the engine's first choice; the default tolerance accepts a near-best move", async () => {
    const lenient = await gradeCalcLine({ state: play(3, ["d2", "d4"]), strict: false, analyze: scripted(TABLE).analyze, cache: createLineCache() });
    expect(lenient.run).toBe(1); // d4 is 5 cp below e4
    const strict = await gradeCalcLine({ state: play(3, ["d2", "d4"]), strict: true, analyze: scripted(TABLE).analyze, cache: createLineCache() });
    expect(strict.run).toBe(0);
    expect(strict.divergence?.ply).toBe(1);
  });
  it("a line cut short by the end of the game grades the plies that exist", async () => {
    const fen = after("f3", "e5", "g4");
    const table = { [fen]: [mk("d8h4", "Qh4#", -1000, ["Qh4#"]), mk("a7a6", "a6", 0), mk("b8c6", "Nc6", 0)] };
    const g = await gradeCalcLine({ state: mv(startCalc(fen, 5), "d8", "h4"), strict: false, analyze: scripted(table).analyze, cache: createLineCache() });
    expect(g).toMatchObject({ status: "ok", len: 5, played: 1, run: 1, divergence: null });
    expect(calcHeadline(g)).toBe("Calculated 1 of 1 ply · every ply matched");
  });
  it("reports the engine as unavailable and grades nothing", async () => {
    const g = await gradeCalcLine({ state: play(3, ["e2", "e4"]), strict: false, analyze: scripted({}).analyze, cache: createLineCache() });
    expect(g).toMatchObject({ status: "engine_unavailable", run: 0, graded: 0, divergence: null });
    const rec = recordCalcLine(defaultCalcStats(), g);
    expect(rec.stats.totalLines).toBe(0);
    expect(rec.goalReached).toBe(false);
  });
  it("reports progress before each judged ply", async () => {
    const seen: [number, number][] = [];
    await gradeCalcLine({ state: play(3, ["e2", "e4"], ["e7", "e5"], ["g1", "f3"]), strict: false, analyze: scripted(TABLE).analyze, cache: createLineCache(), onProgress: (k, n) => seen.push([k, n]) });
    expect(seen).toEqual([[1, 3], [2, 3], [3, 3]]);
  });
});

describe("calc line stats", () => {
  const grade = async (state: CalcState) => gradeCalcLine({ state, strict: false, analyze: scripted(TABLE).analyze, cache: createLineCache() });
  const now = new Date(2026, 5, 1, 12);
  it("records the unbroken run, per-length counts, side counters and the best", async () => {
    let s = defaultCalcStats(now);
    const mid = await grade(play(5, ["e2", "e4"], ["e7", "e5"], ["a2", "a3"], ["b8", "c6"], ["g1", "f3"]));
    s = recordCalcLine(s, mid, now).stats;
    expect(s).toMatchObject({ best: 2, totalLines: 1, totalPlies: 2, todayLines: 1, ownMatched: 1, ownTotal: 2, oppMatched: 1, oppTotal: 1 });
    expect(s.byLen["5"]).toEqual({ lines: 1, clean: 0, matchedPlies: 2 });
    const clean = await grade(play(3, ["e2", "e4"], ["e7", "e5"], ["g1", "f3"]));
    s = recordCalcLine(s, clean, now).stats;
    expect(s.best).toBe(3);
    expect(s.byLen["3"]).toEqual({ lines: 1, clean: 1, matchedPlies: 3 });
    const worse = await grade(play(3, ["a2", "a3"]));
    s = recordCalcLine(s, worse, now).stats;
    expect(s.best).toBe(3); // best keeps the longest
    expect(s.totalLines).toBe(3);
  });
  it("the goal fires once per submitted line when the run reaches it, never below it", async () => {
    const s = defaultCalcStats(now); // goal 3
    const clean = await grade(play(3, ["e2", "e4"], ["e7", "e5"], ["g1", "f3"]));
    const r1 = recordCalcLine(s, clean, now);
    expect(r1.goalReached).toBe(true);
    expect(r1.stats.todayGoals).toBe(1);
    const short = await grade(play(5, ["e2", "e4"], ["e7", "e5"], ["a2", "a3"], ["b8", "c6"], ["g1", "f3"]));
    const r2 = recordCalcLine(r1.stats, short, now);
    expect(r2.goalReached).toBe(false);
    expect(r2.stats.todayGoals).toBe(1);
    expect(recordCalcLine({ ...s, goal: 2 }, short, now).goalReached).toBe(true);
    expect(suggestedCalcGoal(3)).toBe(4);
    expect(suggestedCalcGoal(7)).toBeNull();
  });
  it("parses defensively and a new day resets the daily counts", () => {
    expect(parseCalcStats("not json", now)).toEqual(defaultCalcStats(now));
    expect(parseCalcStats('[1,2]', now)).toEqual(defaultCalcStats(now));
    expect(parseCalcStats(null, now)).toEqual(defaultCalcStats(now));
    const p = parseCalcStats(JSON.stringify({ goal: 99, strict: "yes", best: 50, dayKey: "2026-06-01", todayLines: 4, ownMatched: 9, ownTotal: 3, byLen: { "3": { lines: -2, clean: 5 }, "5": { lines: 2, clean: 5, matchedPlies: 7 }, "9": { lines: 1 } } }), now);
    expect(p.goal).toBe(7);
    expect(p.strict).toBe(false);
    expect(p.best).toBe(7);
    expect(p.todayLines).toBe(4);
    expect(p.ownMatched).toBe(3); // never above the total
    expect(p.byLen["3"]).toEqual({ lines: 0, clean: 0, matchedPlies: 0 });
    expect(p.byLen["5"]).toEqual({ lines: 2, clean: 2, matchedPlies: 7 });
    const old = parseCalcStats(JSON.stringify({ dayKey: "2026-05-31", todayLines: 4, todayGoals: 2, totalLines: 10 }), now);
    expect(old).toMatchObject({ dayKey: "2026-06-01", todayLines: 0, todayGoals: 0, totalLines: 10 });
  });
  it("does not touch the step-by-step stats key", async () => {
    const { CALC_STATS_KEY } = await import("./calcLine");
    const { STATS_KEY } = await import("./engineMatch");
    expect(CALC_STATS_KEY).not.toBe(STATS_KEY);
    expect(CALC_STATS_KEY).toBe("omnichess_calc_line_v1");
  });
});

describe("match mode default", () => {
  it("Calculate the line is the default sub-mode; only 'step' selects Step by step", async () => {
    const { parseMatchMode } = await import("./engineTrainerMode");
    expect([parseMatchMode(null), parseMatchMode("calc"), parseMatchMode("junk"), parseMatchMode("step")]).toEqual(["calc", "calc", "calc", "step"]);
  });
});
