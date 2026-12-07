import { describe, it, expect } from "vitest";
import { displayGrade } from "../engine/gradeDisplay";
import type { MoveGrade } from "../types/chess";

const base = (over: Partial<Parameters<typeof displayGrade>[0]> & { grade: MoveGrade }) => ({
  san: "e3",
  uci: "e2e3",
  bestMoveUci: "e2e3",
  bestMoveSan: "e3",
  topLines: [{ rank: 1, san: "e3", uci: "e2e3", score: 27, pv: ["e3"] }],
  ...over,
});

describe("displayGrade", () => {
  it("keeps Best when the played move is the engine's top move", () => {
    expect(displayGrade(base({ grade: "best" }))).toBe("best");
  });
  it("shows Excellent when stored best but the engine preferred another move", () => {
    expect(
      displayGrade(base({ grade: "best", bestMoveUci: "c2c4", bestMoveSan: "c4", topLines: [{ rank: 1, san: "c4", uci: "c4", score: 27, pv: ["c4"] }] })),
    ).toBe("excellent");
  });
  it("falls back to SAN when UCI is missing (ignoring check marks)", () => {
    expect(displayGrade(base({ grade: "best", uci: undefined, bestMoveUci: undefined, san: "Qh5+", bestMoveSan: "Qh5" }))).toBe("best");
    expect(displayGrade(base({ grade: "best", uci: undefined, bestMoveUci: undefined, bestMoveSan: "c4" }))).toBe("excellent");
  });
  it("keeps the stored grade when the engine's top move is unknown", () => {
    expect(displayGrade({ grade: "best", san: "e3", topLines: [] })).toBe("best");
  });
  it("never relabels a mistake or other non-best grade", () => {
    for (const g of ["brilliant", "great", "good", "inaccuracy", "mistake", "blunder", "missed_win"] as MoveGrade[]) {
      expect(displayGrade(base({ grade: g, bestMoveUci: "c2c4", bestMoveSan: "c4" }))).toBe(g);
    }
  });
});
