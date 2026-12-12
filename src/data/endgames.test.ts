import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { ENDGAMES, ENDGAME_CATEGORIES } from "./endgames";

describe("endgame data", () => {
  it("has unique ids and 15+ positions", () => {
    expect(new Set(ENDGAMES.map((e) => e.id)).size).toBe(ENDGAMES.length);
    expect(ENDGAMES.length).toBeGreaterThanOrEqual(15);
  });
  it("every category is non-empty and every position uses a known category", () => {
    for (const c of ENDGAME_CATEGORIES) expect(ENDGAMES.some((e) => e.category === c)).toBe(true);
    for (const e of ENDGAMES) expect(ENDGAME_CATEGORIES).toContain(e.category);
  });
  it("FENs are legal, and the user is on move unless engineMovesFirst is set", () => {
    for (const e of ENDGAMES) {
      const g = new Chess(e.fen);
      expect(g.isGameOver(), e.id).toBe(false);
      if (!e.engineMovesFirst) expect(g.turn() === "w" ? "white" : "black", e.id).toBe(e.userColor);
    }
  });
  it("first key move is legal and goal matches expectedResult", () => {
    for (const e of ENDGAMES) {
      expect(e.keyMoves.length, e.id).toBeGreaterThan(0);
      if (!e.engineMovesFirst) expect(() => new Chess(e.fen).move(e.keyMoves[0]), e.id).not.toThrow();
      expect(e.expectedResult, e.id).toBe(e.goal);
      expect(e.idea.length, e.id).toBeGreaterThan(40);
    }
  });
});
