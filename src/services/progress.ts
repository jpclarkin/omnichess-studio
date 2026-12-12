/**
 * Progress: is each improvement area actually getting better?
 *
 * Every metric is a RATE PER OPPORTUNITY measured on the user's own moves in analyzed games, and the
 * comparison is always against the user's OWN earlier games in ONE time control (never across time
 * controls, never against other players). Pure functions of the stored games (and, for the practice
 * side, the local practice log); nothing here touches the engine, grading thresholds or stored analysis.
 *
 * Windows. `current` = the most recent `w` analyzed games of the chosen time control, where
 * w = min(window (default 25), floor(N / 2)) and N is the number of analyzed games in that time control.
 * Both windows need at least MIN_WINDOW_GAMES (15) games. `baseline` = the `w` games before the current
 * window, unless a priority anchor (when the area became a Plan priority) leaves at least 15 games before it,
 * in which case the baseline is the `w` games before the anchor (never overlapping the current window).
 *
 * Intervals (90%, z = 1.645):
 *  - Rate metrics (x events in n opportunities): each window gets a Wilson score interval. Moves inside one
 *    game are not independent, so n is shrunk to n / deff where deff = max(1, cluster-robust variance /
 *    binomial variance) from the per-game ratio estimator. The DIFFERENCE between windows is
 *    (p2 - p1) +- z * sqrt(v1 + v2) with v_i = pt(1 - pt) / (n_i + z^2) * deff_i and pt the Wilson centre
 *    (x + z^2/2) / (n + z^2); this stays non-zero when a window has no events (a normal approximation to the
 *    difference of two proportions, with the Wilson centre so 0 events is not "perfectly certain").
 *  - Per-game mean metrics (mates per game, accuracy, expected score): mean +- t * sd / sqrt(n) per window and
 *    Welch's interval for the difference (t from a small-df correction of z, df = min(n1, n2) - 1).
 * Verdict: 'improving' / 'worse' only when the interval for the difference excludes 0 in that direction AND
 * the relative change is at least MIN_RELATIVE_CHANGE (10%); otherwise 'no_clear_change'. Too few games or
 * opportunities in either window gives 'not_enough_data'.
 */
import { scoreToCp } from "../engine/grading";
import { isEngineTopFlagged } from "../engine/gradeDisplay";
import type { GameRecord } from "./gameTypes";
import { MISTAKE_GRADES, classifyMistake, isTimeTrouble, type MistakeExample } from "./insights";
import { AHEAD_CP, wasAhead, type WeeklyPlan } from "./coachPlan";
import { expectedScoreAfterMove12 } from "./openingExpected";
import { isPatternFocusId, type StaticFocusId } from "./patternFocus";
import { tcKeyOf, TC_KEYS, TC_LABELS, type TcFilter, type TcKey } from "./timeControlFilter";
import type { PracticeEvent } from "./practiceLog";

export type ProgressAreaId = StaticFocusId | "overall";
export type ProgressVerdict = "improving" | "no_clear_change" | "worse" | "not_enough_data";

/** Games per window by default, and the minimum per side. */
export const DEFAULT_WINDOW = 25;
export const MIN_WINDOW_GAMES = 15;
/** z for a two-sided 90% interval. */
export const Z90 = 1.6449;
export const INTERVAL_LEVEL = 0.9;
/** A change smaller than this (relative to the baseline) is never called a verdict, however large the sample. */
export const MIN_RELATIVE_CHANGE = 0.1;
/** Most points in a sparkline series. */
export const MAX_SERIES_POINTS = 8;

/** Display order of the areas. */
export const PROGRESS_AREAS: readonly ProgressAreaId[] = ["hung_material", "missed_tactic", "mates", "opening", "endgame", "positional", "time_trouble", "conversion", "overall"];

export const AREA_NAMES: Record<ProgressAreaId, string> = {
  hung_material: "Hanging pieces",
  missed_tactic: "Missed tactics",
  mates: "Checkmates",
  opening: "Opening",
  endgame: "Endgame",
  positional: "Positional play",
  time_trouble: "Time trouble",
  conversion: "Converting wins",
  overall: "Overall accuracy",
};

/**
 * Graduation thresholds, in the metric's display units: an area is "mastered" when the primary rate is
 * below (lower-is-better metrics) or above (higher-is-better) the value in the current window AND the
 * window before it. Advisory only. `overall` has none.
 */
export const GRADUATION_THRESHOLDS: Partial<Record<ProgressAreaId, { value: number; direction: "below" | "above" }>> = {
  hung_material: { value: 1.0, direction: "below" },
  missed_tactic: { value: 1.5, direction: "below" },
  mates: { value: 0.05, direction: "below" },
  opening: { value: 52, direction: "above" },
  endgame: { value: 2.0, direction: "below" },
  positional: { value: 2.0, direction: "below" },
  time_trouble: { value: 4, direction: "below" },
  conversion: { value: 85, direction: "above" },
};

