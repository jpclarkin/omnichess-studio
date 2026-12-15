import { describe, expect, it } from "vitest";
import { computeInsights, MISTAKE_LABELS } from "./insights";
import { dropText, entryLabel, evalText, mistakesInGame, reviewEntryReason, whyHint, type ReviewGame } from "./reviewMistakes";
import type { AnalyzedMove, GameAnalysisReport, MoveGrade } from "../types/chess";
import type { GameRecord } from "./gameStore";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function move(p: Partial<AnalyzedMove>): AnalyzedMove {
  return {
    ply: 1, moveNumber: 1, san: "a3", uci: "a2a3", from: "a2", to: "a3", color: "w", fenBefore: START, fenAfter: START,
    evalBefore: 50, evalAfter: -150, grade: "blunder", bestMoveSan: "e4", bestMoveUci: "e2e4", explanation: "",
    phase: "middlegame", scoreBefore: { cp: 50, mate: null }, scoreAfter: { cp: -150, mate: null }, winDrop: 0.2, accuracy: 30,
    bestLineSan: ["e4", "e5"], clock: 42, ...p,
  };
}

function record(moves: AnalyzedMove[], playerColor: "w" | "b" = "w", id = "lichess:g1"): GameRecord {
  const z = { brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 };
  const report: GameAnalysisReport = { whiteAccuracy: 70, blackAccuracy: 80, totalMoves: moves.length, moves, coachOverview: "", blunderPuzzles: [], gradeCounts: { w: { ...z }, b: { ...z } } };
  return {
    id, platform: "lichess", url: "u", endTime: 1_700_000_000_000, timeClass: "blitz", initialSeconds: 300, rated: true,
    white: { name: "me", rating: 1500 }, black: { name: "opp", rating: 1500 }, playerColor, outcome: "loss", termination: "resign",
    eco: "C50", openingName: "Italian Game", pgn: "", analysis: report,
  };
}

const sample = (): AnalyzedMove[] => [
  move({ ply: 5, moveNumber: 3 }),
  move({ ply: 2, moveNumber: 1, color: "b", grade: "blunder" }), // opponent's
  move({ ply: 1, moveNumber: 1, grade: "mistake" }),
  move({ ply: 3, moveNumber: 2, grade: "inaccuracy" }), // not a drill mistake
  move({ ply: 7, moveNumber: 4, grade: "good" }),
  move({ ply: 9, moveNumber: 5, grade: "missed_win", san: "Nf3", uci: "g1f3", bestMoveSan: "e4", bestMoveUci: "e2e4" }),
  move({ ply: 11, moveNumber: 6, grade: "blunder", san: "e4", uci: "e2e4", bestMoveSan: "e4", bestMoveUci: "e2e4" }), // played the engine's top move
];

describe("mistakesInGame", () => {
  it("keeps only the user's mistake/blunder/missed_win moves, in ply order, minus played-best", () => {
    const got = mistakesInGame(record(sample()));
    expect(got.map((m) => m.ply)).toEqual([1, 5, 9]);
    expect(got.map((m) => m.grade)).toEqual(["mistake", "blunder", "missed_win"]);
  });
  it("works for Black", () => {
    const got = mistakesInGame(record(sample(), "b"));
    expect(got.map((m) => m.ply)).toEqual([2]);
  });
  it("matches Insights.mistakes ids and fields exactly (drill parity)", () => {
    for (const color of ["w", "b"] as const) {
      const rec = record(sample(), color);
      const mine = mistakesInGame(rec);
      const ins = computeInsights([rec]).mistakes;
      expect(mine.map((m) => m.id)).toEqual(ins.map((m) => m.id).sort((a, b) => Number(a.split("#")[1]) - Number(b.split("#")[1])));
      for (const m of mine) {
        const d = ins.find((x) => x.id === m.id)!;
        const { evalBefore, evalAfter, clockLeft, ...shared } = m;
        expect([evalBefore, evalAfter, clockLeft].length).toBe(3);
        expect(shared).toEqual(d);
      }
    }
    expect(mistakesInGame(record(sample()))[0].id).toBe("lichess:g1#1");
  });
  it("carries what the walkthrough shows", () => {
    const m = mistakesInGame(record(sample()))[0];
    expect(m).toMatchObject({ fen: START, playedSan: "a3", bestSan: "e4", phase: "middlegame", clockLeft: 42, evalBefore: 50, evalAfter: -150 });
    expect(MISTAKE_LABELS[m.type]).toBeTruthy();
  });
  it("is empty for an unanalyzed game or one without mistakes", () => {
    const rec = record([move({ grade: "good" })]);
    expect(mistakesInGame(rec)).toEqual([]);
    expect(mistakesInGame({ ...rec, analysis: null } as ReviewGame)).toEqual([]);
  });
  it("every grade of the list is one of the three", () => {
    const grades: MoveGrade[] = ["mistake", "blunder", "missed_win"];
    expect(mistakesInGame(record(sample())).every((m) => grades.includes(m.grade))).toBe(true);
  });
});

describe("entry state and texts", () => {
  it("explains why the button is off, in priority order", () => {
    expect(reviewEntryReason({ hasGame: true, analyzed: true, count: 3, locked: false })).toBeNull();
    expect(reviewEntryReason({ hasGame: true, analyzed: true, count: 0, locked: false })).toBe("No mistakes to review in this game");
    expect(reviewEntryReason({ hasGame: true, analyzed: false, count: 0, locked: false })).toMatch(/isn't analyzed/);
    expect(reviewEntryReason({ hasGame: false, analyzed: false, count: 0, locked: false })).toMatch(/My games/);
    expect(reviewEntryReason({ hasGame: true, analyzed: true, count: 3, locked: true })).toMatch(/game ends/);
  });
  it("formats", () => {
    expect(entryLabel(5)).toBe("Review my mistakes (5)");
    expect(dropText(0.236)).toBe("-24% win chance");
    expect(evalText(120)).toBe("+1.2");
    expect(evalText(-80)).toBe("-0.8");
    expect(evalText(-9990)).toBe("mate for Black");
  });
  it("has a hint for every mistake type", () => {
    for (const t of Object.keys(MISTAKE_LABELS)) expect(whyHint(t as keyof typeof MISTAKE_LABELS).length).toBeGreaterThan(10);
  });
});
