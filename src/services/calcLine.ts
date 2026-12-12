/**
 * Calculate the line: the user plays N plies for BOTH sides with no feedback, then submits. Grading is ply by ply
 * against the engine from the start position, and the score is the unbroken run of matched plies from ply 1 (after
 * the first divergence the position differs, so later plies are not graded). Pure state machine, grading with an
 * injected `analyze`, and the separate persisted stats; no React and no engine import.
 */
import { Chess } from "chess.js";
import {
  displayEvals, localDateKey, resolveGuess, type AnalyzeLines, type GuessResult, type LineCache, type MatchLine,
} from "./engineMatch";

export const CALC_LENGTHS = [3, 5, 7] as const;
export type CalcLen = (typeof CALC_LENGTHS)[number];
export const DEFAULT_CALC_LEN: CalcLen = 5;
export const CALC_LEN_KEY = "omnichess_calc_line_len_v1";
export const CALC_STATS_KEY = "omnichess_calc_line_v1";
export const CALC_MAX_GOAL = 7;
export const CALC_DEFAULT_GOAL = 3;

export const clampCalcLen = (n: unknown): CalcLen => (CALC_LENGTHS as readonly number[]).includes(n as number) ? (n as CalcLen) : DEFAULT_CALC_LEN;

export function loadCalcLen(): CalcLen {
  try {
    return clampCalcLen(Number(localStorage.getItem(CALC_LEN_KEY)));
  } catch {
    return DEFAULT_CALC_LEN;
  }
}
export function saveCalcLen(n: CalcLen): void {
  try {
    localStorage.setItem(CALC_LEN_KEY, String(n));
  } catch {
    /* storage unavailable */
  }
}

const sideOf = (fen: string): "w" | "b" => (fen.split(" ")[1] === "b" ? "b" : "w");

// ---- State machine ----

export interface CalcPly {
  /** Position the move was played from. */
  fen: string;
  uci: string;
  san: string;
  side: "w" | "b";
}
export interface CalcState {
  startFen: string;
  len: CalcLen;
  /** The position now. */
  fen: string;
  plies: CalcPly[];
}

export function startCalc(fen: string, len: CalcLen): CalcState {
  return { startFen: fen, len, fen, plies: [] };
}

/** All plies entered, or the game ended early (checkmate/stalemate/draw): the line is as long as it can be. */
export function isCalcComplete(s: CalcState): boolean {
  return s.plies.length >= s.len || (s.plies.length > 0 && new Chess(s.fen).isGameOver());
}

/** Play the next ply for the side to move. Null when the move is illegal or the line is already complete. */
export function playCalcMove(s: CalcState, move: { from: string; to: string; promotion?: string }): CalcState | null {
  if (isCalcComplete(s)) return null;
  const g = new Chess(s.fen);
  let m;
  try {
    m = g.move({ from: move.from, to: move.to, promotion: move.promotion || "q" });
  } catch {
    return null;
  }
  if (!m) return null;
  const ply: CalcPly = { fen: s.fen, uci: m.from + m.to + (m.promotion ?? ""), san: m.san, side: sideOf(s.fen) };
  return { ...s, fen: g.fen(), plies: [...s.plies, ply] };
}

export function takeBackCalc(s: CalcState): CalcState {
  const last = s.plies[s.plies.length - 1];
  return last ? { ...s, fen: last.fen, plies: s.plies.slice(0, -1) } : s;
}

/** "Ply 3 of 5 · Black to move" while calculating; "5 of 5 plies entered" once complete. */
export function calcStatusText(s: CalcState): string {
  if (isCalcComplete(s)) return `${s.plies.length} of ${s.len} plies entered${s.plies.length < s.len ? " (the game ends here)" : ""}`;
  return `Ply ${s.plies.length + 1} of ${s.len} · ${sideOf(s.fen) === "b" ? "Black" : "White"} to move`;
}

