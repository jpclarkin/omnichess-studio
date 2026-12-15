import { describe, expect, it } from "vitest";
import { parsePawnInput } from "./evalGuess";
import { RESULT_HEADLINE } from "./evalGuessDisplay";
import { CALC_CHROME, ENGINE_BOARD_MIN, ENGINE_BOARD_RESERVE, engineBoardPx, engineBoardSize, guessGoalText, type EngineBoardKind } from "./engineMatchDisplay";

describe("parsePawnInput", () => {
  it("keeps incomplete minus/dot text without a value", () => {
    expect(parsePawnInput("")).toEqual({ valid: true, value: null });
    expect(parsePawnInput("-")).toEqual({ valid: true, value: null });
    expect(parsePawnInput("-.")).toEqual({ valid: true, value: null });
    expect(parsePawnInput(".")).toEqual({ valid: true, value: null });
  });
  it("parses signed, plus and comma decimals", () => {
    expect(parsePawnInput("-.5")).toEqual({ valid: true, value: -0.5 });
    expect(parsePawnInput("-2.5")).toEqual({ valid: true, value: -2.5 });
    expect(parsePawnInput("+1")).toEqual({ valid: true, value: 1 });
    expect(parsePawnInput("1,5")).toEqual({ valid: true, value: 1.5 });
  });
  it("clamps and rejects", () => {
    expect(parsePawnInput("9").value).toBe(8);
    expect(parsePawnInput("-12").value).toBe(-8);
    expect(parsePawnInput("abc")).toEqual({ valid: false, value: null });
    expect(parsePawnInput("1.2.3").valid).toBe(false);
  });
});

describe("trainer wording", () => {
  it("uses Off for a failed answer", () => {
    expect(RESULT_HEADLINE.miss).toBe("Off");
    expect(RESULT_HEADLINE.off).toBe("Off");
  });
  it("guess goal text is streak based, not plies", () => {
    expect(guessGoalText(2, 5)).toBe("2 / 5 in a row");
    expect(guessGoalText(9, 5)).toBe("5 / 5 in a row");
  });
});

describe("engine trainer board height budget", () => {
  const kinds = Object.keys(ENGINE_BOARD_RESERVE) as EngineBoardKind[];
  it("board + reserve fits the viewport at common heights", () => {
    for (const k of kinds) for (const vh of [620, 655, 703, 800, 900]) {
      expect(engineBoardPx(vh, k) + ENGINE_BOARD_RESERVE[k]).toBeLessThanOrEqual(vh);
    }
  });
  it("keeps the minimum and the cap", () => {
    expect(engineBoardPx(400, "calc")).toBe(ENGINE_BOARD_MIN);
    expect(engineBoardPx(2000, "match")).toBe(640);
    expect(engineBoardSize("calc")).toContain("100dvh - 315px");
  });
  it("Calculate the line at the measured 1084 x 703 window keeps Submit above the fold", () => {
    // The old reserve (300) gave board 395 and Submit bottom 741 with 253 above the board: dvh was 695.
    const dvh = 695;
    expect(CALC_CHROME.aboveBefore + (dvh - 300) + CALC_CHROME.belowToSubmit).toBe(741);
    const board = engineBoardPx(dvh, "calc");
    expect(board).toBeGreaterThanOrEqual(380);
    expect(CALC_CHROME.above + board + CALC_CHROME.belowToSubmit).toBeLessThanOrEqual(690);
    expect(CALC_CHROME.above + engineBoardPx(703, "calc") + CALC_CHROME.belowToSubmit).toBeLessThanOrEqual(703);
  });
});
