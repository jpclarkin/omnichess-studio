/**
 * Eval guess: estimate the engine's evaluation of a position (a sibling of Engine match).
 *
 * Pure logic only (no React, no engine import): bands and scoring (Quick and Precise), the two streaks,
 * persisted stats with a bias summary, the position picker (balanced by evaluation band), the live vetting
 * of a position through an injected `analyze` function, and the local "material vs engine" teaching line.
 * The UI and the Stockfish adapter live elsewhere.
 *
 * Truth is always White's point of view in centipawns, mates clamped to +-1000 and shown as "Mate in N".
 */
import { Chess } from "chess.js";
import { gamePhase, materialBalance, scoreToCp } from "../engine/grading";
import type { GamePhase } from "../types/chess";
import { addRecent, clampGoal, DEFAULT_GOAL, localDateKey, mulberry32, OPENING_LINES, type PickGame, type PickPuzzle, type PositionSource } from "./engineMatch";

// ---- Constants ----

/** Truth is searched to this depth (capped by VET_MOVETIME_MS) at high priority. */
export const TRUTH_DEPTH = 14;
export const TRUTH_MOVETIME_MS = 1500;
/** Fallback stability check when no stored value exists: a quick second search. */
export const CHECK_DEPTH = 10;
export const CHECK_MOVETIME_MS = 800;
/** The two values may differ by at most this much (0.5 pawns), else the position is unfair and skipped. */
export const STABILITY_MAX_DIFF_CP = 50;
export const MAX_SKIPS = 20;
export const CP_CEILING = 1000;
/** A position needs ply >= this to come from a game. */
export const MIN_PLY = 6;
/** Guesses needed before the bias summary reports a pattern. */
export const MIN_BIAS_GUESSES = 15;

/** Band edges in centipawns (user-adjustable later). EQUAL |e| < 50; SMALL 50..<150; CLEAR 150..300 inclusive; WINNING > 300. */
export const BAND_EDGES = { equal: 50, small: 150, clear: 300 } as const;
/** A wrong-side guess is always "off" when the truth is at least this far from zero. */
export const WRONG_SIDE_CP = BAND_EDGES.small;

/** Precise mode: slider range and tolerance. */
export const PRECISE_MAX_PAWNS = 8;
export const PRECISE_STEP = 0.1;
export const PRECISE_MIN_TOLERANCE = 0.5;
export const PRECISE_REL_TOLERANCE = 0.2;

export const STATS_KEY = "omnichess_eval_guess_v1";
export const RECENT_KEY = "omnichess_eval_guess_recent_v1";
const RECENT_CAP = 300;

// ---- Bands ----

/** -3 Black winning ... 0 Equal ... +3 White winning. */
export type Band = -3 | -2 | -1 | 0 | 1 | 2 | 3;
export const BANDS: readonly Band[] = [-3, -2, -1, 0, 1, 2, 3];

const BAND_LABELS: Record<Band, string> = {
  [-3]: "Black winning",
  [-2]: "Black clear edge",
  [-1]: "Black small edge",
  0: "Equal",
  1: "White small edge",
  2: "White clear edge",
  3: "White winning",
};

export const clampCp = (n: number) => Math.max(-CP_CEILING, Math.min(CP_CEILING, n));

/** Band of a White-POV centipawn value. Mates arrive clamped to +-1000 and so land in "winning". */
export function bandOf(cp: number): Band {
  const c = clampCp(cp);
  const a = Math.abs(c);
  const mag = a < BAND_EDGES.equal ? 0 : a < BAND_EDGES.small ? 1 : a <= BAND_EDGES.clear ? 2 : 3;
  return (c < 0 && mag > 0 ? -mag : mag) as Band;
}

export function bandLabel(b: Band): string {
  return BAND_LABELS[b];
}

export function isBand(v: unknown): v is Band {
  return typeof v === "number" && Number.isInteger(v) && v >= -3 && v <= 3;
}

