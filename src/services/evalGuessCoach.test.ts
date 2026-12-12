import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { buildEvalGuessRound, describeEvalGuessRound, evalGuessRounds } from "./evalGuessCoach";
import { aiCoachService } from "./aiCoachService";
import { buildCoachSkill, COACH_SKILL_VERSION } from "./coachSkill";
import type { EvalTruth } from "./evalGuess";

const g = new Chess();
g.move("e4");
const fen = g.fen();
const truth: EvalTruth = { cp: -30, mate: null, band: 0, bestSan: "e5", bestUci: "e7e5", pvSan: ["e5", "Nf3", "Nc6"], pvUci: [], checkCp: -25, depth: 14 };

describe("eval guess coach round", () => {
  it("builds and describes the round from numbers only", () => {
    const r = buildEvalGuessRound({ fen, mode: "quick", guessedBand: 2, truth, result: "off" });
    expect(r).toMatchObject({ side: "Black", guess: "White clear edge", eval: "-0.3", evalBand: "Equal", bestSan: "e5", material: 0, result: "off" });
    expect(r.line).toBe("1... e5 2. Nf3 Nc6");
    const t = describeEvalGuessRound(r);
    expect(t).toContain(fen);
    expect(t).toContain("Material count: level");
    expect(t).toContain("White's point of view");
  });
  it("shows precise guesses in pawns", () => {
    expect(buildEvalGuessRound({ fen, mode: "precise", guessedBand: 3, guessPawns: 2.5, truth, result: "miss" }).guess).toBe("+2.5 pawns");
  });
  it("publishes nothing until the answer, then clears on cleanup", () => {
    expect(evalGuessRounds.current()).toBeNull();
    const r = buildEvalGuessRound({ fen, mode: "quick", guessedBand: 0, truth, result: "correct" });
    const clear = evalGuessRounds.publish(r);
    expect(evalGuessRounds.current()).toBe(r);
    clear();
    expect(evalGuessRounds.current()).toBeNull();
  });
  it("reaches the prompt only for the matching engine-match board, and adds the suggested prompt", () => {
    const r = buildEvalGuessRound({ fen, mode: "quick", guessedBand: 0, truth, result: "correct" });
    const board = { tab: "engine-match" as const, fen, movesSan: [], orientation: "w" as const, source: "engine-match" as const };
    const engine = { status: "unavailable" as const };
    expect(aiCoachService.generateSystemPrompt({ board, engine, evalGuess: r })).toContain("Eval guess round");
    expect(aiCoachService.generateSystemPrompt({ board, engine })).not.toContain("Eval guess round");
    expect(aiCoachService.generateSystemPrompt({ board: { ...board, fen: new Chess().fen() }, engine, evalGuess: r })).not.toContain("Eval guess round");
    expect(aiCoachService.getSuggestedPrompts({ board, evalGuess: r })).toContain("Why is this position evaluated that way?");
    expect(aiCoachService.getSuggestedPrompts({ board })).not.toContain("Why is this position evaluated that way?");
  });
  it("the skill mentions eval-guess and the version was bumped", () => {
    expect(COACH_SKILL_VERSION).toBeGreaterThanOrEqual(7);
    expect(buildCoachSkill({ mode: "engine-match", hasGameSummary: false, hasProfile: false })).toContain("Eval-guess context");
  });
});
