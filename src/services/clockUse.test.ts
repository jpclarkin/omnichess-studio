import { describe, expect, it } from "vitest";
import type { AnalyzedMove, GamePhase, MoveGrade } from "../types/chess";
import { chartLayout, clockUse, coachClockSentence, fmtDuration, hasClockUse, summaryText, tooltipText, usedByMove, type ClockUse } from "./clockUse";

function mv(ply: number, clock: number | null | undefined, grade: MoveGrade = "good", phase: GamePhase = "middlegame", san = "Nf3"): AnalyzedMove {
  return {
    ply, moveNumber: Math.ceil(ply / 2), san, from: "a1", to: "a2", color: ply % 2 ? "w" : "b",
    fenBefore: "", fenAfter: "", evalBefore: 0, evalAfter: 0, grade, bestMoveSan: "", explanation: "", phase, clock,
  };
}
function get(r: ReturnType<typeof clockUse>): ClockUse {
  if (!hasClockUse(r)) throw new Error("expected clock data");
  return r;
}

describe("clockUse spent seconds", () => {
  it("uses the starting clock for the first move and previous own clock after", () => {
    const u = get(clockUse([mv(1, 295), mv(2, 290), mv(3, 280), mv(4, 270)], "w", 300));
    expect(u.user.moves.map((m) => m.spent)).toEqual([5, 15]);
    expect(u.opponent?.moves.map((m) => m.spent)).toEqual([10, 20]);
  });
  it("adds the increment and clamps at zero", () => {
    const u = get(clockUse([mv(1, 302), mv(2, 300), mv(3, 304)], "w", 300, 2));
    expect(u.user.moves.map((m) => m.spent)).toEqual([0, 0]);
    expect(u.incrementAssumed).toBe(false);
    const v = get(clockUse([mv(1, 295), mv(3, 280)], "w", 300, 5));
    expect(v.user.moves.map((m) => m.spent)).toEqual([10, 20]);
  });
  it("assumes increment 0 when unknown and says so", () => {
    expect(get(clockUse([mv(1, 295)], "w", 300)).incrementAssumed).toBe(true);
  });
  it("returns a reason when there are no clocks", () => {
    const r = clockUse([mv(1, null), mv(2, undefined)], "w", 300);
    expect(r).toEqual({ none: true, reason: "no clock data in this game" });
  });
  it("returns nothing for a side without clocks even if the opponent has them", () => {
    expect(hasClockUse(clockUse([mv(1, null), mv(2, 290)], "w", 300))).toBe(false);
  });
  it("handles partial clocks: a gap makes the next time unknown, not wrong", () => {
    const u = get(clockUse([mv(1, 295), mv(3, null), mv(5, 250), mv(7, 240)], "w", 300));
    expect(u.user.moves.map((m) => m.spent)).toEqual([5, null, 10]);
    expect(u.user.totalSeconds).toBe(15);
  });
  it("without a starting clock the first move is unknown", () => {
    const u = get(clockUse([mv(1, 295), mv(3, 290)], "w", null));
    expect(u.user.moves.map((m) => m.spent)).toEqual([null, 5]);
  });
  it("drops an implausible first move (berserk-style data) and ignores NaN or negative clocks", () => {
    const u = get(clockUse([mv(1, 90), mv(3, 85), mv(5, Number.NaN), mv(7, -4)], "w", 180));
    expect(u.user.moves.map((m) => m.spent)).toEqual([null, 5]);
  });
});

describe("clockUse summary", () => {
  // White clocks: 300 start. Spent 5, 40 (blunder), 5, 10 (middlegame), 3 (endgame)
  const moves = [
    mv(1, 295, "best", "opening"), mv(2, 290, "good", "opening"),
    mv(3, 255, "blunder", "opening", "Qd2"), mv(4, 280),
    mv(5, 250, "good", "middlegame"), mv(6, 270),
    mv(7, 240, "good", "middlegame"), mv(8, 260),
    mv(9, 237, "inaccuracy", "endgame"), mv(10, 20),
  ];
  const u = get(clockUse(moves, "w", 300));
  it("totals, averages and ranks the slowest three", () => {
    expect(u.user.totalSeconds).toBe(63);
    expect(u.user.avgSeconds).toBeCloseTo(12.6);
    expect(u.user.slowest.map((s) => [s.moveNumber, s.spent])).toEqual([[2, 40], [4, 10], [1, 5]]);
  });
  it("splits time by phase", () => {
    const p = u.user.phaseShare!;
    expect(p.opening).toBeCloseTo(45 / 63);
    expect(p.opening + p.middlegame + p.endgame).toBeCloseTo(1);
  });
  it("counts long thinks that ended in a mistake", () => {
    expect(u.user.burnedOnMistakes).toBe(1);
  });
  it("finds where time trouble began (shared rule: 5% of 300s = 15s)", () => {
    const m2 = [mv(1, 100), mv(3, 30), mv(5, 14), mv(7, 10)];
    const t = get(clockUse(m2, "w", 300));
    expect(t.user.timeTroubleStartMove).toBe(3);
    expect(u.user.timeTroubleStartMove).toBeNull();
  });
  it("writes the plain summary and a tooltip", () => {
    const text = summaryText(u).join(" ");
    expect(text).toContain("You spent 1:03 of 5:00 by move 5");
    expect(text).toContain("Slowest: 2. Qd2 (40 s, a blunder).");
    expect(text).toContain("never got into time trouble");
    expect(tooltipText(u.user.moves[1])).toBe("Move 2. Qd2: 40 s (blunder) - 4:15 left");
  });
  it("coach sentence is one short sentence", () => {
    const s = coachClockSentence(u);
    expect(s).toContain("Time use: slowest 2. Qd2 40 s");
    expect(s.split("\n").length).toBe(1);
  });
  it("usedByMove picks the last move at or before n", () => {
    expect(usedByMove(u.user, 300, 3)).toEqual({ used: 50, moveNumber: 3 });
    expect(usedByMove(u.user, null, 3)).toBeNull();
  });
  it("formats durations", () => {
    expect(fmtDuration(72)).toBe("1:12");
  });
});

describe("chartLayout", () => {
  const u = get(clockUse([mv(1, 290), mv(2, 280), mv(3, 250), mv(4, 270), mv(5, 14)], "w", 300));
  it("scales bars to the slowest move and clock lines to the starting clock", () => {
    const c = chartLayout(u, 300, 100, 0);
    expect(c.bars).toHaveLength(3);
    expect(c.bars[2].h).toBe(100); // 236 s is the max
    expect(c.bars[0].h).toBeCloseTo((10 / 236) * 100);
    expect(c.slotWidth).toBe(100);
    expect(c.userClockPoints[0].y).toBeCloseTo(100 - (290 / 300) * 100);
    expect(c.opponentClockPoints).toHaveLength(2);
  });
  it("shades from the first time-trouble move to the end", () => {
    const c = chartLayout(u, 300, 100, 0);
    expect(c.troubleRegion).toEqual({ x: 200, width: 100 });
  });
  it("gives unknown times no bar and never divides by zero", () => {
    const g = get(clockUse([mv(1, 300)], "w", null));
    const c = chartLayout(g, 100, 50);
    expect(c.bars[0].h).toBe(0);
    expect(Number.isFinite(c.userClockPoints[0].y)).toBe(true);
  });
});