/** True when the two bands are next to each other on the 7-step scale. */
export function adjacent(a: Band, b: Band): boolean {
  return Math.abs(a - b) === 1;
}

// ---- Truth and formatting ----

/** The engine's verdict on a position, White's point of view. */
export interface EvalTruth {
  /** Centipawns, clamped to +-1000 (mates included). */
  cp: number;
  /** Signed mate distance from White's POV, or null. */
  mate: number | null;
  band: Band;
  bestSan: string;
  bestUci: string;
  pvSan: string[];
  pvUci: string[];
  /** The value the main search was checked against (stored or shallow), White POV cp. */
  checkCp: number | null;
  depth: number;
}

export const truthPawns = (cp: number) => Math.max(-PRECISE_MAX_PAWNS, Math.min(PRECISE_MAX_PAWNS, cp / 100));

/** "+1.3", "-0.4" or "Mate in 3 for White". */
export function formatTruth(t: Pick<EvalTruth, "cp" | "mate">): string {
  if (t.mate !== null && t.mate !== 0) return `Mate in ${Math.abs(t.mate)} for ${t.mate > 0 ? "White" : "Black"}`;
  const v = Math.round(t.cp / 10) / 10;
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}`;
}

/** "White is better by about 1.3 pawns". */
export function describeTruth(t: Pick<EvalTruth, "cp" | "mate">): string {
  if (t.mate !== null && t.mate !== 0) return `${t.mate > 0 ? "White" : "Black"} has a forced mate in ${Math.abs(t.mate)}`;
  const v = Math.abs(Math.round(t.cp / 10) / 10);
  if (Math.abs(t.cp) < BAND_EDGES.equal) return "The position is about equal";
  return `${t.cp > 0 ? "White" : "Black"} is better by about ${v.toFixed(1)} pawns`;
}

export const formatPawns = (p: number) => `${p > 0 ? "+" : ""}${p.toFixed(1)}`;

// ---- Scoring ----

export type QuickResult = "correct" | "close" | "off";
export interface QuickScore {
  result: QuickResult;
  /** 1, 0.5 or 0. */
  score: number;
  guessedBand: Band;
  actualBand: Band;
}

/**
 * Quick mode. Exact band is "correct"; the next band over is "close"; anything else is "off". A guess on the wrong
 * side of zero is always "off" when the truth is at least 1.5 pawns from zero, even where the bands are neighbours.
 */
export function scoreQuick(guess: Band, truthCp: number): QuickScore {
  const actual = bandOf(truthCp);
  const base = { guessedBand: guess, actualBand: actual };
  if (guess === actual) return { ...base, result: "correct", score: 1 };
  const wrongSide = Math.sign(guess) * Math.sign(truthCp) < 0;
  if (wrongSide && Math.abs(clampCp(truthCp)) >= WRONG_SIDE_CP) return { ...base, result: "off", score: 0 };
  if (adjacent(guess, actual)) return { ...base, result: "close", score: 0.5 };
  return { ...base, result: "off", score: 0 };
}

export interface PreciseScore {
  result: "hit" | "miss";
  /** 0..1, two decimals. */
  score: number;
  /** Pawns, absolute. */
  error: number;
  tolerance: number;
  /** Truth in pawns, clamped to +-8. */
  truth: number;
  guessedBand: Band;
  actualBand: Band;
  /** Partial credit (error under twice the tolerance): counts toward the "within one" streak. */
  near: boolean;
}

export const preciseTolerance = (truthPawnsValue: number) => Math.max(PRECISE_MIN_TOLERANCE, PRECISE_REL_TOLERANCE * Math.abs(truthPawnsValue));

/**
 * Parse what the Precise box holds while the user types. `valid` = the text may stay in the box; `value` = the clamped pawns,
 * or null while there is no number yet ("", "-", "-.", "."). Accepts a leading + or -, one dot or comma, digits only.
 */
export function parsePawnInput(raw: string): { valid: boolean; value: number | null } {
  const s = raw.trim().replace(",", ".");
  if (!/^[+-]?\d*\.?\d*$/.test(s)) return { valid: false, value: null };
  if (!/\d/.test(s)) return { valid: true, value: null };
  const n = Number(s);
  return Number.isFinite(n) ? { valid: true, value: clampGuessPawns(n) } : { valid: false, value: null };
}

export const clampGuessPawns = (g: number) => (Number.isFinite(g) ? Math.max(-PRECISE_MAX_PAWNS, Math.min(PRECISE_MAX_PAWNS, Math.round(g * 10) / 10)) : 0);

/** Precise mode: HIT when the error is within max(0.5, 20% of |truth|) pawns; the score falls to 0 at twice the tolerance. */
export function scorePrecise(guessPawns: number, truthCp: number): PreciseScore {
  const truth = truthPawns(truthCp);
  const tolerance = preciseTolerance(truth);
  const error = Math.abs(guessPawns - truth);
  const hit = error <= tolerance + 1e-9;
  const score = Math.round(Math.max(0, 1 - error / (2 * tolerance)) * 100) / 100;
  return { result: hit ? "hit" : "miss", score, error: Math.round(error * 1000) / 1000, tolerance, truth, guessedBand: bandOf(guessPawns * 100), actualBand: bandOf(truthCp), near: !hit && score > 0 };
}

// ---- Streaks ----

export interface Streaks {
  /** Consecutive exact answers (correct or hit). A close answer ends it. */
  exact: number;
  /** Consecutive answers that were exact or close. */
  within: number;
}
export type Outcome = "exact" | "near" | "off";

export function applyOutcome(s: Streaks, outcome: Outcome, goal: number): Streaks & { goalReached: boolean } {
  if (outcome === "off") return { exact: 0, within: 0, goalReached: false };
  if (outcome === "near") return { exact: 0, within: s.within + 1, goalReached: false };
  const exact = s.exact + 1;
  return { exact, within: s.within + 1, goalReached: exact === clampGoal(goal) };
}

// ---- Stats ----

export type InputMode = "quick" | "precise";
export type SourceCounts = Record<PositionSource, number>;
export type PhaseTally = Record<GamePhase, number>;

export interface EvalGuessStats {
  v: 1;
  goal: number;
  inputMode: InputMode;
  /** Best exact streak. */
  best: number;
  /** Best within-one streak. */
  bestWithin: number;
  dayKey: string;
  /** Guesses made on `dayKey`. */
  today: number;
  exact: number;
  close: number;
  off: number;
  /** Precise guesses and the sum of (guess - truth) in pawns, truth clamped. */
  preciseN: number;
  preciseSum: number;
  /** Quick guesses and the sum of (guessed band - actual band). */
  quickN: number;
  quickBandSum: number;
  /** confusion[guessedBand + 3][actualBand + 3]. */
  confusion: number[][];
  phases: Record<GamePhase, { guesses: number; exact: number }>;
  sources: Record<PositionSource, { guesses: number; exact: number }>;
}

const PHASES: GamePhase[] = ["opening", "middlegame", "endgame"];
const SOURCES: PositionSource[] = ["game", "puzzle", "opening"];
const cnt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(1e9, Math.floor(v)) : 0);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-1e9, Math.min(1e9, v)) : 0);
const emptyMatrix = () => BANDS.map(() => BANDS.map(() => 0));

export function defaultStats(now: Date = new Date()): EvalGuessStats {
  return {
    v: 1, goal: DEFAULT_GOAL, inputMode: "quick", best: 0, bestWithin: 0, dayKey: localDateKey(now), today: 0,
    exact: 0, close: 0, off: 0, preciseN: 0, preciseSum: 0, quickN: 0, quickBandSum: 0, confusion: emptyMatrix(),
    phases: { opening: { guesses: 0, exact: 0 }, middlegame: { guesses: 0, exact: 0 }, endgame: { guesses: 0, exact: 0 } },
    sources: { game: { guesses: 0, exact: 0 }, puzzle: { guesses: 0, exact: 0 }, opening: { guesses: 0, exact: 0 } },
  };
}

export function rollDay(s: EvalGuessStats, now: Date): EvalGuessStats {
  const key = localDateKey(now);
  return s.dayKey === key ? s : { ...s, dayKey: key, today: 0 };
}

/** Parse stored stats defensively: anything unusable falls back to defaults, field by field. */
export function parseStats(raw: string | null | undefined, now: Date = new Date()): EvalGuessStats {
  const base = defaultStats(now);
  if (!raw) return base;
  let p: unknown;
  try {
    p = JSON.parse(raw);
  } catch {
    return base;
  }
  if (typeof p !== "object" || p === null || Array.isArray(p)) return base;
  const r = p as Record<string, unknown>;
  const rec = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, Record<string, unknown> | undefined>) : {});
  const out: EvalGuessStats = {
    ...base,
    goal: clampGoal(r.goal),
    inputMode: r.inputMode === "precise" ? "precise" : "quick",
    best: cnt(r.best),
    bestWithin: cnt(r.bestWithin),
    dayKey: typeof r.dayKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.dayKey) ? r.dayKey : base.dayKey,
    today: cnt(r.today),
    exact: cnt(r.exact),
    close: cnt(r.close),
    off: cnt(r.off),
    preciseN: cnt(r.preciseN),
    preciseSum: num(r.preciseSum),
    quickN: cnt(r.quickN),
    quickBandSum: num(r.quickBandSum),
    phases: { ...base.phases },
    sources: { ...base.sources },
  };
  if (Array.isArray(r.confusion)) {
    out.confusion = BANDS.map((_, i) => BANDS.map((__, j) => cnt((r.confusion as unknown[][])[i]?.[j])));
  }
  const ph = rec(r.phases), so = rec(r.sources);
  for (const k of PHASES) out.phases[k] = { guesses: cnt(ph[k]?.guesses), exact: Math.min(cnt(ph[k]?.exact), cnt(ph[k]?.guesses)) };
  for (const k of SOURCES) out.sources[k] = { guesses: cnt(so[k]?.guesses), exact: Math.min(cnt(so[k]?.exact), cnt(so[k]?.guesses)) };
  return rollDay(out, now);
}

export function loadStats(now: Date = new Date()): EvalGuessStats {
  try {
    return parseStats(localStorage.getItem(STATS_KEY), now);
  } catch {
    return defaultStats(now);
  }
}

export function saveStats(s: EvalGuessStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: stats just are not kept */
  }
}

export interface RecordInput {
  mode: InputMode;
  outcome: Outcome;
  guessedBand: Band;
  actualBand: Band;
  /** Precise only: guess - truth in pawns. */
  signedErrorPawns?: number;
  phase: GamePhase;
  source: PositionSource;
}

/** Fold one answer into the stats and the running streaks. */
export function recordEvalGuess(
  stats: EvalGuessStats,
  streaks: Streaks,
  inp: RecordInput,
  now: Date = new Date(),
): { stats: EvalGuessStats; streaks: Streaks; goalReached: boolean } {
  const s = rollDay(stats, now);
  const u = applyOutcome(streaks, inp.outcome, s.goal);
  const isExact = inp.outcome === "exact";
  const confusion = s.confusion.map((row) => [...row]);
  confusion[inp.guessedBand + 3][inp.actualBand + 3] += 1;
  const ph = s.phases[inp.phase] ?? { guesses: 0, exact: 0 };
  const so = s.sources[inp.source] ?? { guesses: 0, exact: 0 };
  return {
    streaks: { exact: u.exact, within: u.within },
    goalReached: u.goalReached,
    stats: {
      ...s,
      best: Math.max(s.best, u.exact),
      bestWithin: Math.max(s.bestWithin, u.within),
      today: s.today + 1,
      exact: s.exact + (isExact ? 1 : 0),
      close: s.close + (inp.outcome === "near" && inp.mode === "quick" ? 1 : 0),
      off: s.off + (inp.outcome === "off" || (inp.outcome === "near" && inp.mode === "precise") ? 1 : 0),
      preciseN: s.preciseN + (inp.mode === "precise" ? 1 : 0),
      preciseSum: s.preciseSum + (inp.mode === "precise" ? inp.signedErrorPawns ?? 0 : 0),
      quickN: s.quickN + (inp.mode === "quick" ? 1 : 0),
      quickBandSum: s.quickBandSum + (inp.mode === "quick" ? inp.guessedBand - inp.actualBand : 0),
      confusion,
      phases: { ...s.phases, [inp.phase]: { guesses: ph.guesses + 1, exact: ph.exact + (isExact ? 1 : 0) } },
      sources: { ...s.sources, [inp.source]: { guesses: so.guesses + 1, exact: so.exact + (isExact ? 1 : 0) } },
    },
  };
}

export const totalGuesses = (s: EvalGuessStats) => s.exact + s.close + s.off;

/** Smallest bias worth reporting: 0.3 pawns, or 0.3 of a band. */
const BIAS_MIN = 0.3;

/** One line about a systematic lean toward White or Black; needs MIN_BIAS_GUESSES guesses. */
export function biasSummary(s: EvalGuessStats): string {
  const n = totalGuesses(s);
  if (n < MIN_BIAS_GUESSES) return `Keep guessing: need ${MIN_BIAS_GUESSES} for a pattern`;
  if (s.preciseN >= 5) {
    const mean = s.preciseSum / s.preciseN;
    if (Math.abs(mean) >= BIAS_MIN) return `You tend to overrate ${mean > 0 ? "White" : "Black"}'s advantage by about ${Math.abs(mean).toFixed(1)} pawns`;
  }
  if (s.quickN >= 5) {
    const mean = s.quickBandSum / s.quickN;
    if (Math.abs(mean) >= BIAS_MIN) return `You tend to overrate ${mean > 0 ? "White" : "Black"}'s advantage by about ${Math.abs(mean).toFixed(1)} of a band`;
  }
  return "No clear lean toward White or Black in your guesses";
}

