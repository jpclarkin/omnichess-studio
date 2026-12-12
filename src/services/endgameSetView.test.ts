import { describe, expect, it } from "vitest";
import { ENDGAMES } from "../data/endgames";
import { lineSegments, shownKeyMoves } from "./endgameSetView";
import { makeVariant, symmetryVariants } from "./endgameVariants";

describe("lineSegments", () => {
  it("numbers the moves and marks the user's own (Black starts: 1... then 2.)", () => {
    const e = ENDGAMES.find((x) => x.id === "opposition-draw")!;
    const seg = lineSegments(e.fen, e.line, e.userColor);
    expect(seg.slice(0, 4).map((m) => [m.number, m.san, m.mine])).toEqual([
      ["1...", "Ke7", true],
      ["2.", "Kd4", false],
      [null, "Kd6", true],
      ["3.", "e5+", false],
    ]);
    expect(seg.filter((m) => m.mine).map((m) => m.san)).toEqual(e.keyMoves);
  });

  it("White first: numbers before White's moves only", () => {
    const e = ENDGAMES.find((x) => x.id === "sq-win")!;
    const seg = lineSegments(e.fen, e.line, "white");
    expect(seg.slice(0, 3).map((m) => m.number)).toEqual(["1.", null, "2."]);
    expect(seg.filter((m) => m.mine).map((m) => m.san)).toEqual(e.keyMoves);
  });

  it("for every position and variant the highlighted moves are the key moves", () => {
    for (const e of ENDGAMES.filter((x) => !x.random)) {
      for (const v of symmetryVariants(e)) {
        const shown = shownKeyMoves(e, v);
        expect(shown.line.filter((m) => m.mine).map((m) => m.san), `${e.id} ${v.kind}`).toEqual(shown.moves);
        expect(shown.idea).toBe(v.idea);
      }
    }
  });

  it("a random placement shows its idea with no moves or line", () => {
    const e = ENDGAMES.find((x) => x.random === "kqk")!;
    const shown = shownKeyMoves(e, makeVariant(e, 3));
    expect(shown.line).toEqual([]);
    expect(shown.moves).toEqual([]);
    expect(shown.note).not.toBe("");
  });
});
