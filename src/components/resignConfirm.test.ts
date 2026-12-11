import { describe, expect, it } from "vitest";
import { resignBanner, resignConfirmCopy, resigningSide } from "./resignConfirm";

describe("resigningSide", () => {
  it("is the side to move in Pass & Play", () => {
    expect(resigningSide("pass-play", "b", "w")).toBe("b");
    expect(resigningSide("pass-play", "w", "w")).toBe("w");
  });
  it("is the human side against the engine", () => {
    expect(resigningSide("vs-computer", "b", "w")).toBe("w");
    expect(resigningSide("vs-computer", "w", "b")).toBe("b");
  });
});

describe("resignConfirmCopy", () => {
  it("names the opponent as the winner", () => {
    expect(resignConfirmCopy("w").message).toContain("Black wins");
    expect(resignConfirmCopy("b").message).toContain("White wins");
  });
  it("names the resigning side in Pass & Play", () => {
    expect(resignConfirmCopy("b", true).message).toBe("Black resigns. White wins.");
  });
  it("has a question title", () => {
    expect(resignConfirmCopy("w").title).toBe("Resign this game?");
  });
});

describe("resignBanner", () => {
  it("names the correct winner", () => {
    expect(resignBanner("b", true)).toBe("Black resigned. White wins.");
    expect(resignBanner("w")).toBe("Player resigned. Black wins.");
  });
});
