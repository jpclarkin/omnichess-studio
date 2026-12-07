import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { cloneWithHistory, takeBack, takebackPlies } from "../engine/takeback";

function play(sans: string[]): Chess {
  const g = new Chess();
  for (const s of sans) g.move(s);
  return g;
}

describe("takeback", () => {
  const upToC5 = ["e4", "e6", "d4", "c5"];
  const full = [...upToC5, "dxc5", "Bxc5"];

  it("undoing the engine reply and the user move restores FEN and PGN of the earlier position", () => {
    const live = cloneWithHistory(play(full)); // as the app now stores it
    const back = takeBack(live, takebackPlies(live, "w", true))!;
    const expected = play(upToC5);
    expect(back.fen()).toBe(expected.fen());
    expect(back.pgn()).toBe(expected.pgn());
    back.move("Nf3");
    expect(back.pgn()).toBe(play([...upToC5, "Nf3"]).pgn());
  });

  it("the old fen-only copy could not undo (the bug)", () => {
    const stale = new Chess(play(full).fen());
    expect(stale.undo()).toBeNull();
  });

  it("takes back one ply when the engine is still thinking, and in pass-and-play", () => {
    const thinking = play([...upToC5, "dxc5"]);
    expect(takebackPlies(thinking, "w", true)).toBe(1);
    expect(takeBack(thinking, 1)!.fen()).toBe(play(upToC5).fen());
    expect(takebackPlies(play(full), "w", false)).toBe(1);
  });

  it("refuses to undo more than was played and leaves the source untouched", () => {
    const g = play(["e4"]);
    expect(takeBack(g, 2)).toBeNull();
    expect(takebackPlies(new Chess(), "w", true)).toBe(0);
    takeBack(g, 1);
    expect(g.history()).toEqual(["e4"]);
  });
});
