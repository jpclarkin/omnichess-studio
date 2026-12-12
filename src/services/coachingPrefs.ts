/**
 * Coaching preferences: how much time the user can practise, and which adaptive
 * behaviours they want the app to manage ("auto") or fix themselves ("manual").
 *
 * Stored in this browser (localStorage); mirrored to the user's own Supabase project
 * only when they turn on cloud sync (see coachingPrefsSync.ts). Later phases read these;
 * nothing consumes them yet. Every adaptive area can be overridden by hand.
 *
 * `availability.source` is "manual" today. A later calendar integration can set it to
 * "calendar" and fill `availability.minutes` from free time, using the same shape.
 */

/**
 * The Preferences button and dialog are hidden while nothing reads the preferences (they ask for effort with no
 * payoff). Storage, cloud sync and the dialog code stay; flip this to bring the entry points back.
 */
export const PREFERENCES_UI_ENABLED = false;

export const PREFS_KEY = "omnichess_coaching_prefs_v1";
/** Where a local copy is parked when a cloud copy replaces preferences that were saved without a timestamp. */
export const PREFS_BACKUP_KEY = "omnichess_coaching_prefs_backup_v1";

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const DEFAULT_DAILY_MINUTES = 60;
export const MAX_DAILY_MINUTES = 240;

export type AdaptMode = "auto" | "manual";
export type AdaptArea = "schedule" | "reviews" | "botLevel" | "puzzles";
export const ADAPT_AREAS: AdaptArea[] = ["schedule", "reviews", "botLevel", "puzzles"];

export type AvailabilitySource = "manual" | "calendar";
export type FavouriteTimeControl = "bullet" | "blitz" | "rapid" | "classical";
export const FAVOURITE_TIME_CONTROLS: FavouriteTimeControl[] = ["bullet", "blitz", "rapid", "classical"];

export const RATING_RANGE = { min: 400, max: 3200 } as const;
export const DRILL_CAP_RANGE = { min: 0, max: 200 } as const;

export interface CoachingPrefs {
  version: 1;
  availability: {
    source: AvailabilitySource;
    /** Minutes available per weekday, Monday first. Always 7 entries. */
    minutes: number[];
  };
  favouriteTimeControl: FavouriteTimeControl | null;
  targetRating: number | null;
  /** "auto": the app decides. "manual": the matching value in `manual` (or the grid) is used as set. */
  adaptation: Record<AdaptArea, AdaptMode>;
  manual: {
    /** Used when `adaptation.reviews` is manual: at most this many drill reviews per day. */
    drillsPerDayCap: number | null;
    /** Used when `adaptation.botLevel` is manual: the engine Elo to play against. */
    botElo: number | null;
    /** Used when `adaptation.puzzles` is manual: the puzzle rating to aim for. */
    puzzleRating: number | null;
  };
  /** ms since epoch of the last change; 0 = never saved (defaults). Used to pick the newer copy across devices. */
  updatedAt: number;
}