// ---- Recents ----

export function loadRecent(): string[] {
  try {
    const p = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(p) ? p.filter((x): x is string => typeof x === "string").slice(-RECENT_CAP) : [];
  } catch {
    return [];
  }
}

export function saveRecent(recent: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(-RECENT_CAP)));
  } catch {
    /* ignore */
  }
}

export { addRecent };

// ---- Teaching line ----

const pawnWord = (n: number) => `${n} pawn${n === 1 ? "" : "s"}`;

/**
 * One sentence comparing the material count with the engine's evaluation. Built only from the material
 * balance (White minus Black, in pawns) and the evaluation; it makes no other claim about the position.
 */
export function teachingLine(fen: string, t: Pick<EvalTruth, "cp" | "mate">): string {
  const m = materialBalance(fen);
  const evalText = formatTruth(t);
  const mover = (v: number) => (v > 0 ? "White" : "Black");
  if (t.mate !== null && t.mate !== 0) {
    const matesFor = mover(t.mate);
    return m === 0
      ? `Material is level, but the engine sees a forced mate for ${matesFor}.`
      : `Material: ${mover(m)} is up ${pawnWord(Math.abs(m))}, and the engine sees a forced mate for ${matesFor}: the king's safety matters more than the count.`;
  }
  const level = Math.abs(t.cp) < BAND_EDGES.equal;
  if (m === 0) {
    return level
      ? `Material is level and the engine agrees: about equal (${evalText}).`
      : `Material is level; the engine sees ${mover(t.cp)} ${evalText} (the edge is not from material).`;
  }
  const up = mover(m);
  const lead = `Material: ${up} is up ${pawnWord(Math.abs(m))}`;
  if (level) return `${lead}, but the engine says about equal (${evalText}): the extra material is balanced by the rest of the position.`;
  const evalSide = mover(t.cp);
  if (evalSide !== up) return `${lead}, but the engine says ${evalText}: ${evalSide}'s position outweighs the material.`;
  const extra = Math.abs(t.cp) / 100 - Math.abs(m);
  if (extra >= 1) return `${lead} and the engine says ${evalText}: it rates ${up} about ${extra.toFixed(1)} pawns above the material count.`;
  if (extra <= -1) return `${lead}, yet the engine says only ${evalText}: the position takes about ${Math.abs(extra).toFixed(1)} pawns off the material edge.`;
  return `${lead} and the engine says ${evalText}: the material edge explains most of it.`;
}

