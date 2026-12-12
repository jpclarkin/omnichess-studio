import { describe, it, expect } from "vitest";
import { shouldWarnBeforeLeaving, isTimedGameLive, leaveWarningMessage, isLiveGameInProgress, shouldConfirmReplacingGame } from "./leaveGameWarning";
import type { LeaveGameState } from "./leaveGameWarning";

const base: LeaveGameState = {
  mode: "vs-computer",
  nextMode: "puzzles",
  liveMode: "vs-computer",
  timeControl: { category: "rapid" },
  isClockActive: true,
  gameOver: false,
};

describe("shouldWarnBeforeLeaving", () => {
  it("warns leaving a timed vs-computer game for another tab", () => {
    expect(shouldWarnBeforeLeaving(base)).toBe(true);
    expect(shouldWarnBeforeLeaving({ ...base, nextMode: "openings" })).toBe(true);
    expect(shouldWarnBeforeLeaving({ ...base, nextMode: "training" })).toBe(true);
  });
  it("warns for pass and play", () => {
    expect(shouldWarnBeforeLeaving({ ...base, mode: "pass-play", liveMode: "pass-play" })).toBe(true);
  });
  it("warns going Review to another tab", () => {
    expect(shouldWarnBeforeLeaving({ ...base, mode: "analysis" })).toBe(true);
  });
  it("does not warn between Play and Review, or between Play tabs", () => {
    expect(shouldWarnBeforeLeaving({ ...base, nextMode: "analysis" })).toBe(false);
    expect(shouldWarnBeforeLeaving({ ...base, mode: "pass-play", liveMode: "pass-play", nextMode: "analysis" })).toBe(false);
    expect(shouldWarnBeforeLeaving({ ...base, mode: "analysis", nextMode: "vs-computer" })).toBe(false);
    expect(shouldWarnBeforeLeaving({ ...base, nextMode: "pass-play" })).toBe(false);
  });
  it("does not warn for finished or never-set-up games", () => {
    expect(shouldWarnBeforeLeaving({ ...base, gameOver: true })).toBe(false);
    expect(shouldWarnBeforeLeaving({ ...base, isClockActive: false })).toBe(false);
  });
  it("does not warn without a live game (stored game or PGN open)", () => {
    expect(shouldWarnBeforeLeaving({ ...base, mode: "analysis", liveMode: null })).toBe(false);
  });
  it("does not warn when already on a non-game tab", () => {
    expect(shouldWarnBeforeLeaving({ ...base, mode: "puzzles", nextMode: "openings" })).toBe(false);
    expect(shouldWarnBeforeLeaving({ ...base, mode: "puzzles", nextMode: "vs-computer" })).toBe(false);
  });
  it("does not warn when the tab is unchanged", () => {
    expect(shouldWarnBeforeLeaving({ ...base, nextMode: "vs-computer" })).toBe(false);
  });
});

describe("isTimedGameLive", () => {
  it("is true only for a started, timed, unfinished live game", () => {
    expect(isTimedGameLive(base)).toBe(true);
    expect(isTimedGameLive({ ...base, liveMode: "puzzles" })).toBe(false);
  });
});

describe("leaveWarningMessage", () => {
  it("is accurate for other tabs", () => {
    expect(leaveWarningMessage("puzzles")).toBe("Your clock keeps running while you're on another tab. Leave anyway?");
  });
});

describe("leave warning: tab transition table", () => {
  const T = (mode: LeaveGameState["mode"], nextMode: LeaveGameState["mode"], over: Partial<LeaveGameState> = {}) =>
    shouldWarnBeforeLeaving({ ...base, mode, nextMode, ...over });
  const rows: Array<[string, LeaveGameState["mode"], LeaveGameState["mode"], boolean]> = [
    ["Play to Tactics", "vs-computer", "puzzles", true],
    ["Play to Openings", "vs-computer", "openings", true],
    ["Play to Review (clock ticking)", "vs-computer", "analysis", false],
    ["Review to Tactics", "analysis", "puzzles", true],
    ["Review to Play", "analysis", "vs-computer", false],
    ["Play to Pass and play", "vs-computer", "pass-play", false],
    ["Tactics to Openings", "puzzles", "openings", false],
    ["Openings to Review", "openings", "analysis", false],
    ["Tactics to Play", "puzzles", "vs-computer", false],
  ];
  for (const [name, from, to, expected] of rows) {
    it(`${name}: ${expected ? "warns" : "no warning"}`, () => expect(T(from, to)).toBe(expected));
  }
  it("Play to Review never warns, whatever the clock", () => {
    expect(T("vs-computer", "analysis", { isClockActive: false, gameSetUp: true })).toBe(false);
    expect(T("vs-computer", "analysis", { timeControl: { category: "unlimited" }, moveCount: 4 })).toBe(false);
  });
});

describe("a game runs from its first move, not from setup", () => {
  const fresh: LeaveGameState = { ...base, isClockActive: false, moveCount: 0 };
  it("does not warn leaving a set-up game before the first move", () => {
    expect(shouldWarnBeforeLeaving({ ...fresh, gameSetUp: true })).toBe(false);
    expect(shouldWarnBeforeLeaving({ ...fresh, gameSetUp: true, timeControl: { category: "unlimited" } })).toBe(false);
  });
  it("warns once a move has been played", () => {
    expect(shouldWarnBeforeLeaving({ ...fresh, gameSetUp: true, moveCount: 1, timeControl: { category: "unlimited" } })).toBe(true);
  });
  it("does not warn on the untouched default board", () => {
    expect(shouldWarnBeforeLeaving({ ...fresh, gameSetUp: false })).toBe(false);
  });
  it("isLiveGameInProgress / shouldConfirmReplacingGame", () => {
    const s = { liveMode: "vs-computer" as const, gameOver: false, moveCount: 0 };
    expect(isLiveGameInProgress(s)).toBe(false);
    expect(shouldConfirmReplacingGame({ ...s, gameSetUp: true })).toBe(false);
    expect(shouldConfirmReplacingGame({ ...s, moveCount: 2 })).toBe(true);
    expect(shouldConfirmReplacingGame({ ...s, moveCount: 2, gameOver: true })).toBe(false);
    expect(shouldConfirmReplacingGame({ ...s, moveCount: 2, liveMode: null })).toBe(false);
  });
  it("message is accurate for untimed games", () => {
    expect(leaveWarningMessage("puzzles", false)).toMatch(/game is still running/);
  });
});
