import { describe, expect, it } from "vitest";
import type { GameRecord, TimeClass } from "./gameTypes";
import { buildWeeklyPlan, taskGoal, type PlanTask } from "./coachPlan";
import { computeInsights } from "./insights";
import { buildPlayerProfile, formatPlayerProfile } from "./playerProfile";
import { goalProgress, goalTitle, liveGoalExplanation, meetsGoalClock, playLink, suggestGoal, timeTroubleContrast, weekBounds } from "./timeControlGoal";

const NOW = new Date(2026, 5, 10, 12).getTime(); // Wed 10 Jun 2026, local
const DAY = 86_400_000;
let n = 0;
function game(timeClass: TimeClass, rating: number | null, o: Partial<GameRecord> = {}): GameRecord {
  n++;
  return {
    id: `lichess:${n}`, platform: "lichess", url: "", endTime: NOW - (n % 20) * DAY / 4, timeClass,
    initialSeconds: { bullet: 60, blitz: 300, rapid: 600, classical: 1800, daily: null, unknown: null }[timeClass],
    rated: true, white: { name: "me", rating }, black: { name: "x", rating: 1500 }, playerColor: "w", outcome: "win",
    termination: "", eco: null, openingName: null, pgn: "", analysis: null, ...o,
  } as GameRecord;
}
const many = (k: number, tc: TimeClass, rating: number | null, o: Partial<GameRecord> = {}) => Array.from({ length: k }, () => game(tc, rating, o));

describe("suggestGoal", () => {
  it("is null with no games", () => expect(suggestGoal([], { now: NOW })).toBeNull());

  it("picks the stronger rapid class and quotes real numbers", () => {
    const g = suggestGoal([...many(78, "bullet", 1187), ...many(22, "rapid", 1752)], { now: NOW })!;
    expect(g).toMatchObject({ timeClass: "rapid", target: 3, minSeconds: 600 });
    expect(g.explain).toContain("What we see: Your rapid rating (1752) is 565 points above your bullet rating (1187), from 22 rated rapid games, and 78% of your games are bullet.");
    // The reasoning, not just the numbers.
    expect(g.explain).toContain("Why this class: That usually means bullet is holding your results below what you play when you have time to think");
    expect(g.explain).toContain("Bullet games also get no performance estimate");
    expect(g.explain).toContain("What it gives you: 3 rapid games (10+0 or longer) this week");
    expect(g.explain).toContain("rapid is the longest class where you have a clear lead over bullet");
    expect(g.explain.split("\n\n")).toHaveLength(3);
  });

  it("goes bullet to blitz when nothing is stronger, with a neutral sentence", () => {
    const g = suggestGoal(many(10, "bullet", 1500), { now: NOW })!;
    expect(g.timeClass).toBe("blitz");
    expect(g.maxSeconds).toBe(480);
    expect(g.explain).not.toMatch(/points above/);
    expect(g.explain).toContain("100% of your games are bullet");
    expect(g.explain).toContain("blitz is the next step up from bullet");
    expect(g.explain).toContain("Bullet leaves little time to calculate");
  });

  it("mostly blitz with a strong rapid class picks rapid; a weak one still goes to rapid neutrally", () => {
    const strong = suggestGoal([...many(40, "blitz", 1400), ...many(5, "rapid", 1600)], { now: NOW })!;
    expect(strong.timeClass).toBe("rapid");
    expect(strong.explain).toContain("200 points above your blitz rating (1400)");
    const weak = suggestGoal([...many(40, "blitz", 1400), ...many(5, "rapid", 1450)], { now: NOW })!;
    expect(weak.timeClass).toBe("rapid");
    expect(weak.explain).not.toMatch(/points above/);
  });

  it("needs 3 rated games in the stronger class to claim a rating gap", () => {
    const g = suggestGoal([...many(40, "bullet", 1200), ...many(2, "classical", 1800), ...many(5, "blitz", 1500)], { now: NOW })!;
    expect(g.timeClass).toBe("blitz"); // classical has only 2 rated games; blitz 300 points up wins
    expect(g.explain).toContain("300 points above your bullet rating (1200)");
  });

  it("works with no rated data (no rating claims)", () => {
    const g = suggestGoal(many(12, "blitz", null, { rated: false }), { now: NOW })!;
    expect(g.timeClass).toBe("rapid");
    expect(g.explain).not.toMatch(/rating/);
    expect(g.explain).toContain("rapid is the next step up from blitz");
  });

  it("rapid players get longer rapid (15+0) unless they play classical", () => {
    const r = suggestGoal(many(10, "rapid", 1500), { now: NOW })!;
    expect(r).toMatchObject({ timeClass: "rapid", minSeconds: 900 });
    const c = suggestGoal([...many(10, "rapid", 1500), ...many(3, "classical", 1500)], { now: NOW })!;
    expect(c.timeClass).toBe("classical");
  });

  it("target is 3 for 5+ games a week and 2 below that", () => {
    const busy = Array.from({ length: 24 }, (_, i) => game("blitz", 1500, { endTime: NOW - i * DAY }));
    const light = Array.from({ length: 12 }, (_, i) => game("blitz", 1500, { endTime: NOW - i * 2 * DAY }));
    const old = Array.from({ length: 30 }, () => game("blitz", 1500, { endTime: NOW - 100 * DAY }));
    expect(suggestGoal(busy, { now: NOW })!.target).toBe(3);
    expect(suggestGoal(light, { now: NOW })!.target).toBe(2);
    expect(suggestGoal(old, { now: NOW })!.target).toBe(2);
  });

  it("is deterministic", () => {
    const gs = [...many(30, "bullet", 1200), ...many(6, "rapid", 1700)];
    expect(suggestGoal(gs, { now: NOW })).toEqual(suggestGoal([...gs], { now: NOW }));
  });
});