// ---- Live vetting ----

export interface EvalLine {
  uci: string;
  san: string;
  /** White POV, mates clamped. */
  cp: number;
  mate: number | null;
  pvSan: string[];
  pvUci: string[];
}
export interface EvalAnalyzeResult {
  lines: EvalLine[];
  /** False when the engine could not run; never fake lines. */
  available: boolean;
}
export type EvalAnalyze = (fen: string, opts: { depth: number; movetime?: number; multipv: number }) => Promise<EvalAnalyzeResult>;
export type TruthCache = Map<string, EvalTruth>;
export const createTruthCache = (): TruthCache => new Map();

export interface VetResult {
  /** "ok": show it. "unstable"/"over": skip silently. "unavailable": the engine could not run. */
  status: "ok" | "unstable" | "over" | "unavailable";
  truth?: EvalTruth;
}

/**
 * Establish the truth for `fen` with a depth-14 (capped at 1.5 s) MultiPV 1 search, then check it against `knownCp`
 * (a stored depth-12 value, White POV) or, without one, a quick depth-10 search. A difference over 0.5 pawns means
 * the evaluation is unstable and the question unfair, so the position is skipped. Game-over positions are skipped.
 */
export async function vetEvalPosition(fen: string, analyze: EvalAnalyze, opts: { knownCp?: number | null; cache?: TruthCache } = {}): Promise<VetResult> {
  const hit = opts.cache?.get(fen);
  if (hit) return { status: "ok", truth: hit };
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return { status: "over" };
  }
  if (chess.isGameOver()) return { status: "over" };

  const main = await analyze(fen, { depth: TRUTH_DEPTH, movetime: TRUTH_MOVETIME_MS, multipv: 1 });
  if (!main.available || !main.lines.length) return { status: "unavailable" };
  const top = main.lines[0];
  const cp = clampCp(top.cp);

  let checkCp: number | null = typeof opts.knownCp === "number" && Number.isFinite(opts.knownCp) ? clampCp(opts.knownCp) : null;
  if (checkCp === null) {
    const quick = await analyze(fen, { depth: CHECK_DEPTH, movetime: CHECK_MOVETIME_MS, multipv: 1 });
    if (!quick.available || !quick.lines.length) return { status: "unavailable" };
    checkCp = clampCp(quick.lines[0].cp);
  }
  if (Math.abs(cp - checkCp) > STABILITY_MAX_DIFF_CP) return { status: "unstable" };

  const truth: EvalTruth = { cp, mate: top.mate, band: bandOf(cp), bestSan: top.san, bestUci: top.uci, pvSan: top.pvSan, pvUci: top.pvUci, checkCp, depth: TRUTH_DEPTH };
  opts.cache?.set(fen, truth);
  return { status: "ok", truth };
}

