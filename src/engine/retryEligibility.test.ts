import { describe, expect, it } from "vitest";
import { canRetryMove, retrySide } from "./retryEligibility";

describe("retrySide", () => {
  it("uses the player color for stored games and engine games", () => {
    expect(retrySide({ liveMode: null, storedGameId: "g1", playerColor: "b" })).toBe("b");
    expect(retrySide({ liveMode: "vs-computer", storedGameId: null, playerColor: "w" })).toBe("w");
  });
  it("is null in Pass & Play and for pasted PGNs", () => {
    expect(retrySide({ liveMode: "pass-play", storedGameId: null, playerColor: "w" })).toBeNull();
    expect(retrySide({ liveMode: null, storedGameId: null, playerColor: "w" })).toBeNull();
  });
});

describe("canRetryMove", () => {
  it("only allows the user's own moves when the side is known", () => {
    expect(canRetryMove("w", "w")).toBe(true);
    expect(canRetryMove("b", "w")).toBe(false);
  });
  it("allows both sides when no single side exists", () => {
    expect(canRetryMove("w", null)).toBe(true);
    expect(canRetryMove("b", null)).toBe(true);
  });
});
