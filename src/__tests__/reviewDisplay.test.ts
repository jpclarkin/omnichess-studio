import { describe, it, expect } from "vitest";
import { formatWhiteEval, resolveEngineBest, explanationForDisplay } from "../engine/reviewDisplay";
import { describeEval, describeSwing } from "../engine/commentaryEngine";
import type { AnalyzedMove } from "../types/chess";

describe("formatWhiteEval", () => {
  it("signs centipawns from White's view", () => {
    expect(formatWhiteEval(121)).toBe("+1.21");
    expect(formatWhiteEval(-144)).toBe("-1.44");
    expect(formatWhiteEval(0)).toBe("0.00");
  });
  it("formats mates", () => {
    expect(formatWhiteEval(9970, true, 3)).toBe("+M3");
    expect(formatWhiteEval(-9970, true, 3)).toBe("-M3");
  });
});

describe("describeEval", () => {
  it("is White-relative regardless of mover", () => {
    expect(describeEval(-121)).toBe("-1.2");
    expect(describeEval(34)).toBe("+0.3");
    expect(describeEval(9970)).toBe("White mates in 3");
    expect(describeEval(-9970)).toBe("Black mates in 3");
  });
});

describe("resolveEngineBest", () => {
  it("follows the list's #1 and names the saved move when they differ", () => {
    const r = resolveEngineBest("Re8", [{ san: "Rd7" }, { san: "Re8" }], true);
    expect(r).toEqual({ san: "Rd7", source: "live", savedSan: "Re8" });
  });
  it("agrees when the list is the saved analysis", () => {
    expect(resolveEngineBest("Re8", [{ san: "Re8" }], false)).toEqual({ san: "Re8", source: "saved", savedSan: null });
  });
  it("falls back to the saved move without lines", () => {
    expect(resolveEngineBest("Re8", [], true).san).toBe("Re8");
  });
});

describe("explanationForDisplay", () => {
  const mk = (over: Partial<AnalyzedMove>): AnalyzedMove => ({
    ply: 2, moveNumber: 1, san: "e5", from: "e7", to: "e5", color: "b",
    fenBefore: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    fenAfter: "", evalBefore: 34, evalAfter: 37, grade: "best", bestMoveSan: "e5",
    explanation: "stored", ...over,
  });
  it("shows Black's move with White-POV evals, not mover-relative", () => {
    const t = explanationForDisplay(mk({}));
    expect(t).toContain("+0.3 → +0.4 for White");
    expect(t).not.toContain("-0.3");
  });
  it("falls back to stored text on an unparsable move", () => {
    expect(explanationForDisplay(mk({ san: "Zz9" }))).toBe("stored");
  });
});

describe("describeSwing", () => {
  it("keeps 'for White' for centipawn swings", () => {
    expect(describeSwing(140, -30)).toBe("+1.4 → -0.3 for White");
  });
  it("reads mate to mate cleanly", () => {
    expect(describeSwing(-9970, -9980)).toBe("-M3 → -M2");
  });
  it("handles mate/cp and cp/mate", () => {
    expect(describeSwing(9970, 150)).toBe("+M3 → +1.5");
    expect(describeSwing(-30, -9980)).toBe("-0.3 → -M2");
  });
});