// ---- Positions and picker ----

export interface EvalPosition {
  id: string;
  fen: string;
  source: PositionSource;
  phase: GamePhase;
  label: string;
  /** Stored depth-12 eval (White POV cp) for own games; used for balancing and as the stability reference. */
  knownCp?: number;
}

export interface EvalPickOptions {
  seed: number;
  /** Max positions returned (default 40). */
  count?: number;
  /** Ids to avoid (recently seen). They are used only if nothing else is left. */
  recent?: string[];
  includeOpenings?: boolean;
}

const PIECE_CP: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * Static quick filter for "a tactic is in progress": the side to move is in check, or can capture material worth
 * three pawns or more net (the captured piece minus the capturer when the square is recaptured). Cheap, not exact.
 */
export function hasStaticTactic(fen: string): boolean {
  let g: Chess;
  try {
    g = new Chess(fen);
  } catch {
    return true;
  }
  if (g.inCheck()) return true;
  for (const m of g.moves({ verbose: true })) {
    if (!m.captured) continue;
    const gain = PIECE_CP[m.captured] ?? 0;
    if (gain < 3) continue;
    g.move(m);
    const recapture = g.moves({ verbose: true }).some((x) => x.to === m.to && !!x.captured);
    g.undo();
    if (gain - (recapture ? PIECE_CP[m.piece] ?? 0 : 0) >= 3) return true;
  }
  return false;
}