export interface PlyLabel {
  label: string;
  san: string;
}
/** SAN moves from `fen` as numbered labels ("1. e4", "1... e5"); stops at a move that does not replay. */
export function plyLabels(fen: string, sans: string[]): PlyLabel[] {
  const g = new Chess(fen);
  const out: PlyLabel[] = [];
  for (const san of sans) {
    const num = Number.parseInt(g.fen().split(" ")[5] ?? "1", 10) || 1;
    const white = g.turn() === "w";
    let m;
    try {
      m = g.move(san);
    } catch {
      break;
    }
    out.push({ label: white ? `${num}. ${m.san}` : `${num}... ${m.san}`, san: m.san });
  }
  return out;
}

// ---- Grading ----

export interface CalcPlyGrade {
  ply: number;
  san: string;
  label: string;
  side: "w" | "b";
  /** Played for the side that started the line (own move) rather than the opponent's reply. */
  own: boolean;
  /** False once an earlier ply diverged: the position differs, so this ply cannot be compared. */
  graded: boolean;
  matched: boolean;
}
export interface CalcDivergence {
  ply: number;
  own: boolean;
  /** Position the divergent ply was played from. */
  fen: string;
  san: string;
  result: GuessResult;
}
export interface CalcGrade {
  status: "ok" | "engine_unavailable";
  len: CalcLen;
  /** Plies the user entered (can be fewer than `len` when the game ended). */
  played: number;
  plies: CalcPlyGrade[];
  /** Unbroken run of matched plies from ply 1. */
  run: number;
  /** Plies that were judged (the run, plus the divergent ply if any). */
  graded: number;
  divergence: CalcDivergence | null;
  /** The engine's line from the start: the shared matched plies, then its best line from the divergence (or its top line when all matched). */
  engineSans: string[];
  /** How many leading plies of `engineSans` are the user's matched moves. */
  sharedPlies: number;
  /** Own-side / opponent-side counts over graded plies. */
  own: { matched: number; total: number };
  opp: { matched: number; total: number };
}

export interface GradeInput {
  state: CalcState;
  strict: boolean;
  analyze: AnalyzeLines;
  cache: LineCache;
  /** Called before each ply is judged (1-based), for the "Checking your line (ply 2 of 5)" state. */
  onProgress?: (ply: number, total: number) => void;
  /** Stored lines for the start position (the vetting search already cached them). */
  startLines?: MatchLine[];
}

/**
 * Judge the plies in order with the same judge as the step-by-step mode; stop at the first divergence. Engine
 * unavailable: nothing is graded and nothing should be counted.
 */
export async function gradeCalcLine(inp: GradeInput): Promise<CalcGrade> {
  const { state } = inp;
  const startSide = sideOf(state.startFen);
  const labels = plyLabels(state.startFen, state.plies.map((p) => p.san));
  const plies: CalcPlyGrade[] = state.plies.map((p, i) => ({ ply: i + 1, san: p.san, label: labels[i]?.label ?? p.san, side: p.side, own: p.side === startSide, graded: false, matched: false }));
  const base = { len: state.len, played: state.plies.length };
  const empty = { own: { matched: 0, total: 0 }, opp: { matched: 0, total: 0 } };
  let run = 0;
  let divergence: CalcDivergence | null = null;
  const own = { matched: 0, total: 0 };
  const opp = { matched: 0, total: 0 };
  for (let i = 0; i < state.plies.length; i++) {
    const p = state.plies[i];
    inp.onProgress?.(i + 1, state.plies.length);
    const r = await resolveGuess({ fen: p.fen, played: { uci: p.uci, san: p.san }, stored: i === 0 ? inp.startLines : undefined, strict: inp.strict, analyze: inp.analyze, cache: inp.cache });
    if (r.status === "engine_unavailable") {
      return { status: "engine_unavailable", ...base, plies: plies.map((x) => ({ ...x, graded: false, matched: false })), run: 0, graded: 0, divergence: null, engineSans: [], sharedPlies: 0, ...empty };
    }
    plies[i] = { ...plies[i], graded: true, matched: r.matched };
    const bucket = plies[i].own ? own : opp;
    bucket.total++;
    if (r.matched) {
      bucket.matched++;
      run++;
    } else {
      divergence = { ply: i + 1, own: plies[i].own, fen: p.fen, san: p.san, result: r };
      break;
    }
  }
  let engineSans: string[];
  let sharedPlies = 0;
  if (divergence) {
    sharedPlies = run;
    engineSans = [...state.plies.slice(0, run).map((p) => p.san), ...(divergence.result.lines[0]?.pvSan ?? [])].slice(0, state.len);
  } else {
    engineSans = (inp.cache.get(state.startFen)?.[0]?.pvSan ?? []).slice(0, state.len);
  }
  return { status: "ok", ...base, plies, run, graded: run + (divergence ? 1 : 0), divergence, engineSans, sharedPlies, own, opp };
}