export function defaultPrefs(): CoachingPrefs {
  return {
    version: 1,
    availability: { source: "manual", minutes: WEEKDAY_LABELS.map(() => DEFAULT_DAILY_MINUTES) },
    favouriteTimeControl: null,
    targetRating: null,
    adaptation: { schedule: "auto", reviews: "auto", botLevel: "auto", puzzles: "auto" },
    manual: { drillsPerDayCap: null, botElo: null, puzzleRating: null },
    updatedAt: 0,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A whole number clamped to [min, max]; `fallback` when it isn't a finite number. Numeric strings are accepted. */
export function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function optionalInt(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = clampInt(v, min, max, Number.NaN);
  return Number.isNaN(n) ? null : n;
}

const mode = (v: unknown): AdaptMode => (v === "manual" ? "manual" : "auto");

/** Defensive parse of anything (stored JSON, a cloud row): unknown or invalid fields fall back to defaults. Never throws. */
export function parsePrefs(raw: unknown): CoachingPrefs {
  const d = defaultPrefs();
  if (!isObj(raw)) return d;
  const avail = isObj(raw.availability) ? raw.availability : {};
  const minutesIn = Array.isArray(avail.minutes) ? avail.minutes : [];
  const adapt = isObj(raw.adaptation) ? raw.adaptation : {};
  const man = isObj(raw.manual) ? raw.manual : {};
  const tc = FAVOURITE_TIME_CONTROLS.find((t) => t === raw.favouriteTimeControl) ?? null;
  const at = typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0 ? raw.updatedAt : 0;
  return {
    version: 1,
    availability: {
      source: avail.source === "calendar" ? "calendar" : "manual",
      minutes: d.availability.minutes.map((def, i) => clampInt(minutesIn[i], 0, MAX_DAILY_MINUTES, def)),
    },
    favouriteTimeControl: tc,
    targetRating: optionalInt(raw.targetRating, RATING_RANGE.min, RATING_RANGE.max),
    adaptation: {
      schedule: mode(adapt.schedule),
      reviews: mode(adapt.reviews),
      botLevel: mode(adapt.botLevel),
      puzzles: mode(adapt.puzzles),
    },
    manual: {
      drillsPerDayCap: optionalInt(man.drillsPerDayCap, DRILL_CAP_RANGE.min, DRILL_CAP_RANGE.max),
      botElo: optionalInt(man.botElo, RATING_RANGE.min, RATING_RANGE.max),
      puzzleRating: optionalInt(man.puzzleRating, RATING_RANGE.min, RATING_RANGE.max),
    },
    updatedAt: at,
  };
}

/** Practice target for the week, in minutes: the sum of the availability grid. */
export function weeklyTargetMinutes(p: CoachingPrefs): number {
  return p.availability.minutes.reduce((a, b) => a + b, 0);
}

/** Average minutes per day over the week (rounded). */
export function dailyAverageMinutes(p: CoachingPrefs): number {
  return Math.round(weeklyTargetMinutes(p) / 7);
}

/** "7h", "6h 30m", "45m". */
export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}

/** Same preferences ignoring the timestamp. */
export function samePrefs(a: CoachingPrefs, b: CoachingPrefs): boolean {
  return JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });
}

/** Set one weekday's minutes (clamped); returns a new object. A calendar-sourced grid becomes manual once edited. */
export function withDayMinutes(p: CoachingPrefs, day: number, value: unknown): CoachingPrefs {
  if (!Number.isInteger(day) || day < 0 || day > 6) return p;
  const minutes = p.availability.minutes.slice();
  minutes[day] = clampInt(value, 0, MAX_DAILY_MINUTES, minutes[day]);
  return { ...p, availability: { source: "manual", minutes } };
}

// ---- Persistence ----

const listeners = new Set<(origin: "local" | "cloud") => void>();

/** Called after stored preferences change (saved here, or replaced by a cloud copy). */
export function subscribeCoachingPrefs(fn: (origin: "local" | "cloud") => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function loadCoachingPrefs(): CoachingPrefs {
  try {
    return parsePrefs(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null"));
  } catch {
    return defaultPrefs();
  }
}

/** Store preferences with an explicit change time. Returns an error message, or null on success. */
export function saveCoachingPrefsAt(prefs: CoachingPrefs, at: number, origin: "local" | "cloud" = "local"): string | null {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...parsePrefs(prefs), updatedAt: at }));
  } catch {
    return "Couldn't save to browser storage (it may be full or disabled).";
  }
  listeners.forEach((fn) => fn(origin));
  return null;
}

/** Save an edit made by the user now. Returns an error message, or null. */
export function saveCoachingPrefs(prefs: CoachingPrefs): string | null {
  return saveCoachingPrefsAt(prefs, Date.now());
}

/** Keep preferences that a cloud copy is about to replace. Best effort. */
export function backupCoachingPrefs(prefs: CoachingPrefs): void {
  try {
    localStorage.setItem(PREFS_BACKUP_KEY, JSON.stringify(prefs));
  } catch {
    /* best effort */
  }
}
