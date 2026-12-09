import { describe, expect, it } from "vitest";
import { shouldShowGameOverBanner } from "./gameOverBanner";

const base = { gameOverReason: "Player resigned. Black wins.", mode: "vs-computer", openedForReview: false, dismissedFor: null };

describe("shouldShowGameOverBanner", () => {
  it("shows for a finished live game", () => {
    expect(shouldShowGameOverBanner(base)).toBe(true);
    expect(shouldShowGameOverBanner({ ...base, mode: "pass-play" })).toBe(true);
  });
  it("hides when the game is not over", () => {
    expect(shouldShowGameOverBanner({ ...base, gameOverReason: null })).toBe(false);
  });
  it("hides in Review and other modes", () => {
    expect(shouldShowGameOverBanner({ ...base, mode: "analysis" })).toBe(false);
    expect(shouldShowGameOverBanner({ ...base, mode: "training" })).toBe(false);
  });
  it("hides for games opened for review", () => {
    expect(shouldShowGameOverBanner({ ...base, openedForReview: true })).toBe(false);
  });
  it("hides once dismissed, but returns for a different result", () => {
    expect(shouldShowGameOverBanner({ ...base, dismissedFor: base.gameOverReason })).toBe(false);
    expect(shouldShowGameOverBanner({ ...base, dismissedFor: "Checkmate. White wins." })).toBe(true);
  });
});
