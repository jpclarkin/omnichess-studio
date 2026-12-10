import { describe, expect, it } from "vitest";
import { solvedThisWeek } from "../services/coachPlan";

describe("solvedThisWeek counts any solve", () => {
  const week = "2026-12-07";
  const start = new Date(week + "T00:00:00").getTime();
  const base = { attempts: 1, solved: 0, box: 0, dueAt: 0 };
  const ids = new Set(["a", "b", "c", "d"]);

  it("counts a drill solved after a wrong first try or a hint", () => {
    const progress = {
      a: { ...base, lastAt: start + 1, lastCorrect: false, lastSolvedAt: start + 5 },
      b: { ...base, lastAt: start + 1, lastCorrect: true },
    };
    expect(solvedThisWeek(progress, ids, week)).toBe(2);
  });

  it("ignores drills never solved, solved before this week, or outside the plan's area", () => {
    const progress = {
      c: { ...base, lastAt: start + 1, lastCorrect: false },
      d: { ...base, lastAt: start - 10, lastCorrect: false, lastSolvedAt: start - 5 },
      z: { ...base, lastAt: start + 1, lastCorrect: true, lastSolvedAt: start + 2 },
    };
    expect(solvedThisWeek(progress, ids, week)).toBe(0);
  });
});