/** Practice-side rules in one place. */
export const PRACTICE = {
  /** Attempts per comparison window (last N vs the N before). */
  window: 20,
  /** Smallest window that still allows a comparison. */
  minWindow: 10,
  /** Transfer flag: practice first-try accuracy up by this many points... */
  transferImprovePoints: 10,
  /** ...over at least this many attempts in total... */
  transferMinAttempts: 20,
  /** ...with at least this many analyzed games since practice began and no clear game improvement. */
  transferMinGamesSince: 30,
} as const;

// ---------------------------------------------------------------- per-game tallies

interface Tally {
  id: string;
  endTime: number;
  tc: TcKey;
  accuracy: number;
  score: number;
  ownMoves: number;
  hung: number;
  hungWinDrop: number;
  opportunities: number;
  missedTactic: number;
  mates: number;
  endgameMoves: number;
  endgameMistakes: number;
  positional: number;
  mistakes: number;
  clockMoves: number;
  ttMoves: number;
  ttMistakes: number;
  winDrop: number;
  expected: number | null;
  winning: boolean;
  converted: boolean;
}

const sideSign = (c: "w" | "b") => (c === "w" ? 1 : -1);
const scoreOf = (o: GameRecord["outcome"]) => (o === "win" ? 1 : o === "draw" ? 0.5 : 0);

const tallyCache = new WeakMap<GameRecord, Tally>();

/** One pass over a game's own moves, mirroring computeInsights (same grades, same engine-top skip, same classifier). */
function tallyOf(g: GameRecord): Tally {
  const hit = tallyCache.get(g);
  if (hit) return hit;
  const a = g.analysis!;
  const s = sideSign(g.playerColor);
  const t: Tally = {
    id: g.id, endTime: g.endTime, tc: tcKeyOf(g.timeClass),
    accuracy: g.playerColor === "w" ? a.whiteAccuracy : a.blackAccuracy,
    score: scoreOf(g.outcome),
    ownMoves: 0, hung: 0, hungWinDrop: 0, opportunities: 0, missedTactic: 0, mates: 0, endgameMoves: 0, endgameMistakes: 0,
    positional: 0, mistakes: 0, clockMoves: 0, ttMoves: 0, ttMistakes: 0, winDrop: 0,
    expected: expectedScoreAfterMove12(a.moves, g.playerColor),
    winning: false, converted: false,
  };
  for (const m of a.moves) {
    if (m.color !== g.playerColor) continue;
    t.ownMoves++;
    t.winDrop += m.winDrop ?? 0;
    const phase = m.phase ?? "middlegame";
    if (phase === "endgame" && m.accuracy != null) t.endgameMoves++;
    const tt = m.clock != null && isTimeTrouble(m.clock, g.initialSeconds);
    if (m.clock != null) {
      t.clockMoves++;
      if (tt) t.ttMoves++;
    }
    // Opportunity proxy for missed tactics: the mover was not already winning or losing (|eval| < AHEAD_CP).
    const cpWhite = m.scoreBefore ? scoreToCp(m.scoreBefore) : m.evalBefore;
    const balanced = Number.isFinite(cpWhite) && Math.abs(cpWhite) < AHEAD_CP;
    if (balanced) t.opportunities++;
    if (!MISTAKE_GRADES.has(m.grade) || isEngineTopFlagged(m)) continue;
    const type = classifyMistake(m);
    t.mistakes++;
    if (tt) t.ttMistakes++;
    if (phase === "endgame") t.endgameMistakes++;
    if (type === "hung_material") { t.hung++; t.hungWinDrop += m.winDrop ?? 0; }
    else if (type === "missed_tactic" && balanced) t.missedTactic++;
    else if (type === "missed_mate" || type === "allowed_mate") t.mates++;
    else if (type === "positional") t.positional++;
  }
  const win = a.moves.some((m) => m.color === g.playerColor && ((s * m.evalAfter >= AHEAD_CP && Math.abs(m.evalAfter) < 9000) || (m.scoreAfter?.mate != null && m.scoreAfter.mate * s > 0)));
  t.winning = win;
  t.converted = win && g.outcome === "win";
  tallyCache.set(g, t);
  return t;
}

// ---------------------------------------------------------------- metric definitions

interface Term { id: string; label: string; unit: string; lowerIsBetter: boolean; scale: number; num: (t: Tally) => number; den: (t: Tally) => number }
interface MetricDef {
  id: string;
  label: string;
  unit: string;
  lowerIsBetter: boolean;
  /** One sentence: what is counted and the denominator. */
  description: string;
  kind: "ratio" | "mean";
  /** Display multiplier (100 = per 100 / percent). */
  scale: number;
  /** ratio: events and opportunities of one game. */
  num?: (t: Tally) => number;
  den?: (t: Tally) => number;
  /** mean: one value per game (null = game does not qualify). */
  value?: (t: Tally) => number | null;
  /** Smallest total opportunities (ratio) or qualifying games (mean) per window. */
  minSample: number;
  secondary?: Term[];
}