/** "Calculated 4 of 5 plies · first divergence at ply 5 (your move)". */
export function calcHeadline(g: CalcGrade): string {
  const head = `Calculated ${g.run} of ${g.played} ${g.played === 1 ? "ply" : "plies"}`;
  if (!g.divergence) return g.run === g.played ? `${head} · every ply matched` : head;
  return `${head} · first divergence at ply ${g.divergence.ply} (${g.divergence.own ? "your move" : "opponent's reply"})`;
}

/** One sentence: whether the miss was the user's own ply or the opponent's reply. */
export function calcMissNote(g: CalcGrade): string | null {
  const d = g.divergence;
  if (!d) return null;
  if (d.own) return d.ply === 1 ? "You missed the best first move." : "You found the opponent's best replies so far but missed your own best continuation.";
  return "You found your own moves so far but missed the opponent's best reply.";
}

/** The played move's eval next to the best (mover POV in `color`), for the divergence. */
export function divergenceEvals(g: CalcGrade) {
  const d = g.divergence;
  return d ? displayEvals(d.result.bestCp, d.result.playedCp) : null;
}

// ---- Persisted stats (separate from Engine match's omnichess_engine_match_v1) ----

export interface LenCounts {
  lines: number;
  /** Lines in which every entered ply matched. */
  clean: number;
  matchedPlies: number;
}
export interface CalcStats {
  v: 1;
  goal: number;
  strict: boolean;
  /** Longest unbroken run of plies in one submitted line. */
  best: number;
  dayKey: string;
  todayLines: number;
  todayPlies: number;
  todayGoals: number;
  totalLines: number;
  totalPlies: number;
  ownMatched: number;
  ownTotal: number;
  oppMatched: number;
  oppTotal: number;
  byLen: Record<"3" | "5" | "7", LenCounts>;
}

const cnt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(1e9, Math.floor(v)) : 0);
export const clampCalcGoal = (n: unknown) => {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.round(n) : CALC_DEFAULT_GOAL;
  return Math.max(1, Math.min(CALC_MAX_GOAL, v));
};
const LEN_KEYS = ["3", "5", "7"] as const;

export function defaultCalcStats(now: Date = new Date()): CalcStats {
  return {
    v: 1, goal: CALC_DEFAULT_GOAL, strict: false, best: 0, dayKey: localDateKey(now), todayLines: 0, todayPlies: 0, todayGoals: 0, totalLines: 0, totalPlies: 0,
    ownMatched: 0, ownTotal: 0, oppMatched: 0, oppTotal: 0,
    byLen: { "3": { lines: 0, clean: 0, matchedPlies: 0 }, "5": { lines: 0, clean: 0, matchedPlies: 0 }, "7": { lines: 0, clean: 0, matchedPlies: 0 } },
  };
}

export function rollCalcDay(s: CalcStats, now: Date): CalcStats {
  const key = localDateKey(now);
  return s.dayKey === key ? s : { ...s, dayKey: key, todayLines: 0, todayPlies: 0, todayGoals: 0 };
}

