import { describe, expect, it } from "vitest";
import { resignConfirmCopy } from "./resignConfirm";

describe("resignConfirmCopy", () => {
  it("names the opponent as the winner", () => {
    expect(resignConfirmCopy("w").message).toContain("Black wins");
    expect(resignConfirmCopy("b").message).toContain("White wins");
  });
  it("has a question title", () => {
    expect(resignConfirmCopy("w").title).toBe("Resign this game?");
  });
});
