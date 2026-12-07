import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { replayToPly } from "../engine/replayToPly";

const sans = ["d4", "d5", "e3"];

describe("replayToPly", () => {
  it("replays to the requested ply with its last move", () => {
    const r = replayToPly(sans, 1);
    expect(r.game.history()).toEqual(["d4"]);
    expect(r.lastMove).toEqual({ from: "d2", to: "d4" });
  });

  it("ply 0 is the start position with no last move", () => {
    const r = replayToPly(sans, 0);
    expect(r.game.fen()).toBe(new Chess().fen());
    expect(r.lastMove).toBeNull();
  });

  it("clamps a ply beyond the end and never mutates the input", () => {
    const copy = [...sans];
    expect(replayToPly(sans, 99).game.history()).toEqual(sans);
    expect(sans).toEqual(copy);
  });

  it("returns a fresh board each call, so a live game is never shared", () => {
    const live = new Chess();
    for (const s of sans) live.move(s);
    const liveFen = live.fen();
    const a = replayToPly(sans, 1);
    expect(live.fen()).toBe(liveFen);
    expect(a.game).not.toBe(live);
    expect(replayToPly(sans, 1).game).not.toBe(a.game);
  });
});