export interface MetricInfo { id: string; label: string; unit: string; lowerIsBetter: boolean; description: string; kind: "ratio" | "mean" }

const METRICS: Record<ProgressAreaId, MetricDef> = {
  hung_material: {
    id: "hung_material_per_100_moves", label: "hanging-piece mistakes per 100 moves", unit: "per 100 moves", lowerIsBetter: true,
    description: "Mistakes of type 'left material en prise' (same classifier and engine-top skip as Insights) per 100 of your own moves.",
    kind: "ratio", scale: 100, num: (t) => t.hung, den: (t) => t.ownMoves, minSample: 400,
    secondary: [{ id: "hung_win_cost", label: "win chance lost to hung pieces per game", unit: "points per game", lowerIsBetter: true, scale: 100, num: (t) => t.hungWinDrop, den: () => 1 }],
  },
  missed_tactic: {
    id: "missed_tactic_per_100_balanced_moves", label: "missed tactics per 100 moves in balanced positions", unit: "per 100 balanced moves", lowerIsBetter: true,
    description: "Missed-tactic mistakes per 100 of your own moves played from positions where you were not already winning or losing (|engine eval| under 3 pawns). This is a proxy: the number of real tactical chances is not stored.",
    kind: "ratio", scale: 100, num: (t) => t.missedTactic, den: (t) => t.opportunities, minSample: 400,
  },
  mates: {
    id: "mates_per_game", label: "missed or allowed checkmates per game", unit: "per game", lowerIsBetter: true,
    description: "Missed plus allowed checkmates (mistake types missed_mate and allowed_mate) per analyzed game.",
    kind: "mean", scale: 1, value: (t) => t.mates, minSample: MIN_WINDOW_GAMES,
  },
  opening: {
    id: "opening_expected_score", label: "expected score after move 12", unit: "% expected score", lowerIsBetter: false,
    description: "Your win probability after move 12 (ply 24, from the engine eval) averaged per game, over games that reach it.",
    kind: "mean", scale: 100, value: (t) => t.expected, minSample: 10,
    secondary: [{ id: "opening_gap", label: "actual score minus expected score", unit: "points", lowerIsBetter: false, scale: 100, num: (t) => (t.expected == null ? 0 : t.score - t.expected), den: (t) => (t.expected == null ? 0 : 1) }],
  },
  endgame: {
    id: "endgame_per_100_moves", label: "endgame mistakes per 100 endgame moves", unit: "per 100 endgame moves", lowerIsBetter: true,
    description: "Mistakes made in the endgame phase per 100 of your own endgame moves (phase as stored on each move).",
    kind: "ratio", scale: 100, num: (t) => t.endgameMistakes, den: (t) => t.endgameMoves, minSample: 150,
  },
  positional: {
    id: "positional_per_100_moves", label: "positional mistakes per 100 moves", unit: "per 100 moves", lowerIsBetter: true,
    description: "Mistakes of type 'positional / planning' (no material or mate involved, outside the opening and endgame phases) per 100 of your own moves.",
    kind: "ratio", scale: 100, num: (t) => t.positional, den: (t) => t.ownMoves, minSample: 400,
  },
  time_trouble: {
    id: "time_trouble_move_share", label: "share of moves played in time trouble", unit: "% of moves", lowerIsBetter: true,
    description: "Share of your moves with a recorded clock that were played under the relative time-trouble threshold (5% of the starting clock, 5 to 45 seconds).",
    kind: "ratio", scale: 100, num: (t) => t.ttMoves, den: (t) => t.clockMoves, minSample: 400,
    secondary: [{ id: "time_trouble_mistake_share", label: "share of mistakes made in time trouble", unit: "% of mistakes", lowerIsBetter: true, scale: 100, num: (t) => t.ttMistakes, den: (t) => t.mistakes }],
  },
  conversion: {
    id: "conversion_rate", label: "winning games converted", unit: "% of winning games", lowerIsBetter: false,
    description: "Of the games where the engine rated you +3 or better at some point (or a forced mate for you), the share you won.",
    kind: "ratio", scale: 100, num: (t) => (t.converted ? 1 : 0), den: (t) => (t.winning ? 1 : 0), minSample: 6,
  },
  overall: {
    id: "accuracy", label: "average accuracy", unit: "% accuracy", lowerIsBetter: false,
    description: "Your per-game accuracy (Lichess formula) averaged over the window.",
    kind: "mean", scale: 1, value: (t) => t.accuracy, minSample: MIN_WINDOW_GAMES,
    secondary: [{ id: "win_chance_loss", label: "win chance lost per move", unit: "points per move", lowerIsBetter: true, scale: 100, num: (t) => t.winDrop, den: (t) => t.ownMoves }],
  },
};

