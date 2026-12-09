import { describe, expect, it } from "vitest";
import { shouldConfirmReplacingGame } from "../engine/leaveGameWarning";

describe("shouldConfirmReplacingGame", () => {
  const live = { liveMode: "vs-computer" as const, gameOver: false, moveCount: 3 };

  it("asks when a vs-computer or pass-and-play game has moves and is not over", () => {
    expect(shouldConfirmReplacingGame(live)).toBe(true);
    expect(shouldConfirmReplacingGame({ ...live, liveMode: "pass-play" })).toBe(true);
  });

  it("does not ask for a game with no moves yet", () => {
    expect(shouldConfirmReplacingGame({ ...live, moveCount: 0 })).toBe(false);
  });

  it("does not ask once the game is over", () => {
    expect(shouldConfirmReplacingGame({ ...live, gameOver: true })).toBe(false);
  });

  it("does not ask when there is no live game (a loaded PGN or stored game)", () => {
    expect(shouldConfirmReplacingGame({ ...live, liveMode: null })).toBe(false);
    expect(shouldConfirmReplacingGame({ ...live, liveMode: "analysis" })).toBe(false);
  });
});
