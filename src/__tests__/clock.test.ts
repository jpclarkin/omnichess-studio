import { describe, expect, it } from "vitest";
import { applyIncrement, cardSides, flagMessage, sideToTick, tickClock, tickSeconds } from "../services/clock";

describe("clock", () => {
  it("cards show the clock of the color they label, for either player color", () => {
    expect(cardSides("w")).toEqual({ top: "b", bottom: "w" });
    expect(cardSides("b")).toEqual({ top: "w", bottom: "b" });
  });

  it("only the side to move ticks, and only while active", () => {
    expect(sideToTick("w", true, false, false)).toBe("w");
    expect(sideToTick("b", true, false, false)).toBe("b");
    expect(sideToTick("b", false, false, false)).toBeNull();
    expect(sideToTick("b", true, true, false)).toBeNull();
    expect(sideToTick("b", true, false, true)).toBeNull();
  });

  it("player as Black: after 1.d4 and 1...d5 the engine (White) gets the increment", () => {
    let c = { w: 180, b: 180 };
    c = applyIncrement(c, "w", 2); // engine played 1.d4
    expect(c).toEqual({ w: 182, b: 180 });
    const side = sideToTick("b", true, false, false)!; // player thinks
    expect(side).toBe(cardSides("b").bottom);
    c = tickClock(c, side).clocks;
    expect(c).toEqual({ w: 182, b: 179 });
    c = applyIncrement(c, "b", 2); // 1...d5
    expect(c).toEqual({ w: 182, b: 181 });
  });

  it("player as White: engine think time is charged to Black (top card)", () => {
    const side = sideToTick("b", true, false, false)!;
    expect(side).toBe(cardSides("w").top);
    expect(tickClock({ w: 60, b: 60 }, side).clocks).toEqual({ w: 60, b: 59 });
  });

  it("no increment leaves clocks unchanged", () => {
    const c = { w: 10, b: 10 };
    expect(applyIncrement(c, "w", 0)).toBe(c);
  });

  it("flags either side at zero", () => {
    expect(tickSeconds(1)).toEqual({ seconds: 0, flagged: true });
    expect(tickSeconds(5)).toEqual({ seconds: 4, flagged: false });
    expect(tickClock({ w: 1, b: 5 }, "w")).toEqual({ clocks: { w: 0, b: 5 }, flagged: "w" });
    expect(tickClock({ w: 5, b: 1 }, "b")).toEqual({ clocks: { w: 5, b: 0 }, flagged: "b" });
    expect(tickClock({ w: 5, b: 2 }, "b").flagged).toBeNull();
    expect(flagMessage("b")).toBe("Black flagged on time. White wins on time.");
    expect(flagMessage("w")).toBe("White flagged on time. Black wins on time.");
  });
});
