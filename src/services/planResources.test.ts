import { describe, expect, it } from "vitest";
import {
  biggestMistakePly, firstMistakePly, pickResource, resolveLegacyLessonTask, resolveLegacyPlan, withTaskPlies,
  type FocusArea, type FocusId, type PlanTask, type WeeklyPlan,
} from "./coachPlan";
import { taskLabel } from "./planCalendar";
import { formatNextReview } from "./drillFilter";
import type { MistakeExample } from "./insights";

const FOCI: FocusId[] = ["hung_material", "missed_tactic", "mates", "opening", "endgame", "positional", "time_trouble", "conversion"];
const mk = (gameId: string, ply: number, winDrop: number): MistakeExample => ({ id: `${gameId}#${ply}`, gameId, ply, winDrop } as MistakeExample);

describe("pickResource", () => {
  it("returns a free article or video with a url for every focus, deterministically", () => {
    for (const f of FOCI) {
      const r = pickResource(f, "2026-12-07")!;
      expect(r, f).toBeTruthy();
      expect(["article", "video"]).toContain(r.kind);
      expect(r.free).toBe(true);
      expect(r.url).toMatch(/^https:/);
      expect(pickResource(f, "2026-12-07")!.id).toBe(r.id);
    }
  });
  it("avoids sources already used", () => {
    const first = pickResource("hung_material", "k")!;
    expect(pickResource("hung_material", "k", new Set([first.source]))!.source).not.toBe(first.source);
  });
});

describe("legacy lesson tasks", () => {
  const legacy: PlanTask = { id: "2026-12-07:hung_material:lesson", day: 0, kind: "lesson", focusId: "hung_material", title: "Read: Hung pieces", detail: "x" };
  it("resolves to a resource task with url, keeping the id", () => {
    const r = resolveLegacyLessonTask(legacy, "2026-12-07");
    expect(r.kind).toBe("resource");
    expect(r.url).toMatch(/^https:/);
    expect(r.id).toBe(legacy.id);
    expect(r.title).toMatch(/^(Read|Watch): .+ \(.+\)$/);
  });
  it("leaves other tasks alone", () => {
    const t = { ...legacy, kind: "drills" as const };
    expect(resolveLegacyLessonTask(t, "k")).toBe(t);
    const plan = { weekKey: "k", generatedAt: 0, focus: [], tasks: [t], done: {} } as WeeklyPlan;
    expect(resolveLegacyPlan(plan)).toBe(plan);
  });
  it("plan resolution uses distinct sources across focus areas", () => {
    const focus = ["hung_material", "missed_tactic", "mates"].map((id) => ({ id, title: id }) as FocusArea);
    const tasks = focus.map((f, i) => ({ ...legacy, id: `k:${f.id}:lesson`, focusId: f.id, day: i }));
    const out = resolveLegacyPlan({ weekKey: "k", generatedAt: 0, focus, tasks, done: {} });
    expect(out.tasks.every((t) => t.kind === "resource" && t.url)).toBe(true);
    expect(new Set(out.tasks.map((t) => t.url)).size).toBe(3);
  });
});

describe("review plies", () => {
  const ms = [mk("g1", 10, 20), mk("g1", 24, 60), mk("g1", 30, 40), mk("g2", 5, 90)];
  it("picks biggest and first mistakes", () => {
    expect(biggestMistakePly(ms, "g1")).toBe(24);
    expect(firstMistakePly(ms, "g1")).toBe(10);
    expect(biggestMistakePly(ms, "none")).toBeUndefined();
  });
  it("fills ply on older plans only where missing", () => {
    const base = { day: 0, focusId: "hung_material" as FocusId, title: "t", detail: "" };
    const plan: WeeklyPlan = { weekKey: "k", generatedAt: 0, focus: [], done: {}, tasks: [
      { ...base, id: "a", kind: "review", gameId: "g1" }, { ...base, id: "b", kind: "opening", gameId: "g1" },
      { ...base, id: "c", kind: "review", gameId: "g1", ply: 3 }, { ...base, id: "d", kind: "review", gameId: "zz" },
    ] };
    const out = withTaskPlies(plan, ms);
    expect(out.tasks.map((t) => t.ply)).toEqual([24, 10, 3, undefined]);
    expect(withTaskPlies(out, ms)).toBe(out);
  });
});

describe("labels and review wording", () => {
  it("does not double the verb", () => {
    expect(taskLabel("Read", "Read: Managing the clock")).toBe("Read: Managing the clock");
    expect(taskLabel("Open", "Read: Managing the clock")).toBe("Open: Read: Managing the clock");
    expect(taskLabel("Start", "Solve 6 positions")).toBe("Start: Solve 6 positions");
  });
  it("within the hour only for attempted drills", () => {
    const now = new Date(2026, 11, 11, 9, 0).getTime();
    expect(formatNextReview(now + 600_000, now)).toBe("within the hour");
    expect(formatNextReview(now + 600_000, now, false)).toMatch(/^today at /);
  });
});