/** Parse stored stats defensively, field by field. */
export function parseCalcStats(raw: string | null | undefined, now: Date = new Date()): CalcStats {
  const base = defaultCalcStats(now);
  if (!raw) return base;
  let p: unknown;
  try {
    p = JSON.parse(raw);
  } catch {
    return base;
  }
  if (typeof p !== "object" || p === null || Array.isArray(p)) return base;
  const r = p as Record<string, unknown>;
  const byLen = (r.byLen && typeof r.byLen === "object" ? r.byLen : {}) as Record<string, Record<string, unknown> | undefined>;
  const out: CalcStats = {
    ...base,
    goal: clampCalcGoal(r.goal),
    strict: r.strict === true,
    best: Math.min(cnt(r.best), CALC_LENGTHS[CALC_LENGTHS.length - 1]),
    dayKey: typeof r.dayKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.dayKey) ? r.dayKey : base.dayKey,
    todayLines: cnt(r.todayLines),
    todayPlies: cnt(r.todayPlies),
    todayGoals: cnt(r.todayGoals),
    totalLines: cnt(r.totalLines),
    totalPlies: cnt(r.totalPlies),
    ownTotal: cnt(r.ownTotal),
    ownMatched: Math.min(cnt(r.ownMatched), cnt(r.ownTotal)),
    oppTotal: cnt(r.oppTotal),
    oppMatched: Math.min(cnt(r.oppMatched), cnt(r.oppTotal)),
    byLen: { ...base.byLen },
  };
  for (const k of LEN_KEYS) {
    const lines = cnt(byLen[k]?.lines);
    out.byLen[k] = { lines, clean: Math.min(cnt(byLen[k]?.clean), lines), matchedPlies: cnt(byLen[k]?.matchedPlies) };
  }
  return rollCalcDay(out, now);
}

export function loadCalcStats(now: Date = new Date()): CalcStats {
  try {
    return parseCalcStats(localStorage.getItem(CALC_STATS_KEY), now);
  } catch {
    return defaultCalcStats(now);
  }
}
export function saveCalcStats(s: CalcStats): void {
  try {
    localStorage.setItem(CALC_STATS_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: stats just are not kept */
  }
}

/**
 * Fold one graded, submitted line into the stats. An engine-unavailable grade changes nothing. `goalReached` fires
 * once per line when its run is at least the goal.
 */
export function recordCalcLine(stats: CalcStats, g: CalcGrade, now: Date = new Date()): { stats: CalcStats; goalReached: boolean } {
  if (g.status !== "ok" || g.graded === 0) return { stats: rollCalcDay(stats, now), goalReached: false };
  const s = rollCalcDay(stats, now);
  const goalReached = g.run >= s.goal;
  const k = String(g.len) as "3" | "5" | "7";
  const len = s.byLen[k];
  return {
    goalReached,
    stats: {
      ...s,
      best: Math.max(s.best, g.run),
      todayLines: s.todayLines + 1,
      todayPlies: s.todayPlies + g.run,
      todayGoals: s.todayGoals + (goalReached ? 1 : 0),
      totalLines: s.totalLines + 1,
      totalPlies: s.totalPlies + g.run,
      ownMatched: s.ownMatched + g.own.matched,
      ownTotal: s.ownTotal + g.own.total,
      oppMatched: s.oppMatched + g.opp.matched,
      oppTotal: s.oppTotal + g.opp.total,
      byLen: { ...s.byLen, [k]: { lines: len.lines + 1, clean: len.clean + (!g.divergence ? 1 : 0), matchedPlies: len.matchedPlies + g.run } },
    },
  };
}

export const suggestedCalcGoal = (goal: number): number | null => (clampCalcGoal(goal) >= CALC_MAX_GOAL ? null : clampCalcGoal(goal) + 1);

/** Goal text: "Goal: 3 plies in a row". */
export const calcGoalText = (goal: number) => `${goal} ${goal === 1 ? "ply" : "plies"} in a row`;
