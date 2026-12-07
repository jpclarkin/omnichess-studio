import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { coachBoards, describeCoachContext, selectCoachContext, snapshotOf, type CoachContextInputs } from "../services/coachContext";

function game(sans: string[]): Chess {
  const g = new Chess();
  sans.forEach((s) => g.move(s));
  return g;
}

function inputs(over: Partial<CoachContextInputs> = {}): CoachContextInputs {
  return {
    live: snapshotOf(game(["d4", "d5", "e3"])),
    review: snapshotOf(game(["e4", "e5"])),
    isFlipped: false,
    published: {},
    openingFor: (m) => (m.length ? `opening:${m.join(" ")}` : undefined),
    ...over,
  };
}

describe("selectCoachContext", () => {
  it("uses the live game on play tabs", () => {
    for (const tab of ["vs-computer", "pass-play"] as const) {
      const c = selectCoachContext(tab, inputs())!;
      expect(c.source).toBe("live-game");
      expect(c.movesSan).toEqual(["d4", "d5", "e3"]);
      expect(c.openingName).toBe("opening:d4 d5 e3");
    }
  });

  it("uses the Game Review view, not the live game", () => {
    const c = selectCoachContext("analysis", inputs({ isFlipped: true }))!;
    expect(c.source).toBe("game-review");
    expect(c.movesSan).toEqual(["e4", "e5"]);
    expect(c.orientation).toBe("b");
    expect(c.fen).toBe(game(["e4", "e5"]).fen());
  });

  it("uses the Explorer board (1.e4), never the stale live game", () => {
    const explorer = snapshotOf(game(["e4"]));
    const c = selectCoachContext("openings", inputs({ published: { openings: { ...explorer, orientation: "w" } } }))!;
    expect(c.source).toBe("opening-explorer");
    expect(c.fen).toBe(explorer.fen);
    expect(c.fen).not.toBe(inputs().live.fen);
    expect(c.movesSan).toEqual(["e4"]);
  });

  it("returns null when a board tab has published nothing", () => {
    expect(selectCoachContext("openings", inputs())).toBeNull();
    expect(selectCoachContext("puzzles", inputs())).toBeNull();
    expect(selectCoachContext("training", inputs())).toBeNull();
  });

  it("uses published puzzle and drill positions without an opening name", () => {
    const fen = "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1";
    const p = selectCoachContext("puzzles", inputs({ published: { puzzles: { fen, movesSan: [], orientation: "w" } } }))!;
    expect(p).toMatchObject({ source: "puzzle", fen, tab: "puzzles" });
    expect(p.openingName).toBeUndefined();
    const d = selectCoachContext("training", inputs({ published: { training: { fen, movesSan: [], orientation: "b" } } }))!;
    expect(d).toMatchObject({ source: "drill", orientation: "b" });
  });

  it("describes the context, or says there is no board", () => {
    expect(describeCoachContext(null)).toMatch(/No board/);
    const c = selectCoachContext("vs-computer", inputs())!;
    expect(describeCoachContext(c)).toBe("Live game: opening:d4 d5 e3 (Black to move)");
  });
});

describe("snapshotOf", () => {
  it("drops the move list when the board was built from a FEN", () => {
    const fromFen = new Chess("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    fromFen.move("Nf3");
    // Replays fine from the start, so it is kept.
    expect(snapshotOf(fromFen).movesSan).toEqual(["Nf3"]);
    const odd = new Chess("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1");
    odd.move("Rd8+");
    expect(snapshotOf(odd).movesSan).toEqual([]);
  });
});

describe("coachBoards", () => {
  it("clears only its own publication on cleanup", () => {
    const a = { fen: "a", movesSan: [], orientation: "w" as const };
    const b = { fen: "b", movesSan: [], orientation: "w" as const };
    const clearA = coachBoards.publish("openings", a);
    coachBoards.publish("openings", b);
    clearA();
    expect(coachBoards.snapshot().openings).toBe(b);
  });
});