describe("minimum base time", () => {
  it("rapid needs 10+0, blitz 3 to 8 minutes, unknown clock trusts the class", () => {
    expect(meetsGoalClock({ initialSeconds: 599 }, { minSeconds: 600 })).toBe(false);
    expect(meetsGoalClock({ initialSeconds: 600 }, { minSeconds: 600 })).toBe(true);
    expect(meetsGoalClock({ initialSeconds: 179 }, { minSeconds: 180, maxSeconds: 480 })).toBe(false);
    expect(meetsGoalClock({ initialSeconds: 480 }, { minSeconds: 180, maxSeconds: 480 })).toBe(true);
    expect(meetsGoalClock({ initialSeconds: 481 }, { minSeconds: 180, maxSeconds: 480 })).toBe(false);
    expect(meetsGoalClock({ initialSeconds: null }, { minSeconds: 600 })).toBe(true);
  });
  it("titles come from the goal", () => {
    expect(goalTitle({ timeClass: "rapid", target: 3, minSeconds: 600 })).toBe("Play 3 rapid games (10+0 or longer)");
    expect(goalTitle({ timeClass: "blitz", target: 2, minSeconds: 180, maxSeconds: 480 })).toBe("Play 2 blitz games (between 3 and 8 minutes each)");
  });
});

describe("goalProgress", () => {
  const goal = { timeClass: "rapid" as const, target: 3, minSeconds: 600 };
  const wk = weekBounds("2026-06-08"); // Monday
  const at = (t: number, o: Partial<GameRecord> = {}) => game("rapid", 1500, { endTime: t, ...o });

  it("counts at Monday 00:00 and Sunday 23:59, not before or at next Monday 00:00", () => {
    const gs = [at(wk.start - 1), at(wk.start), at(new Date(2026, 5, 14, 23, 59).getTime()), at(wk.end)];
    const p = goalProgress(goal, gs, wk.start, wk.end);
    expect(p.done).toBe(2);
    expect(p.remaining).toBe(1);
    expect(p.complete).toBe(false);
  });
  it("ignores other classes, too-short clocks, and completes at the target", () => {
    const gs = [at(wk.start + 1), at(wk.start + 2), at(wk.start + 3), at(wk.start + 4, { initialSeconds: 300 }), game("blitz", 1500, { endTime: wk.start + 5 })];
    const p = goalProgress(goal, gs, wk.start, wk.end);
    expect(p).toMatchObject({ done: 3, remaining: 0, complete: true });
    expect(p.gamesCounted).toHaveLength(3);
  });
  it("counts local engine games with a class, rated or not", () => {
    const p = goalProgress(goal, [at(wk.start + 9, { platform: "local", rated: false })], wk.start, wk.end);
    expect(p.done).toBe(1);
  });
  it("week bounds are calendar dates (a DST week is not 168 hours)", () => {
    const b = weekBounds("2026-03-09"); // US DST starts 8 Mar 2026; also check the week containing a change
    const c = weekBounds("2026-03-02");
    expect(new Date(b.start).getDay()).toBe(1);
    expect(new Date(c.end).getHours()).toBe(0);
    expect(new Date(c.end).getDate()).toBe(9);
    expect(new Date(c.end).getDay()).toBe(1);
    const d = weekBounds("2026-10-26"); // EU DST ends 25 Oct; US 1 Nov
    expect(new Date(d.end).getHours()).toBe(0);
    expect(new Date(d.end).getDay()).toBe(1);
  });
});

