import { describe, it, expect } from "vitest";
import { shouldWarnBeforeLeaving, isTimedGameLive, leaveWarningMessage } from "./leaveGameWarning";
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
  it("warns going Play to Review and Review to another tab", () => {
    expect(shouldWarnBeforeLeaving({ ...base, nextMode: "analysis" })).toBe(true);
    expect(shouldWarnBeforeLeaving({ ...base, mode: "analysis" })).toBe(true);
  });
  it("does not warn returning from Review to Play, or between Play tabs", () => {
    expect(shouldWarnBeforeLeaving({ ...base, mode: "analysis", nextMode: "vs-computer" })).toBe(false);
    expect(shouldWarnBeforeLeaving({ ...base, nextMode: "pass-play" })).toBe(false);
  });
  it("does not warn for untimed, finished, or not-yet-started games", () => {
    expect(shouldWarnBeforeLeaving({ ...base, timeControl: { category: "unlimited" } })).toBe(false);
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
  it("is accurate for Review and other tabs", () => {
    expect(leaveWarningMessage("analysis")).toMatch(/can't move/);
    expect(leaveWarningMessage("puzzles")).toBe("Your clock keeps running while you're on another tab. Leave anyway?");
  });
});
