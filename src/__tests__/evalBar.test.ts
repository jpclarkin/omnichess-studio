import { describe, it, expect } from "vitest";
import { evalBarForGame, evalBarLayout } from "../engine/evalBar";

describe("evalBarLayout mate labels", () => {
  it("negative and positive mates are single whitespace-free tokens", () => {
    expect(evalBarLayout(-9980, { mate: -2 }).label).toBe("-M2");
    expect(evalBarLayout(9990, { mate: 1 }).label).toBe("+M1");
    expect(evalBarLayout(-9980, { mate: -2 }).label).not.toMatch(/\s/);
  });
});

describe("evalBarLayout", () => {
  it("not flipped: Black on top, White fills the bottom", () => {
    const l = evalBarLayout(300);
    expect(l.topColor).toBe("b");
    expect(l.topPercent).toBeCloseTo(100 - l.whitePercent);
    expect(l.whitePercent).toBeGreaterThan(50);
  });

  it("flipped: White on top, with White's share as the top height", () => {
    const l = evalBarLayout(300, { isFlipped: true });
    expect(l.topColor).toBe("w");
    expect(l.topPercent).toBeCloseTo(l.whitePercent);
  });

  it("label favours White regardless of orientation", () => {
    expect(evalBarLayout(120).label).toBe("+1.2");
    expect(evalBarLayout(120, { isFlipped: true }).label).toBe("+1.2");
    expect(evalBarLayout(-120, { isFlipped: true }).label).toBe("-1.2");
  });

  it("equal score is 50/50 and labelled 0.0", () => {
    const l = evalBarLayout(0, { isFlipped: true });
    expect(l.whitePercent).toBe(50);
    expect(l.label).toBe("0.0");
  });

  it("checkmate: side to move is mated", () => {
    expect(evalBarLayout(0, { isCheckmate: true, turn: "b" })).toMatchObject({ whitePercent: 100, label: "1-0" });
    expect(evalBarLayout(0, { isCheckmate: true, turn: "w", isFlipped: true })).toMatchObject({
      whitePercent: 0,
      label: "0-1",
      topPercent: 0,
    });
  });
});

describe("evalBarForGame", () => {
  it("follows the saved preference in a normal game", () => {
    expect(evalBarForGame({ positionGame: false, userPref: true })).toBe(true);
    expect(evalBarForGame({ positionGame: false, userPref: false })).toBe(false);
  });
  it("starts off in a position game whatever the preference, so it cannot give the answer away", () => {
    expect(evalBarForGame({ positionGame: true, userPref: true })).toBe(false);
    expect(evalBarForGame({ positionGame: true, userPref: true, gameChoice: null })).toBe(false);
    expect(evalBarForGame({ positionGame: true, userPref: false })).toBe(false);
  });
  it("lets the user switch it on (or off again) for that game only", () => {
    expect(evalBarForGame({ positionGame: true, userPref: false, gameChoice: true })).toBe(true);
    expect(evalBarForGame({ positionGame: true, userPref: true, gameChoice: false })).toBe(false);
    // back in a normal game the saved preference wins again, whatever was chosen for the position game
    expect(evalBarForGame({ positionGame: false, userPref: true, gameChoice: false })).toBe(true);
  });
});