describe("plan integration", () => {
  const ins = computeInsights([]);
  it("legacy play task has no goal", () => {
    const legacy: PlanTask = { id: "2026-01-05:play", day: 5, kind: "play", focusId: "hung_material", title: "Play 3 games at 15+10 or slower", detail: "", target: 3 };
    expect(taskGoal(legacy)).toBeNull();
  });
  it("a goal task round-trips through taskGoal", () => {
    const t: PlanTask = { id: "x:play", day: 5, kind: "play", focusId: "hung_material", title: "", detail: "", target: 2, goalClass: "blitz", goalMinSeconds: 180, goalMaxSeconds: 480 };
    expect(taskGoal(t)).toEqual({ timeClass: "blitz", target: 2, minSeconds: 180, maxSeconds: 480 });
  });
  it("buildWeeklyPlan with no focus areas adds no play task", () => {
    expect(buildWeeklyPlan(ins, null, [], suggestGoal(many(5, "bullet", 1500), { now: NOW })).tasks).toHaveLength(0);
  });
  it("links: Lichess preferred, Chess.com otherwise, none with no accounts", () => {
    expect(playLink({ chesscomUsername: "a", lichessUsername: "b" })?.url).toBe("https://lichess.org/");
    expect(playLink({ chesscomUsername: "a", lichessUsername: " " })?.url).toBe("https://www.chess.com/play/online");
    expect(playLink({ chesscomUsername: "", lichessUsername: "" })).toBeNull();
  });
  it("the profile gets one short goal line", () => {
    const wk = weekBounds("2026-06-08");
    const gs = [game("rapid", 1500, { endTime: wk.start + 5 })];
    const goal = { timeClass: "rapid" as const, target: 3, minSeconds: 600 };
    const text = formatPlayerProfile(buildPlayerProfile(gs, { weeklyGoal: { goal, weekKey: "2026-06-08" } }));
    expect(text).toContain("Weekly goal: 1/3 rapid games done.");
    expect(formatPlayerProfile(buildPlayerProfile(gs))).not.toContain("Weekly goal");
  });
});


describe("explainGoal and the time-trouble contrast", () => {
  const analysed = (tc: TimeClass, rushed: number, calm: number): GameRecord => {
    const mk = (clock: number) => ({ color: "w", grade: "mistake", clock, ply: 1, uci: "e2e4", bestMoveUci: "d2d4" });
    return {
      ...game(tc, 1400),
      playerColor: "w",
      initialSeconds: tc === "bullet" ? 60 : 300,
      analysis: { moves: [...Array.from({ length: rushed }, () => mk(2)), ...Array.from({ length: calm }, () => mk(50))] },
    } as unknown as GameRecord;
  };

  it("reports the share of mistakes made with almost no clock, only with enough mistakes and a clear gap", () => {
    const c = timeTroubleContrast([analysed("bullet", 8, 4), analysed("blitz", 1, 11)], "bullet", "blitz");
    expect(c).toMatchObject({ from: "bullet", to: "blitz" });
    expect(c!.fromShare).toBeCloseTo(8 / 12);
    expect(c!.toShare).toBeCloseTo(1 / 12);
    // Too few mistakes in one class, or no gap: nothing to claim.
    expect(timeTroubleContrast([analysed("bullet", 8, 4), analysed("blitz", 1, 3)], "bullet", "blitz")).toBeNull();
    expect(timeTroubleContrast([analysed("bullet", 6, 6), analysed("blitz", 6, 6)], "bullet", "blitz")).toBeNull();
  });

  it("adds the clock evidence to the explanation when it exists", () => {
    const games = [analysed("bullet", 8, 4), analysed("blitz", 1, 11), ...many(30, "bullet", 1187), ...many(8, "blitz", 1461)];
    const g = suggestGoal(games, { now: NOW })!;
    expect(g.explain).toContain("67% of your bullet mistakes came with almost no clock left, against 8% in blitz.");
  });

  it("says why the count is 3 or 2", () => {
    const busy = suggestGoal(many(30, "bullet", 1500, { endTime: NOW - 86_400_000 }), { now: NOW })!;
    expect(busy.explain).toContain("a modest share");
    const light = suggestGoal(many(3, "bullet", 1500, { endTime: NOW - 86_400_000 }), { now: NOW })!;
    expect(light.explain).toContain("a light target");
  });
});

describe("liveGoalExplanation", () => {
  const goal = { timeClass: "blitz" as const, target: 3, minSeconds: 180, maxSeconds: 480 };
  it("replaces a stale stored text with the current numbers, in three paragraphs", () => {
    const stale = "68% of your games are bullet.";
    const games = [...many(34, "bullet", 1187), ...many(19, "blitz", 1461)];
    const text = liveGoalExplanation(goal, games, { now: NOW })!;
    expect(text).not.toBe(stale);
    expect(text).toContain("64% of your games are bullet");
    expect(text.split("\n\n")).toHaveLength(3);
    expect(text).toContain("3 blitz games (between 3 and 8 minutes each)");
  });
  it("is null with no games so callers can fall back to the stored text", () => {
    expect(liveGoalExplanation(goal, [], { now: NOW })).toBeNull();
  });
});
