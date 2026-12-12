import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { buildCalcLineRound, buildEngineMatchRound, describeEngineMatchRound, engineMatchRounds } from "./engineMatchCoach";
import { aiCoachService } from "./aiCoachService";
import { buildCoachSkill, COACH_SKILL_VERSION } from "./coachSkill";
import type { GuessResult, MatchLine } from "./engineMatch";
import { startCalc, playCalcMove, type CalcGrade } from "./calcLine";

const mk = (uci: string, san: string, cp: number, pvSan = [san]): MatchLine => ({ uci, san, cp, mate: null, pvSan, pvUci: [uci] });

// Black to move after 1.e4
const g = new Chess();
g.move("e4");
const fen = g.fen();
const lines = [mk("e7e5", "e5", -30, ["e5", "Nf3", "Nc6"]), mk("c7c5", "c5", -20), mk("e7e6", "e6", -10)];
const result = (over: Partial<GuessResult>): GuessResult => ({
  status: "ok", matched: false, lines, matchIndexes: [0], playedIndex: -1, bestCp: 30, playedCp: null, replyUci: null, searched: false, ...over,
});

describe("engine match coach round", () => {
  it("states the position before the guess, side to move, guess eval, top three and the streak", () => {
    const r = buildEngineMatchRound({ fen, playedSan: "g6", result: result({ playedCp: -5 }), strict: false, streak: 0, goal: 3 });
    expect(r.side).toBe("Black");
    expect(r.fen).toBe(fen);
    expect(r.played).toEqual({ san: "g6", eval: "-0.05", alsoBest: false }); // playedCp is the mover's view
    expect(r.top.map((m) => m.san)).toEqual(["e5", "c5", "e6"]);
    expect(r.top[0]).toMatchObject({ eval: "+0.30", line: "1... e5 2. Nf3 Nc6" });
    const text = describeEngineMatchRound(r);
    expect(text).toContain("Black to move");
    expect(text).toContain(fen);
    expect(text).toContain("guess: g6 (-0.05)");
    expect(text).toContain("Counted as a match: no");
    expect(text).toContain("Streak: 0 of goal 3");
    expect(text).toContain("1. e5 (+0.30) line: 1... e5 2. Nf3 Nc6");
  });
  it("marks a guess that rates above the best as also best, and a listed one by its line eval", () => {
    const hi = buildEngineMatchRound({ fen, playedSan: "Nc6", result: result({ playedCp: 45, matched: true }), strict: false, streak: 1, goal: 3 });
    expect(hi.played.alsoBest).toBe(true);
    const listed = buildEngineMatchRound({ fen, playedSan: "c5", result: result({ playedIndex: 1, playedCp: -20, matched: false }), strict: false, streak: 0, goal: 3 });
    expect(listed.played.eval).toBe("+0.20");
  });
  it("a revealed sequence adds the played line and outcome; a plain round is unchanged", () => {
    const plain = buildEngineMatchRound({ fen, playedSan: "g6", result: result({ playedCp: -5 }), strict: false, streak: 0, goal: 3 });
    expect("sequence" in plain).toBe(false);
    const seq = { startFen: new Chess().fen(), matchedLine: "1. e4", matchedPlies: 1, outcome: "miss" as const };
    const miss = buildEngineMatchRound({ fen, playedSan: "g6", result: result({ playedCp: -5 }), strict: false, streak: 0, goal: 3, sequence: seq });
    const text = describeEngineMatchRound(miss);
    expect(text).toContain("Matched plies: 1. e4 (1)");
    expect(text).toContain("ended with a miss");
    expect(text).toContain(fen);
    expect(text).toContain("1. e5 (+0.30)");
    const stop = buildEngineMatchRound({ fen, playedSan: "e4", result: result({ matched: true }), strict: false, streak: 1, goal: 3, sequence: { ...seq, outcome: "stop" } });
    expect(stop.played.eval).toBe("matched");
    expect(describeEngineMatchRound(stop)).toContain("the student stopped");
  });
  it("the registry only holds a round after publish and clears on cleanup", () => {
    expect(engineMatchRounds.current()).toBeNull();
    const r = buildEngineMatchRound({ fen, playedSan: "g6", result: result({}), strict: true, streak: 0, goal: 3 });
    const clear = engineMatchRounds.publish(r);
    expect(engineMatchRounds.current()).toBe(r);
    clear();
    expect(engineMatchRounds.current()).toBeNull();
  });
  it("reaches the prompt only for the engine-match board with the same position", () => {
    const r = buildEngineMatchRound({ fen, playedSan: "g6", result: result({ playedCp: -5 }), strict: false, streak: 0, goal: 3 });
    const board = { tab: "engine-match" as const, fen, movesSan: [], orientation: "b" as const, source: "engine-match" as const };
    const engine = { status: "unavailable" as const };
    const withRound = aiCoachService.generateSystemPrompt({ board, engine, engineMatch: r });
    expect(withRound).toContain("Engine match round");
    expect(withRound).toContain("Compare the student's guess with the engine's choice");
    expect(withRound).not.toContain("do not state evaluations"); // engine data is present
    expect(aiCoachService.generateSystemPrompt({ board, engine })).not.toContain("Engine match round");
    expect(aiCoachService.generateSystemPrompt({ board: { ...board, fen: new Chess().fen() }, engine, engineMatch: r })).not.toContain("Engine match round");
  });
  it("suggests a comparison prompt", () => {
    const r = buildEngineMatchRound({ fen, playedSan: "g6", result: result({}), strict: false, streak: 0, goal: 3 });
    const board = { tab: "engine-match" as const, fen, movesSan: [], orientation: "b" as const, source: "engine-match" as const };
    expect(aiCoachService.getSuggestedPrompts({ board, engineMatch: r })[0]).toBe("Why was the engine's e5 better than my g6?");
  });
  it("the skill has an engine-match section and a bumped version", () => {
    expect(COACH_SKILL_VERSION).toBeGreaterThanOrEqual(5);
    const t = buildCoachSkill({ mode: "engine-match", hasGameSummary: false, hasProfile: false });
    expect(t).toContain("Engine-match context");
    expect(t).toContain("using only those supplied evals and lines");
    expect(buildCoachSkill({ mode: "puzzle", hasGameSummary: false, hasProfile: false })).not.toContain("Engine-match context");
  });
  describe("calculation rounds", () => {
    const start = new Chess().fen();
    const state = ["e2e4", "e7e5", "a2a3"].reduce((st, u) => playCalcMove(st, { from: u.slice(0, 2), to: u.slice(2, 4) })!, startCalc(start, 3));
    const afterE4E5 = state.plies[2].fen;
    const startLines = [mk("e2e4", "e4", 40, ["e4", "e5", "Nf3"]), mk("d2d4", "d4", 35), mk("g1f3", "Nf3", -50)];
    const divResult: GuessResult = { status: "ok", matched: false, lines: [mk("g1f3", "Nf3", 30, ["Nf3", "Nc6", "Bb5"]), mk("f1c4", "Bc4", 25)], matchIndexes: [0, 1], playedIndex: -1, bestCp: 30, playedCp: -20, replyUci: null, searched: true };
    const grade = (over: Partial<CalcGrade> = {}): CalcGrade => ({
      status: "ok", len: 3, played: 3, plies: [], run: 2, graded: 3, divergence: { ply: 3, own: true, fen: afterE4E5, san: "a3", result: divResult },
      engineSans: ["e4", "e5", "Nf3"], sharedPlies: 2, own: { matched: 1, total: 2 }, opp: { matched: 1, total: 1 }, ...over,
    });
    it("describes the line, the graded plies, the divergence, the engine's top moves and line", () => {
      const r = buildCalcLineRound({ state, grade: grade(), startLines, strict: false, goal: 3 })!;
      expect(r.fen).toBe(afterE4E5);
      expect(r.calcLine).toMatchObject({ len: 3, yourLine: "1. e4 e5 2. a3", run: 2, played: 3, divergencePly: 3, divergenceBy: "student", engineLine: "1. e4 e5 2. Nf3" });
      const text = describeEngineMatchRound(r);
      expect(text).toContain("calculation round");
      expect(text).toContain("1. e4 e5 2. a3");
      expect(text).toContain("Unbroken run of plies matching the engine from ply 1: 2 of 3");
      expect(text).toContain("ply 3 (the student's own move)");
      expect(text).toContain("1. Nf3 (+0.30)");
      expect(text).toContain("The engine's line: 1. e4 e5 2. Nf3");
    });
    it("an all-matched line uses the start position and its top moves; the opponent's reply is named as such", () => {
      const all = buildCalcLineRound({ state, grade: grade({ run: 3, graded: 3, divergence: null, sharedPlies: 0 }), startLines, strict: true, goal: 3 })!;
      expect(all.fen).toBe(start);
      expect(describeEngineMatchRound(all)).toContain("Every ply matched the engine (strict: top move only)");
      expect(all.top[0].san).toBe("e4");
      const opp = buildCalcLineRound({ state, grade: grade({ divergence: { ply: 2, own: false, fen: state.plies[1].fen, san: "e5", result: divResult } }), startLines, strict: false, goal: 3 })!;
      expect(describeEngineMatchRound(opp)).toContain("(the opponent's reply)");
    });
    it("builds nothing when the engine could not judge the line, and the registry is empty until it is published", () => {
      expect(engineMatchRounds.current()).toBeNull(); // nothing while the user is still calculating
      expect(buildCalcLineRound({ state, grade: grade({ status: "engine_unavailable", graded: 0, run: 0, divergence: null }), startLines, strict: false, goal: 3 })).toBeNull();
      expect(buildCalcLineRound({ state, grade: grade({ divergence: null }), startLines: [], strict: false, goal: 3 })).toBeNull();
      const clear = engineMatchRounds.publish(buildCalcLineRound({ state, grade: grade(), startLines, strict: false, goal: 3 })!);
      expect(engineMatchRounds.current()?.calcLine?.run).toBe(2);
      clear();
      expect(engineMatchRounds.current()).toBeNull();
    });
    it("suggests the calculation prompt only for a diverged line, and old rounds are unchanged", () => {
      const board = { tab: "engine-match" as const, fen: afterE4E5, movesSan: [], orientation: "w" as const, source: "engine-match" as const };
      const r = buildCalcLineRound({ state, grade: grade(), startLines, strict: false, goal: 3 })!;
      expect(aiCoachService.getSuggestedPrompts({ board, engineMatch: r })[0]).toBe("Where did my calculation go wrong?");
      const clean = buildCalcLineRound({ state, grade: grade({ divergence: null, run: 3 }), startLines, strict: false, goal: 3 })!;
      expect(aiCoachService.getSuggestedPrompts({ board, engineMatch: clean })[0]).not.toBe("Where did my calculation go wrong?");
      expect("calcLine" in buildEngineMatchRound({ fen, playedSan: "g6", result: result({}), strict: false, streak: 0, goal: 3 })).toBe(false);
    });
    it("the skill is at version 10 and mentions calculation rounds", () => {
      expect(COACH_SKILL_VERSION).toBe(10);
      expect(buildCoachSkill({ mode: "engine-match", hasGameSummary: false, hasProfile: false })).toContain("calculation round");
    });
  });
});