/** True when the position can be asked about: legal, not over, and no static tactic in progress. */
export function isFairPosition(fen: string): boolean {
  try {
    const g = new Chess(fen);
    return !g.isGameOver() && g.moves().length > 0 && !hasStaticTactic(fen);
  } catch {
    return false;
  }
}

function shuffled<T>(items: T[], rnd: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const bucketKey = (p: EvalPosition): Band | "u" => (typeof p.knownCp === "number" ? bandOf(p.knownCp) : "u");
/** Round-robin order of the buckets: equal first, then each side's small/clear/winning; unknown last. */
const BUCKET_ORDER: (Band | "u")[] = [0, 1, -1, 2, -2, 3, -3, "u"];

/** Own-game positions: BEFORE one of the player's moves, ply >= 6, with the stored depth-12 eval when present. */
export function gameEvalPositions(game: PickGame): EvalPosition[] {
  const out: EvalPosition[] = [];
  const moves = game.analysis?.moves ?? [];
  for (const mv of moves) {
    if (mv.color !== game.playerColor || mv.ply < MIN_PLY || !mv.fenBefore) continue;
    out.push({
      id: `g:${game.id}:${mv.ply}`,
      fen: mv.fenBefore,
      source: "game",
      phase: mv.phase ?? gamePhase(mv.fenBefore, mv.moveNumber),
      label: `Your game, move ${mv.moveNumber}`,
      ...(mv.scoreBefore ? { knownCp: scoreToCp(mv.scoreBefore) } : {}),
    });
  }
  return out;
}

function openingEvalPositions(): EvalPosition[] {
  const out: EvalPosition[] = [];
  OPENING_LINES.forEach((line, i) => {
    try {
      const g = new Chess();
      for (const s of line.split(" ")) g.move(s);
      out.push({ id: `o:${i}`, fen: g.fen(), source: "opening", phase: "opening", label: "Opening position" });
    } catch {
      /* skip a line that does not replay */
    }
  });
  return out;
}

/** Own games lead (own, own, puzzle, own, opening per five); an empty pool hands its slot on. */
function interleave(own: EvalPosition[], puz: EvalPosition[], op: EvalPosition[]): EvalPosition[] {
  const pools = { own: [...own], puz: [...puz], op: [...op] };
  const pattern: (keyof typeof pools)[] = ["own", "own", "puz", "own", "op"];
  const order: (keyof typeof pools)[] = ["own", "puz", "op"];
  const out: EvalPosition[] = [];
  while (pools.own.length || pools.puz.length || pools.op.length) {
    for (const slot of pattern) {
      const k = [slot, ...order.filter((x) => x !== slot)].find((kk) => pools[kk].length);
      if (!k) break;
      out.push(pools[k].shift() as EvalPosition);
    }
  }
  return out;
}

/**
 * Ordered queue of positions, balanced by evaluation band: candidates are bucketed by their known band (own games
 * have a stored eval; puzzle and opening positions are "unknown" until the live search) and the buckets are
 * drawn round-robin, so a session is not all equal positions. Within a bucket own games lead. Positions in check or
 * with a static winning capture are dropped as they come up. Deterministic for a seed; recents only if nothing else is left.
 */
export function pickEvalPositions(games: PickGame[], bank: PickPuzzle[], opts: EvalPickOptions): EvalPosition[] {
  const rnd = mulberry32(opts.seed);
  const count = Math.max(1, opts.count ?? 40);
  const recent = new Set(opts.recent ?? []);

  const own = games.flatMap(gameEvalPositions);
  const puzzles: EvalPosition[] = [];
  for (const b of bank) {
    try {
      const parts = b.fen.split(" ");
      new Chess(b.fen);
      puzzles.push({ id: `p:${b.id}`, fen: b.fen, source: "puzzle", phase: gamePhase(b.fen, Number.parseInt(parts[5] ?? "20", 10) || 20), label: "Puzzle position" });
    } catch {
      /* invalid fen */
    }
  }
  const openings = opts.includeOpenings === false ? [] : openingEvalPositions();

  const build = (isRecent: boolean) => {
    const keep = (p: EvalPosition) => recent.has(p.id) === isRecent;
    const buckets = new Map<Band | "u", EvalPosition[]>();
    for (const key of BUCKET_ORDER) {
      const inBucket = (list: EvalPosition[]) => shuffled(list.filter((p) => keep(p) && bucketKey(p) === key), rnd);
      const list = interleave(inBucket(own), inBucket(puzzles), inBucket(openings));
      if (list.length) buckets.set(key, list);
    }
    const out: EvalPosition[] = [];
    const seen = new Set<string>();
    let guard = 0;
    while (out.length < count && buckets.size && guard++ < 100000) {
      for (const key of BUCKET_ORDER) {
        const list = buckets.get(key);
        if (!list) continue;
        let p: EvalPosition | undefined;
        while ((p = list.shift())) {
          if (!seen.has(p.id) && isFairPosition(p.fen)) break;
          p = undefined;
        }
        if (!list.length) buckets.delete(key);
        if (p && out.length < count) {
          seen.add(p.id);
          out.push(p);
        }
      }
    }
    return out;
  };

  const fresh = build(false);
  return fresh.length ? fresh : build(true);
}

// ---- Finding a vetted position ----

export interface VettedPosition {
  status: "ok";
  position: EvalPosition;
  truth: EvalTruth;
  skips: number;
}
export type FindResult = VettedPosition | { status: "unavailable" } | { status: "exhausted"; skips: number } | { status: "cancelled" };

/**
 * Pull positions from `next` until one passes the live vetting. Unstable and game-over positions are skipped
 * silently (up to MAX_SKIPS); an engine that cannot run ends the search ("unavailable": nothing is counted).
 */
export async function findVettedPosition(
  next: () => EvalPosition | undefined,
  vet: (p: EvalPosition) => Promise<VetResult>,
  isCancelled: () => boolean = () => false,
  maxSkips: number = MAX_SKIPS,
): Promise<FindResult> {
  let skips = 0;
  for (;;) {
    const p = next();
    if (!p) return { status: "exhausted", skips };
    const r = await vet(p);
    if (isCancelled()) return { status: "cancelled" };
    if (r.status === "unavailable") return { status: "unavailable" };
    if (r.status === "ok" && r.truth) return { status: "ok", position: p, truth: r.truth, skips };
    if (++skips > maxSkips) return { status: "exhausted", skips };
  }
}
