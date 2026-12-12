import { describe, expect, it } from "vitest";
import { patternPriorityNotes, solvedThisWeek, type FocusArea } from "../services/coachPlan";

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

describe("patternPriorityNotes (R13-11)", () => {
  const pat = (id: string, trend: "improving" | "worsening" | "unknown"): FocusArea =>
    ({ id, title: `T ${id}`, evidence: "", severity: 1, lessonId: "hanging_pieces", drillTypes: [], pattern: { patternId: "p", explanation: "", lift: 2, rate: 0.2, baselineRate: 0.1, costPct: 300, mistakes: 9, games: 5, share: 0.1, reliability: "medium", trend } }) as unknown as FocusArea;
  it("lists only pattern priorities, in plan order, with trend words", () => {
    const focus = [pat("pattern:x:a", "worsening"), { ...pat("hanging_pieces", "unknown"), pattern: undefined } as FocusArea, pat("pattern:x:b", "unknown")];
    const notes = patternPriorityNotes(focus, ["pattern:x:b", "hanging_pieces", "pattern:x:a"]);
    expect(notes.map((n) => n.id)).toEqual(["pattern:x:b", "pattern:x:a"]);
    expect(notes[1].trend).toBe("Getting worse");
    expect(notes[0].trend).toBe("no trend yet");
  });
  it("is empty without a saved plan", () => {
    expect(patternPriorityNotes(undefined, ["pattern:x:a"])).toEqual([]);
  });
});