export function metricInfo(area: ProgressAreaId): MetricInfo {
  const { id, label, unit, lowerIsBetter, description, kind } = METRICS[area];
  return { id, label, unit, lowerIsBetter, description, kind };
}

export const isProgressArea = (id: string): id is ProgressAreaId => Object.prototype.hasOwnProperty.call(METRICS, id);

// ---------------------------------------------------------------- statistics

export interface Interval { lo: number; hi: number }

/** Wilson score interval for x of n (proportions in 0..1). */
export function wilsonInterval(x: number, n: number, z = Z90): Interval | null {
  if (n <= 0) return null;
  const p = x / n;
  const z2 = z * z;
  const d = 1 + z2 / n;
  const c = (p + z2 / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return { lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}

/** Two-sided 90% t critical value (z with a small-df correction; accurate to about 0.01 for df >= 10). */
export function tCritical90(df: number): number {
  if (df < 1) return Z90 * 3;
  const z = Z90;
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df);
}

/** Cohen's h for two proportions (signed, current minus baseline). */
export function cohensH(p1: number, p2: number): number {
  return 2 * Math.asin(Math.sqrt(p2)) - 2 * Math.asin(Math.sqrt(p1));
}

export function effectMagnitude(v: number): "negligible" | "small" | "medium" | "large" {
  const a = Math.abs(v);
  return a < 0.2 ? "negligible" : a < 0.5 ? "small" : a < 0.8 ? "medium" : "large";
}

export interface WindowStat {
  /** In display units (per 100, percent, per game ...); null when the window has no opportunities. */
  rate: number | null;
  /** Events (rate metrics) or the sum of per-game values (mean metrics). */
  numerator: number;
  /** Opportunities (rate metrics) or qualifying games (mean metrics). */
  denominator: number;
  /** Analyzed games in the window. */
  games: number;
  from: number | null;
  to: number | null;
  /** 90% interval in display units. */
  interval: Interval | null;
}

interface Internal {
  stat: WindowStat;
  /** Variance of the (raw-scale) estimate. */
  variance: number;
  /** Raw-scale value (proportion or mean) and the sample size/sd behind it. */
  raw: number | null;
  n: number;
  sd: number;
}

function windowBounds(w: readonly Tally[]): { from: number | null; to: number | null } {
  return w.length ? { from: w[0].endTime, to: w[w.length - 1].endTime } : { from: null, to: null };
}

function ratioWindow(def: { scale: number; num: (t: Tally) => number; den: (t: Tally) => number }, w: readonly Tally[]): Internal {
  let x = 0, n = 0;
  const items: { num: number; den: number }[] = [];
  for (const t of w) {
    const num = def.num(t), den = def.den(t);
    x += num; n += den;
    if (den > 0) items.push({ num, den });
  }
  const { from, to } = windowBounds(w);
  const stat: WindowStat = { rate: null, numerator: x, denominator: n, games: w.length, from, to, interval: null };
  if (n <= 0) return { stat, variance: 0, raw: null, n: 0, sd: 0 };
  const p = x / n;
  let deff = 1;
  const G = items.length;
  if (G > 1 && p > 0 && p < 1) {
    const vc = (items.reduce((s, it) => s + (it.num - p * it.den) ** 2, 0) / (n * n)) * (G / (G - 1));
    deff = Math.max(1, Math.min(25, vc / ((p * (1 - p)) / n)));
  }
  const nEff = n / deff;
  const iv = wilsonInterval(p * nEff, nEff);
  const z2 = Z90 * Z90;
  const pt = (x + z2 / 2) / (n + z2);
  stat.rate = p * def.scale;
  stat.interval = iv ? { lo: iv.lo * def.scale, hi: iv.hi * def.scale } : null;
  return { stat, variance: ((pt * (1 - pt)) / (n + z2)) * deff, raw: p, n, sd: 0 };
}

function meanWindow(def: { scale: number; value: (t: Tally) => number | null }, w: readonly Tally[]): Internal {
  const vals: number[] = [];
  for (const t of w) {
    const v = def.value(t);
    if (v != null && Number.isFinite(v)) vals.push(v);
  }
  const { from, to } = windowBounds(w);
  const sum = vals.reduce((a, b) => a + b, 0);
  const stat: WindowStat = { rate: null, numerator: sum, denominator: vals.length, games: w.length, from, to, interval: null };
  if (!vals.length) return { stat, variance: 0, raw: null, n: 0, sd: 0 };
  const m = sum / vals.length;
  const sd = vals.length > 1 ? Math.sqrt(vals.reduce((s, v) => s + (v - m) ** 2, 0) / (vals.length - 1)) : 0;
  const half = vals.length > 1 ? (tCritical90(vals.length - 1) * sd) / Math.sqrt(vals.length) : 0;
  stat.rate = m * def.scale;
  stat.interval = { lo: (m - half) * def.scale, hi: (m + half) * def.scale };
  return { stat, variance: vals.length > 1 ? (sd * sd) / vals.length : 0, raw: m, n: vals.length, sd };
}

function windowOf(def: MetricDef, w: readonly Tally[]): Internal {
  return def.kind === "ratio" ? ratioWindow({ scale: def.scale, num: def.num!, den: def.den! }, w) : meanWindow({ scale: def.scale, value: def.value! }, w);
}

// ---------------------------------------------------------------- result types

export interface TimeControlScope { key: TcKey; label: string; /** True when chosen automatically (most analyzed games). */ auto: boolean }

export interface SecondaryStat { id: string; label: string; unit: string; lowerIsBetter: boolean; baseline: number | null; current: number | null }
export interface SeriesPoint { rate: number | null; to: number; games: number }

export interface AreaProgress {
  area: ProgressAreaId;
  metric: MetricInfo;
  baseline: WindowStat;
  current: WindowStat;
  /** The window immediately before `current` (used for graduation); null when there are not enough games. */
  previous: WindowStat | null;
  baselineKind: "previous_window" | "anchor";
  delta: { absolute: number | null; relative: number | null };
  interval: { level: number; difference: Interval | null };
  effect: { kind: "cohens_h" | "cohens_d"; value: number | null; magnitude: "negligible" | "small" | "medium" | "large" | null };
  verdict: ProgressVerdict;
  /** When verdict is not_enough_data: roughly how many more analyzed games in this time control would be needed. */
  gamesNeeded: number;
  windowGames: { baseline: number; current: number; window: number; analyzedInTimeControl: number };
  timeControl: TimeControlScope;
  secondary: SecondaryStat[];
  /** Oldest to newest; the last point is the current window. */
  series: SeriesPoint[];
}

export interface ProgressOptions {
  /** Games per window (default 25). */
  window?: number;
  /** A specific time control (e.g. the Improve selector); "all"/undefined picks the one with the most analyzed games. */
  timeControl?: TcFilter;
  /** When this area became a Plan priority (ms); see priorityAnchor. */
  anchorAt?: number | null;
}

// ---------------------------------------------------------------- selecting windows

function pickScope(tallies: Tally[], want: TcFilter | undefined, window: number): { key: TcKey; auto: boolean; list: Tally[] } | null {
  if (!tallies.length) return null;
  const by = new Map<TcKey, Tally[]>();
  for (const t of tallies) (by.get(t.tc) ?? by.set(t.tc, []).get(t.tc)!).push(t);
  if (want && want !== "all") {
    const list = by.get(want);
    return list ? { key: want, auto: false, list } : null;
  }
  let best: { key: TcKey; list: Tally[]; n: number; last: number } | null = null;
  for (const key of TC_KEYS) {
    const list = by.get(key);
    if (!list) continue;
    const n = Math.min(list.length, 2 * window);
    const last = Math.max(...list.map((t) => t.endTime));
    if (!best || n > best.n || (n === best.n && last > best.last)) best = { key, list, n, last };
  }
  return best ? { key: best.key, auto: true, list: best.list } : null;
}

function neededGames(def: MetricDef, a: Internal, b: Internal, w: number, n: number): number {
  const byGames = Math.max(0, 2 * MIN_WINDOW_GAMES - n);
  let byData = 0;
  for (const x of [a, b]) {
    const have = x.stat.denominator;
    if (have >= def.minSample) continue;
    const perGame = x.stat.games > 0 && have > 0 ? have / x.stat.games : 0;
    byData = Math.max(byData, perGame > 0 ? Math.ceil((def.minSample - have) / perGame) : Math.max(1, w));
  }
  return Math.max(byGames, byData, 1);
}

/**
 * Progress for one area, or null for pattern areas, unknown ids, or when there are no analyzed games.
 * @param games stored games (any order); only analyzed games count
 */
export function computeAreaProgress(games: readonly GameRecord[], area: string, opts: ProgressOptions = {}): AreaProgress | null {
  if (isPatternFocusId(area) || !isProgressArea(area)) return null;
  const tallies = games.filter((g) => g.analysis).map(tallyOf);
  return progressFromTallies(tallies, area, opts);
}

function progressFromTallies(tallies: Tally[], area: ProgressAreaId, opts: ProgressOptions): AreaProgress | null {
  const W = Math.max(MIN_WINDOW_GAMES, Math.round(opts.window ?? DEFAULT_WINDOW));
  const scope = pickScope(tallies, opts.timeControl, W);
  if (!scope) return null;
  const def = METRICS[area];
  const asc = [...scope.list].sort((a, b) => a.endTime - b.endTime || (a.id < b.id ? -1 : 1));
  const N = asc.length;
  const w = Math.min(W, Math.floor(N / 2));
  const cur = asc.slice(N - w);
  const pool = asc.slice(0, N - w);
  const prev = pool.slice(-w);
  let base = prev;
  let baselineKind: AreaProgress["baselineKind"] = "previous_window";
  if (opts.anchorAt != null) {
    const pre = pool.filter((t) => t.endTime < opts.anchorAt!);
    if (pre.length >= MIN_WINDOW_GAMES && w >= MIN_WINDOW_GAMES) {
      base = pre.slice(-w);
      baselineKind = "anchor";
    }
  }

  const A = windowOf(def, base);
  const B = windowOf(def, cur);
  const enoughGames = w >= MIN_WINDOW_GAMES && base.length >= MIN_WINDOW_GAMES && cur.length >= MIN_WINDOW_GAMES;
  const enoughData = A.stat.denominator >= def.minSample && B.stat.denominator >= def.minSample;
  const ok = enoughGames && enoughData && A.raw != null && B.raw != null;

  let diffInterval: Interval | null = null;
  let effect: AreaProgress["effect"] = { kind: def.kind === "ratio" ? "cohens_h" : "cohens_d", value: null, magnitude: null };
  let verdict: ProgressVerdict = "not_enough_data";
  let absolute: number | null = null;
  let relative: number | null = null;
  if (A.raw != null && B.raw != null) {
    absolute = (B.raw - A.raw) * def.scale;
    relative = A.raw !== 0 ? (B.raw - A.raw) / Math.abs(A.raw) : null;
  }
  if (ok) {
    const delta = B.raw! - A.raw!;
    let se: number;
    if (def.kind === "ratio") {
      se = Math.sqrt(A.variance + B.variance);
      effect.value = cohensH(A.raw!, B.raw!);
    } else {
      se = Math.sqrt(A.variance + B.variance);
      const pooled = Math.sqrt(((A.n - 1) * A.sd ** 2 + (B.n - 1) * B.sd ** 2) / Math.max(1, A.n + B.n - 2));
      effect.value = pooled > 0 ? delta / pooled : delta === 0 ? 0 : null;
    }
    effect.magnitude = effect.value == null ? null : effectMagnitude(effect.value);
    const crit = def.kind === "ratio" ? Z90 : tCritical90(Math.min(A.n, B.n) - 1);
    diffInterval = { lo: (delta - crit * se) * def.scale, hi: (delta + crit * se) * def.scale };
    const relAbs = A.raw === 0 ? (B.raw === 0 ? 0 : Infinity) : Math.abs(delta) / Math.abs(A.raw!);
    const down = diffInterval.hi < 0, up = diffInterval.lo > 0;
    const good = def.lowerIsBetter ? down : up;
    const bad = def.lowerIsBetter ? up : down;
    verdict = relAbs >= MIN_RELATIVE_CHANGE && good ? "improving" : relAbs >= MIN_RELATIVE_CHANGE && bad ? "worse" : "no_clear_change";
  }

  // Window before the current one, for graduation.
  let previous: WindowStat | null = null;
  if (prev.length >= MIN_WINDOW_GAMES && w >= MIN_WINDOW_GAMES) {
    const P = windowOf(def, prev);
    previous = P.stat;
  }

  const series: SeriesPoint[] = [];
  if (w >= 1) {
    const step = Math.max(1, Math.round(w / 5));
    for (let e = N; e - w >= 0 && series.length < MAX_SERIES_POINTS; e -= step) {
      const win = asc.slice(e - w, e);
      const I = windowOf(def, win);
      series.push({ rate: I.stat.denominator >= def.minSample ? I.stat.rate : null, to: win[win.length - 1].endTime, games: win.length });
    }
    series.reverse();
  }

  const secondary: SecondaryStat[] = (def.secondary ?? []).map((s) => {
    const sum = (win: Tally[]) => {
      let num = 0, den = 0;
      for (const t of win) { num += s.num(t); den += s.den(t); }
      return den > 0 ? (num / den) * s.scale : null;
    };
    return { id: s.id, label: s.label, unit: s.unit, lowerIsBetter: s.lowerIsBetter, baseline: sum(base), current: sum(cur) };
  });

  return {
    area, metric: metricInfo(area),
    baseline: A.stat, current: B.stat, previous, baselineKind,
    delta: { absolute, relative },
    interval: { level: INTERVAL_LEVEL, difference: diffInterval },
    effect, verdict,
    gamesNeeded: ok ? 0 : neededGames(def, A, B, w, N),
    windowGames: { baseline: base.length, current: cur.length, window: w, analyzedInTimeControl: N },
    timeControl: { key: scope.key, label: TC_LABELS[scope.key], auto: scope.auto },
    secondary, series,
  };
}

/** Progress for several areas (all by default) from one pass over the games. Areas with no result are left out. */
export function computeAllProgress(
  games: readonly GameRecord[],
  opts: ProgressOptions & { areas?: readonly string[]; anchors?: Readonly<Record<string, number | null | undefined>> } = {},
): AreaProgress[] {
  const tallies = games.filter((g) => g.analysis).map(tallyOf);
  const out: AreaProgress[] = [];
  for (const a of opts.areas ?? PROGRESS_AREAS) {
    if (!isProgressArea(a)) continue;
    const p = progressFromTallies(tallies, a, { ...opts, anchorAt: opts.anchors?.[a] ?? opts.anchorAt });
    if (p) out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- graduation

export type GraduationStatus = "graduated" | "active";

/** Advisory only. Graduated = primary rate passes the area's threshold in the current window and the window before it. */
export function graduationStatus(p: AreaProgress): GraduationStatus {
  const th = GRADUATION_THRESHOLDS[p.area];
  if (!th || !p.previous) return "active";
  const def = METRICS[p.area];
  const pass = (w: WindowStat) => w.rate != null && w.denominator >= def.minSample && (th.direction === "below" ? w.rate < th.value : w.rate > th.value);
  return pass(p.current) && pass(p.previous) ? "graduated" : "active";
}

// ---------------------------------------------------------------- anchors

/**
 * When the area became a Plan priority: the earliest plan_built event of the latest unbroken run of plans
 * that include it; else the saved plan's generatedAt when it lists the area; else null.
 */
export function priorityAnchor(area: string, events: readonly PracticeEvent[], plan?: Pick<WeeklyPlan, "generatedAt" | "focus"> | null): number | null {
  const builds = events.filter((e): e is PracticeEvent<"plan_built"> => e.kind === "plan_built").sort((a, b) => b.at - a.at);
  let anchor: number | null = null;
  for (const e of builds) {
    if (!e.payload.focusIds.includes(area)) break;
    anchor = e.at;
  }
  if (anchor != null) return anchor;
  if (plan && plan.focus.some((f) => f.id === area) && Number.isFinite(plan.generatedAt)) return plan.generatedAt;
  return null;
}

// ---------------------------------------------------------------- practice side

export interface PracticeWindow { attempts: number; firstTry: number; accuracy: number | null }
export interface PracticeStats {
  area: string;
  attempts: number;
  /** Distinct drills attempted. */
  drills: number;
  minutes: number;
  /** First-try accuracy (0..1) over all attempts in the area; null with none. */
  accuracy: number | null;
  recent: PracticeWindow | null;
  previous: PracticeWindow | null;
  /** Recent minus previous first-try accuracy, in percentage points; null without both windows. */
  improvementPoints: number | null;
  /** Time of the first attempt in the comparison windows (when practice began), else the first attempt. */
  since: number | null;
  engineMatch: { attempts: number; matched: number } | null;
}

/** Does a drill (one of the user's own mistakes) belong to this area? Mirrors coachPlan.drillsFor for the static areas. */
export function drillInArea(area: string, m: MistakeExample): boolean {
  switch (area) {
    case "hung_material": case "missed_tactic": case "opening": case "endgame": case "positional": return m.type === area;
    case "mates": return m.type === "missed_mate" || m.type === "allowed_mate";
    case "time_trouble": return m.timeTrouble;
    case "conversion": return wasAhead(m);
    case "overall": return true;
    default: return false;
  }
}

export function indexMistakes(...lists: readonly (readonly MistakeExample[])[]): Map<string, MistakeExample> {
  const m = new Map<string, MistakeExample>();
  for (const l of lists) for (const x of l) m.set(x.id, x);
  return m;
}

const ENGINE_PHASE: Partial<Record<string, "opening" | "middlegame" | "endgame">> = { opening: "opening", endgame: "endgame", positional: "middlegame" };

const accuracyOf = (n: number, f: number): PracticeWindow => ({ attempts: n, firstTry: f, accuracy: n ? f / n : null });

/** Drill attempts for one area from the practice log. An attempt = one drill_attempt event; first-try accuracy = share flagged firstTry. */
export function computePracticeStats(events: readonly PracticeEvent[], area: string, mistakesById: ReadonlyMap<string, MistakeExample>, window: number = PRACTICE.window): PracticeStats {
  const att = events
    .filter((e): e is PracticeEvent<"drill_attempt"> => e.kind === "drill_attempt")
    .filter((e) => { const m = mistakesById.get(e.payload.drillId); return !!m && drillInArea(area, m); })
    .sort((a, b) => a.at - b.at);
  const firstTry = (l: typeof att) => l.filter((e) => e.payload.firstTry).length;
  const n = att.length;
  const w = Math.min(window, Math.floor(n / 2));
  let recent: PracticeWindow | null = null;
  let previous: PracticeWindow | null = null;
  let since: number | null = att.length ? att[0].at : null;
  if (w >= PRACTICE.minWindow) {
    const r = att.slice(n - w), p = att.slice(n - 2 * w, n - w);
    recent = accuracyOf(r.length, firstTry(r));
    previous = accuracyOf(p.length, firstTry(p));
    since = p[0].at;
  } else if (n) {
    recent = accuracyOf(n, firstTry(att));
  }
  const phase = ENGINE_PHASE[area];
  let engineMatch: PracticeStats["engineMatch"] = null;
  if (phase) {
    const em = events.filter((e): e is PracticeEvent<"engine_match"> => e.kind === "engine_match").filter((e) => e.payload.phase === phase);
    if (em.length) engineMatch = { attempts: em.length, matched: em.filter((e) => e.payload.matched).length };
  }
  return {
    area, attempts: n, drills: new Set(att.map((e) => e.payload.drillId)).size,
    minutes: att.reduce((s, e) => s + e.payload.ms, 0) / 60000,
    accuracy: n ? firstTry(att) / n : null,
    recent, previous,
    improvementPoints: recent && previous && recent.accuracy != null && previous.accuracy != null ? (recent.accuracy - previous.accuracy) * 100 : null,
    since, engineMatch,
  };
}

/** Analyzed games in a time control played at or after `since`. */
export function analyzedGamesSince(games: readonly GameRecord[], since: number | null, timeControl?: TcKey): number {
  if (since == null) return 0;
  return games.filter((g) => g.analysis && g.endTime >= since && (!timeControl || tcKeyOf(g.timeClass) === timeControl)).length;
}

/**
 * "Practising but not yet transferring": practice first-try accuracy rose by at least 10 points over at least
 * 20 attempts, yet after at least 30 analyzed games since practice began the games show no clear improvement.
 */
export function transferFlag(practice: PracticeStats, progress: Pick<AreaProgress, "verdict">, gamesSince: number): boolean {
  return (
    practice.attempts >= PRACTICE.transferMinAttempts &&
    practice.improvementPoints != null && practice.improvementPoints >= PRACTICE.transferImprovePoints &&
    gamesSince >= PRACTICE.transferMinGamesSince &&
    (progress.verdict === "no_clear_change" || progress.verdict === "worse")
  );
}

// ---------------------------------------------------------------- text

const fmt = (v: number | null, unit = "") => {
  if (v == null) return "n/a";
  return v.toFixed(unit === "per game" ? 2 : unit.startsWith("%") || Math.abs(v) >= 10 ? 0 : 1);
};
export const formatRate = fmt;

const VERDICT_TEXT: Record<ProgressVerdict, string> = {
  improving: "clear improvement",
  worse: "clearly worse",
  no_clear_change: "no clear change",
  not_enough_data: "not enough data yet",
};
export const verdictText = (v: ProgressVerdict) => VERDICT_TEXT[v];

/** "Hanging pieces: 5.1 -> 3.2 per 100 moves over your last 25 blitz games (clear improvement)". */
export function describeProgress(p: AreaProgress): string {
  const name = AREA_NAMES[p.area];
  const tc = p.timeControl.label.toLowerCase();
  if (p.verdict === "not_enough_data") return `${name}: needs about ${p.gamesNeeded} more analyzed ${tc} ${p.gamesNeeded === 1 ? "game" : "games"} to compare.`;
  return `${name}: ${fmt(p.baseline.rate, p.metric.unit)} -> ${fmt(p.current.rate, p.metric.unit)} ${p.metric.unit} over your last ${p.windowGames.current} ${tc} games (${VERDICT_TEXT[p.verdict]})`;
}

/**
 * One compact line for the coach profile: the clearest improving and clearest worsening area (by effect size),
 * only with an improving / worse verdict. Null when there is none.
 */
export function progressProfileLine(results: readonly AreaProgress[]): string | null {
  const pick = (v: ProgressVerdict) =>
    results.filter((r) => r.verdict === v && r.area !== "overall").sort((a, b) => Math.abs(b.effect.value ?? 0) - Math.abs(a.effect.value ?? 0))[0];
  const better = pick("improving");
  const worse = pick("worse");
  if (!better && !worse) return null;
  const bit = (r: AreaProgress) => `${AREA_NAMES[r.area].toLowerCase()} ${fmt(r.baseline.rate, r.metric.unit)} to ${fmt(r.current.rate, r.metric.unit)} ${r.metric.unit}`;
  const ref = (better ?? worse)!;
  const parts = [better && `improving: ${bit(better)}`, worse && `worse: ${bit(worse)}`].filter(Boolean).join("; ");
  return `Measured progress (last ${ref.windowGames.current} vs previous ${ref.windowGames.baseline} ${ref.timeControl.label.toLowerCase()} games): ${parts}.`;
}
