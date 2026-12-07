import { describe, expect, it } from "vitest";
import { playModeSwitch } from "../engine/playModeSwitch";

const base = {
  liveMode: "vs-computer" as const,
  nextMode: "pass-play" as const,
  gameOver: false,
  moveCount: 4,
  turn: "w" as const,
  playerColor: "w" as const,
};

describe("playModeSwitch", () => {
  it("syncs liveMode without asking when the human is to move in both modes", () => {
    expect(playModeSwitch(base)).toEqual({ syncLiveMode: true, confirm: false });
    expect(playModeSwitch({ ...base, liveMode: "pass-play", nextMode: "vs-computer" })).toEqual({
      syncLiveMode: true,
      confirm: false,
    });
  });

  it("asks when the switch changes who moves next (engine's turn in progress)", () => {
    expect(playModeSwitch({ ...base, turn: "b" }).confirm).toBe(true);
    expect(playModeSwitch({ ...base, liveMode: "pass-play", nextMode: "vs-computer", turn: "b" })).toEqual({
      syncLiveMode: true,
      confirm: true,
    });
  });

  it("just syncs when there are no moves yet or the game is over", () => {
    expect(playModeSwitch({ ...base, turn: "b", moveCount: 0 })).toEqual({ syncLiveMode: true, confirm: false });
    expect(playModeSwitch({ ...base, turn: "b", gameOver: true })).toEqual({ syncLiveMode: true, confirm: false });
  });

  it("does nothing for the same mode, a loaded game, or non-play tabs", () => {
    const none = { syncLiveMode: false, confirm: false };
    expect(playModeSwitch({ ...base, nextMode: "vs-computer", turn: "b" })).toEqual(none);
    expect(playModeSwitch({ ...base, liveMode: null, turn: "b" })).toEqual(none);
    expect(playModeSwitch({ ...base, nextMode: "analysis", turn: "b" })).toEqual(none);
    expect(playModeSwitch({ ...base, liveMode: "analysis", turn: "b" })).toEqual(none);
  });
});
