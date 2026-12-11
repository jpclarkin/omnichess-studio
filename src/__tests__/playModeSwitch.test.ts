import { describe, expect, it } from "vitest";
import { engineGameHeldOnPassPlay, playModeSwitch } from "../engine/playModeSwitch";

const base = {
  liveMode: "vs-computer" as const,
  nextMode: "pass-play" as const,
  gameOver: false,
  moveCount: 4,
  turn: "w" as const,
  playerColor: "w" as const,
};

describe("playModeSwitch", () => {
  it("syncs liveMode without asking when the human is to move (Pass & Play to engine)", () => {
    expect(playModeSwitch({ ...base, liveMode: "pass-play", nextMode: "vs-computer" })).toEqual({
      syncLiveMode: true,
      confirm: false,
    });
  });

  it("asks when the switch changes who moves next (engine's turn in progress)", () => {
    expect(playModeSwitch({ ...base, liveMode: "pass-play", nextMode: "vs-computer", turn: "b" })).toEqual({
      syncLiveMode: true,
      confirm: true,
    });
  });

  it("just syncs when there are no moves yet or the game is over", () => {
    expect(playModeSwitch({ ...base, turn: "b", moveCount: 0 })).toEqual({ syncLiveMode: true, confirm: false });
    expect(playModeSwitch({ ...base, liveMode: "pass-play", nextMode: "vs-computer", turn: "b", gameOver: true })).toEqual({ syncLiveMode: true, confirm: false });
  });

  it("does nothing for the same mode, a loaded game, or non-play tabs", () => {
    const none = { syncLiveMode: false, confirm: false };
    expect(playModeSwitch({ ...base, nextMode: "vs-computer", turn: "b" })).toEqual(none);
    expect(playModeSwitch({ ...base, liveMode: null, turn: "b" })).toEqual(none);
    expect(playModeSwitch({ ...base, nextMode: "analysis", turn: "b" })).toEqual(none);
    expect(playModeSwitch({ ...base, liveMode: "analysis", turn: "b" })).toEqual(none);
  });
});

import { newGameInitialMode, shouldStartFreshPassPlay, shouldStartFreshEnginePlay } from "../engine/playModeSwitch";

describe("shouldStartFreshPassPlay", () => {
  it("starts a fresh board only when a loaded game (liveMode null) is on screen", () => {
    expect(shouldStartFreshPassPlay(null, "pass-play")).toBe(true);
    expect(shouldStartFreshPassPlay(null, "vs-computer")).toBe(false);
    expect(shouldStartFreshPassPlay("vs-computer", "pass-play")).toBe(false);
    expect(shouldStartFreshPassPlay("pass-play", "pass-play")).toBe(false);
  });
});

describe("newGameInitialMode", () => {
  it("follows the play tab being viewed", () => {
    expect(newGameInitialMode("pass-play", "vs-computer")).toBe("pass-play");
    expect(newGameInitialMode("vs-computer", "pass-play")).toBe("vs-computer");
  });
  it("falls back to the live game's mode from other tabs", () => {
    expect(newGameInitialMode("analysis", "pass-play")).toBe("pass-play");
    expect(newGameInitialMode("analysis", null)).toBe("vs-computer");
  });
});

describe("an engine game is never adopted by Pass & Play", () => {
  const held = { syncLiveMode: false, confirm: false };
  it("leaves state alone when the engine game has moves, was set up, or is over", () => {
    expect(playModeSwitch(base)).toEqual(held);
    expect(playModeSwitch({ ...base, turn: "b" })).toEqual(held);
    expect(playModeSwitch({ ...base, moveCount: 0, gameSetUp: true })).toEqual(held);
    expect(playModeSwitch({ ...base, gameOver: true })).toEqual(held);
  });
});

describe("engineGameHeldOnPassPlay", () => {
  const h = { tab: "pass-play" as const, liveMode: "vs-computer" as const, moveCount: 2 };
  it("holds on the Pass & Play tab while an engine game has moves or was set up", () => {
    expect(engineGameHeldOnPassPlay(h)).toBe(true);
    expect(engineGameHeldOnPassPlay({ ...h, moveCount: 0, gameSetUp: true })).toBe(true);
  });
  it("does not hold elsewhere or without an engine game", () => {
    expect(engineGameHeldOnPassPlay({ ...h, tab: "vs-computer" })).toBe(false);
    expect(engineGameHeldOnPassPlay({ ...h, tab: "analysis" })).toBe(false);
    expect(engineGameHeldOnPassPlay({ ...h, liveMode: "pass-play" })).toBe(false);
    expect(engineGameHeldOnPassPlay({ ...h, liveMode: null })).toBe(false);
    expect(engineGameHeldOnPassPlay({ ...h, moveCount: 0 })).toBe(false);
  });
});

describe("shouldStartFreshEnginePlay", () => {
  it("starts a fresh engine board when a stored/PGN game is on the board", () => {
    expect(shouldStartFreshEnginePlay(null, "vs-computer")).toBe(true);
  });
  it("leaves live games and other tabs alone", () => {
    expect(shouldStartFreshEnginePlay("vs-computer", "vs-computer")).toBe(false);
    expect(shouldStartFreshEnginePlay("pass-play", "vs-computer")).toBe(false);
    expect(shouldStartFreshEnginePlay(null, "pass-play")).toBe(false);
    expect(shouldStartFreshEnginePlay(null, "analysis")).toBe(false);
  });
});
