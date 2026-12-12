import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PREFS_KEY,
  clampInt,
  dailyAverageMinutes,
  defaultPrefs,
  formatMinutes,
  loadCoachingPrefs,
  parsePrefs,
  samePrefs,
  saveCoachingPrefs,
  saveCoachingPrefsAt,
  subscribeCoachingPrefs,
  weeklyTargetMinutes,
  withDayMinutes,
} from "../services/coachingPrefs";

function stubStorage(initial: Record<string, string> = {}) {
  const store = { ...initial };
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  });
  return store;
}

describe("defaults and derived values", () => {
  it("defaults to 60 minutes every day, all areas automatic", () => {
    const d = defaultPrefs();
    expect(d.availability.minutes).toEqual([60, 60, 60, 60, 60, 60, 60]);
    expect(d.availability.source).toBe("manual");
    expect(Object.values(d.adaptation).every((m) => m === "auto")).toBe(true);
    expect(weeklyTargetMinutes(d)).toBe(420);
    expect(dailyAverageMinutes(d)).toBe(60);
    expect(d.updatedAt).toBe(0);
  });
  it("derives the weekly target from the grid", () => {
    const p = withDayMinutes(withDayMinutes(defaultPrefs(), 0, 0), 5, 120);
    expect(weeklyTargetMinutes(p)).toBe(420 - 60 + 60);
    expect(dailyAverageMinutes(p)).toBe(60);
  });
  it("formats minutes", () => {
    expect(formatMinutes(420)).toBe("7h");
    expect(formatMinutes(390)).toBe("6h 30m");
    expect(formatMinutes(45)).toBe("45m");
  });
});

describe("parsePrefs", () => {
  it("returns defaults for garbage", () => {
    for (const bad of [null, undefined, 5, "x", [], { availability: 7 }]) expect(parsePrefs(bad)).toEqual(defaultPrefs());
  });
  it("clamps, pads and repairs fields", () => {
    const p = parsePrefs({
      availability: { source: "calendar", minutes: [999, -5, "30", "abc", null] },
      favouriteTimeControl: "blitz",
      targetRating: 99999,
      adaptation: { schedule: "manual", reviews: "nonsense" },
      manual: { drillsPerDayCap: 12.6, botElo: "1500", puzzleRating: -1 },
      updatedAt: 123,
    });
    expect(p.availability.source).toBe("calendar");
    expect(p.availability.minutes).toEqual([240, 0, 30, 60, 60, 60, 60]);
    expect(p.favouriteTimeControl).toBe("blitz");
    expect(p.targetRating).toBe(3200);
    expect(p.adaptation).toEqual({ schedule: "manual", reviews: "auto", botLevel: "auto", puzzles: "auto" });
    expect(p.manual).toEqual({ drillsPerDayCap: 13, botElo: 1500, puzzleRating: 400 });
    expect(p.updatedAt).toBe(123);
  });
  it("rejects unknown time controls and ignores extra minutes", () => {
    const p = parsePrefs({ favouriteTimeControl: "daily", availability: { minutes: [1, 2, 3, 4, 5, 6, 7, 8, 9] } });
    expect(p.favouriteTimeControl).toBeNull();
    expect(p.availability.minutes).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("is idempotent", () => {
    const once = parsePrefs({ targetRating: 1700, updatedAt: 5 });
    expect(parsePrefs(once)).toEqual(once);
  });
});

describe("clampInt and edits", () => {
  it("clamps and falls back", () => {
    expect(clampInt("12", 0, 10, 3)).toBe(10);
    expect(clampInt("", 0, 10, 3)).toBe(3);
    expect(clampInt(NaN, 0, 10, 3)).toBe(3);
    expect(clampInt(4.5, 0, 10, 3)).toBe(5);
  });
  it("editing a day makes the source manual and ignores bad days", () => {
    const cal = { ...defaultPrefs(), availability: { source: "calendar" as const, minutes: [60, 60, 60, 60, 60, 60, 60] } };
    expect(withDayMinutes(cal, 2, 45).availability).toEqual({ source: "manual", minutes: [60, 60, 45, 60, 60, 60, 60] });
    expect(withDayMinutes(cal, 9, 45)).toBe(cal);
  });
  it("samePrefs ignores the timestamp", () => {
    expect(samePrefs({ ...defaultPrefs(), updatedAt: 5 }, defaultPrefs())).toBe(true);
    expect(samePrefs(withDayMinutes(defaultPrefs(), 0, 10), defaultPrefs())).toBe(false);
  });
});

describe("storage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads defaults from empty or corrupt storage", () => {
    stubStorage();
    expect(loadCoachingPrefs()).toEqual(defaultPrefs());
    stubStorage({ [PREFS_KEY]: "{not json" });
    expect(loadCoachingPrefs()).toEqual(defaultPrefs());
  });
  it("round-trips with a timestamp and notifies subscribers with the origin", () => {
    const store = stubStorage();
    const seen: string[] = [];
    const off = subscribeCoachingPrefs((o) => seen.push(o));
    expect(saveCoachingPrefsAt(withDayMinutes(defaultPrefs(), 1, 90), 500)).toBeNull();
    expect(saveCoachingPrefsAt(defaultPrefs(), 600, "cloud")).toBeNull();
    off();
    expect(saveCoachingPrefs(defaultPrefs())).toBeNull();
    expect(seen).toEqual(["local", "cloud"]);
    expect(JSON.parse(store[PREFS_KEY]).updatedAt).toBeGreaterThan(600);
  });
  it("reports a storage failure instead of throwing", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("full"); } });
    expect(saveCoachingPrefs(defaultPrefs())).toMatch(/Couldn't save/);
  });
});
