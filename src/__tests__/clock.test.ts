import { describe, expect, it } from "vitest";
import { recordMoveClocks, restoreClocksAfterTakeback, applyIncrement, cardSides, flagMessage, sideToTick, tickClock, tickSeconds } from "../services/clock";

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

describe("clock snapshots for takeback", () => {
  it("records clocks after each ply with the mover's increment, and the start clocks", () => {
    let s = recordMoveClocks({}, 1, { w: 300, b: 300 }, "w", 2);
    expect(s[0]).toEqual({ w: 300, b: 300 });
    expect(s[1]).toEqual({ w: 302, b: 300 });
    s = recordMoveClocks(s, 2, { w: 302, b: 290 }, "b", 2);
    expect(s[2]).toEqual({ w: 302, b: 292 });
  });

  it("restores the clocks of the position returned to, for either color", () => {
    let s = recordMoveClocks({}, 1, { w: 100, b: 100 }, "w", 0);
    s = recordMoveClocks(s, 2, { w: 100, b: 90 }, "b", 0);
    s = recordMoveClocks(s, 3, { w: 80, b: 90 }, "w", 0);
    // Undo one ply (pass and play, white moved last): back to after ply 2.
    const one = restoreClocksAfterTakeback(s, 2);
    expect(one.clocks).toEqual({ w: 100, b: 90 });
    expect(Object.keys(one.snaps)).toEqual(["0", "1", "2"]);
    // Undo two plies (vs computer): back to after ply 1; time spent thinking since is not refunded beyond that.
    expect(restoreClocksAfterTakeback(s, 1).clocks).toEqual({ w: 100, b: 100 });
    // All the way back: the start clocks.
    expect(restoreClocksAfterTakeback(s, 0).clocks).toEqual({ w: 100, b: 100 });
  });

  it("undoing an increment move removes the increment", () => {
    const s = recordMoveClocks({}, 1, { w: 60, b: 60 }, "w", 5);
    expect(s[1]?.w).toBe(65);
    expect(restoreClocksAfterTakeback(s, 0).clocks).toEqual({ w: 60, b: 60 });
  });

  it("returns null when there is no snapshot, so clocks stay as they are", () => {
    expect(restoreClocksAfterTakeback({}, 0).clocks).toBeNull();
    const s = recordMoveClocks({}, 3, { w: 5, b: 5 }, "w", 0); // no history before ply 3
    expect(restoreClocksAfterTakeback(s, 1).clocks).toBeNull();
  });

  it("replaying after a takeback drops the stale future", () => {
    let s = recordMoveClocks({}, 1, { w: 100, b: 100 }, "w", 0);
    s = recordMoveClocks(s, 2, { w: 100, b: 90 }, "b", 0);
    s = restoreClocksAfterTakeback(s, 1).snaps;
    expect(s[2]).toBeUndefined();
    s = recordMoveClocks(s, 2, { w: 95, b: 70 }, "b", 0);
    expect(s[2]).toEqual({ w: 95, b: 70 });
  });
});
