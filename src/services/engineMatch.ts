/**
 * Engine match: predict the engine's top moves and build a streak of matches.
 *
 * Pure logic only (no React, no engine import): the position picker, the match test,
 * the streak/goal state machine, the persisted stats, and the guess resolver that rates a
 * move from stored lines or, when needed, from a live search through an injected `analyze`
 * function. The UI and the Stockfish adapter live elsewhere.
 */
import { Chess } from "chess.js";
import { gamePhase, winProb } from "../engine/grading";
import type { AnalyzedMove, EngineCandidateLine, GameAnalysisReport, GamePhase } from "../types/chess";

export const MATCH_TOLERANCE_CP = 15;
/** A position needs a clear best move: it must beat the third-best by at least this much (mover POV, mates clamped). */
export const CLEAR_BEST_MARGIN_CP = 50;
/** At most this many moves may count as a match (lie within the tolerance of the best). */
export const MAX_MATCHING_MOVES = 2;
export const LIVE_DEPTH = 12;
export const LIVE_MULTIPV = 3;
export const MAX_GOAL = 10;
export const DEFAULT_GOAL = 3;
export const RECENT_KEY = "omnichess_engine_match_recent_v1";
export const STATS_KEY = "omnichess_engine_match_v1";
const RECENT_CAP = 300;
const CP_CEILING = 1000;
/** Plies 1-4 are skipped (early theory): a stored position needs ply >= this. */
const MIN_PLY = 5;

// ---- Lines ----

/** One engine candidate at a position, normalised. `cp` is White POV, mates clamped to +-1000. */
export interface MatchLine {
  uci: string;
  san: string;
  cp: number;
  /** Signed mate distance from White's POV, or null. */
  mate: number | null;
  pvSan: string[];
  pvUci: string[];
}

const clampCp = (n: number) => Math.max(-CP_CEILING, Math.min(CP_CEILING, n));

/** Mover-POV centipawns of a line. */
export const moverCp = (line: Pick<MatchLine, "cp">, color: "w" | "b") => (color === "w" ? line.cp : -line.cp);

/** Convert stored analysis candidate lines (SAN PVs, display-scaled scores) into MatchLines for `fen`. */
export function normalizeStoredLines(fen: string, topLines: EngineCandidateLine[] | undefined): MatchLine[] {
  const out: MatchLine[] = [];
  for (const l of topLines ?? []) {
    try {
      const g = new Chess(fen);
      const pvUci: string[] = [];
      const pvSan: string[] = [];
      for (const s of l.pv.length ? l.pv : [l.san]) {
        const m = g.move(s);
        pvSan.push(m.san);
        pvUci.push(m.from + m.to + (m.promotion ?? ""));
      }
      if (!pvUci.length) continue;
      const mate = l.isMate ? (l.score < 0 ? -(l.mateIn ?? 1) : l.mateIn ?? 1) : null;
      out.push({ uci: pvUci[0], san: pvSan[0], cp: l.isMate ? (l.score < 0 ? -CP_CEILING : CP_CEILING) : clampCp(l.score), mate, pvSan, pvUci });
    } catch {
      /* a line that does not replay is dropped */
    }
  }
  return out;
}

const stripSan = (s: string) => s.replace(/[+#!?]/g, "");

// ---- Match test ----

export interface PlayedMove {
  uci?: string;
  san?: string;
}

export interface JudgeOptions {
  /** Colour of the side to move. */
  color: "w" | "b";
  strict?: boolean;
  toleranceCp?: number;
}

export interface MoveJudgement {
  /** "unrated": the move is not in the lines and could still be within tolerance, so a search is needed. */
  verdict: "match" | "miss" | "unrated";
  /** Index of the played move in `lines`, or -1. */
  playedIndex: number;
  /** Mover-POV cp of the best line. */
  bestCp: number;
  playedCp: number | null;
  isTop: boolean;
}

function indexOfPlayed(played: PlayedMove, lines: MatchLine[]): number {
  if (played.uci) {
    const i = lines.findIndex((l) => l.uci === played.uci);
    if (i >= 0) return i;
  }
  if (played.san) {
    const s = stripSan(played.san);
    return lines.findIndex((l) => stripSan(l.san) === s);
  }
  return -1;
}

/** Judge a move against candidate lines (best first). Mover POV; mates are clamped, so any mate ties another mate. */
export function judgeMove(played: PlayedMove, lines: MatchLine[], opts: JudgeOptions): MoveJudgement {
  const tol = opts.toleranceCp ?? MATCH_TOLERANCE_CP;
  if (!lines.length) return { verdict: "unrated", playedIndex: -1, bestCp: 0, playedCp: null, isTop: false };
  const bestCp = Math.max(...lines.map((l) => moverCp(l, opts.color)));
  const idx = indexOfPlayed(played, lines);
  if (idx >= 0) {
    const playedCp = moverCp(lines[idx], opts.color);
    const ok = opts.strict ? idx === 0 : playedCp >= bestCp - tol;
    return { verdict: ok ? "match" : "miss", playedIndex: idx, bestCp, playedCp, isTop: idx === 0 };
  }
  if (opts.strict) return { verdict: "miss", playedIndex: -1, bestCp, playedCp: null, isTop: false };
  // Not listed: it is no better than the last listed line. If even that line is out of tolerance, it is a miss.
  const worstListed = Math.min(...lines.map((l) => moverCp(l, opts.color)));
  return { verdict: worstListed < bestCp - tol ? "miss" : "unrated", playedIndex: -1, bestCp, playedCp: null, isTop: false };
}

export function isMatch(played: PlayedMove, lines: MatchLine[], opts: JudgeOptions): boolean {
  return judgeMove(played, lines, opts).verdict === "match";
}

/** Which listed lines count as a match (for the result card). */
export function matchingIndexes(lines: MatchLine[], opts: JudgeOptions): number[] {
  if (!lines.length) return [];
  if (opts.strict) return [0];
  const tol = opts.toleranceCp ?? MATCH_TOLERANCE_CP;
  const best = Math.max(...lines.map((l) => moverCp(l, opts.color)));
  return lines.flatMap((l, i) => (moverCp(l, opts.color) >= best - tol ? [i] : []));
}

// ---- Position clarity ----

export interface ClarityOptions {
  color: "w" | "b";
  marginCp?: number;
  toleranceCp?: number;
}

/**
 * True when the position has a clear best move: fewer than three moves lie within the match tolerance of the
 * best, and the best beats the third-best by the margin. With only two lines known (stored analysis is
 * MultiPV 2, or the position has two legal moves) the third is unknown, so the check is the conservative
 * best - second >= margin. One line or none is never enough evidence.
 */
export function hasClearBestMove(lines: MatchLine[], opts: ClarityOptions): boolean {
  if (lines.length < 2) return false;
  const margin = opts.marginCp ?? CLEAR_BEST_MARGIN_CP;
  const tol = opts.toleranceCp ?? MATCH_TOLERANCE_CP;
  const cps = lines.map((l) => moverCp(l, opts.color)).sort((a, b) => b - a);
  if (cps.filter((c) => c >= cps[0] - tol).length > MAX_MATCHING_MOVES) return false;
  const reference = cps.length >= 3 ? cps[2] : cps[1];
  return cps[0] - reference >= margin;
}

/** What to show for the played move next to the best: search noise can rate it above the "best", so the two are shown as equal. */
export function displayEvals(bestCp: number, playedCp: number | null): { bestCp: number; playedCp: number | null; alsoBest: boolean } {
  if (playedCp === null) return { bestCp, playedCp, alsoBest: false };
  const best = Math.max(bestCp, playedCp);
  return { bestCp: best, playedCp, alsoBest: playedCp >= bestCp };
}

// ---- Guess resolution (stored lines, else a live search through an injected function) ----

export interface AnalyzeResult {
  lines: MatchLine[];
  /** False when the engine could not run; never fake lines. */
  available: boolean;
}
export type AnalyzeLines = (fen: string, opts: { depth: number; multipv: number }) => Promise<AnalyzeResult>;
export type LineCache = Map<string, MatchLine[]>;
export const createLineCache = (): LineCache => new Map();

export interface GuessInput {
  fen: string;
  played: PlayedMove;
  /** Lines already stored for this position (own games). */
  stored?: MatchLine[];
  strict: boolean;
  toleranceCp?: number;
  analyze: AnalyzeLines;
  cache?: LineCache;
}

export interface GuessResult {
  status: "ok" | "engine_unavailable";
  matched: boolean;
  /** Lines to show (best first, up to 3). */
  lines: MatchLine[];
  /** Indexes into `lines` that count as a match. */
  matchIndexes: number[];
  playedIndex: number;
  bestCp: number;
  playedCp: number | null;
  /** The opponent's reply along the engine line after the played move, if known. */
  replyUci: string | null;
  searched: boolean;
}

const FILE_RANK = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function moveFromUci(g: Chess, uci: string) {
  if (!FILE_RANK.test(uci)) return null;
  try {
    return g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
}

export async function resolveGuess(inp: GuessInput): Promise<GuessResult> {
  const g = new Chess(inp.fen);
  const color = g.turn();
  const jo: JudgeOptions = { color, strict: inp.strict, toleranceCp: inp.toleranceCp };
  const cache = inp.cache;
  const cached = cache?.get(inp.fen) ?? [];
  let lines = inp.stored?.length && inp.stored.length >= cached.length ? inp.stored : cached;
  let searched = false;

  const unavailable = (): GuessResult => ({ status: "engine_unavailable", matched: false, lines: [], matchIndexes: [], playedIndex: -1, bestCp: 0, playedCp: null, replyUci: null, searched });
  let j = judgeMove(inp.played, lines, jo);

  if (j.verdict === "unrated" || (!lines.length)) {
    const r = await inp.analyze(inp.fen, { depth: LIVE_DEPTH, multipv: LIVE_MULTIPV });
    if (!r.available || !r.lines.length) return unavailable();
    searched = true;
    lines = r.lines.slice(0, LIVE_MULTIPV);
    cache?.set(inp.fen, lines);
    j = judgeMove(inp.played, lines, jo);
  }

  let playedCp = j.playedCp;
  let replyUci: string | null = null;
  const playedLine = j.playedIndex >= 0 ? lines[j.playedIndex] : null;
  if (playedLine) replyUci = playedLine.pvUci[1] ?? null;

  if (j.playedCp === null) {
    // The move is not listed: rate it from the position after it (needed for a verdict when unrated, and for the "Your move" eval).
    const needed = j.verdict === "unrated";
    const m = moveFromUci(new Chess(inp.fen), inp.played.uci ?? "") ?? (inp.played.san ? safeSan(inp.fen, inp.played.san) : null);
    if (!m) {
      if (needed) return unavailable();
    } else {
      const after = new Chess(inp.fen);
      after.move(m);
      let whiteCp: number | null;
      if (after.isCheckmate()) whiteCp = color === "w" ? CP_CEILING : -CP_CEILING;
      else if (after.isDraw() || after.isStalemate()) whiteCp = 0;
      else {
        const afterFen = after.fen();
        let al = cache?.get(afterFen);
        if (!al) {
          let r: AnalyzeResult | null = null;
          try {
            r = await inp.analyze(afterFen, { depth: LIVE_DEPTH, multipv: 1 });
          } catch (e) {
            if (needed) throw e;
          }
          if (r && r.available && r.lines.length) {
            searched = true;
            al = r.lines.slice(0, 1);
            cache?.set(afterFen, al);
          }
        }
        whiteCp = al ? al[0].cp : null;
        if (al) replyUci = al[0].uci;
      }
      if (whiteCp === null) {
        if (needed) return unavailable();
      } else {
        playedCp = color === "w" ? whiteCp : -whiteCp;
        const tol = inp.toleranceCp ?? MATCH_TOLERANCE_CP;
        j = needed ? { ...j, verdict: playedCp >= j.bestCp - tol ? "match" : "miss", playedCp } : { ...j, playedCp };
      }
    }
  }

  return {
    status: "ok",
    matched: j.verdict === "match",
    lines: lines.slice(0, 3),
    matchIndexes: matchingIndexes(lines.slice(0, 3), jo),
    playedIndex: j.playedIndex,
    bestCp: j.bestCp,
    playedCp,
    replyUci,
    searched,
  };
}

function safeSan(fen: string, san: string) {
  try {
    return new Chess(fen).move(san);
  } catch {
    return null;
  }
}

// ---- Streak and goal ----

export interface StreakState {
  /** Consecutive matched moves in the current line (one sequence); reset by the caller for each new line. */
  streak: number;
  best: number;
  /** Matches made today. */
  daily: number;
}
export interface StreakUpdate extends StreakState {
  goalReached: boolean;
}

/** One guess. A miss resets the streak but keeps the best. `goalReached` fires once, when the streak first hits the goal. */
export function applyGuess(state: StreakState, matched: boolean, goal: number): StreakUpdate {
  if (!matched) return { ...state, streak: 0, goalReached: false };
  const streak = state.streak + 1;
  return { streak, best: Math.max(state.best, streak), daily: state.daily + 1, goalReached: streak === clampGoal(goal) };
}

export function clampGoal(n: unknown): number {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.round(n) : DEFAULT_GOAL;
  return Math.max(1, Math.min(MAX_GOAL, v));
}

/** The goal to offer after reaching `goal`, or null at the maximum. Never applied automatically. */
export function suggestedGoal(goal: number): number | null {
  const g = clampGoal(goal);
  return g >= MAX_GOAL ? null : g + 1;
}

// ---- Persisted stats ----

export interface PhaseCounts {
  guesses: number;
  matches: number;
}
export interface EngineMatchStats {
  v: 1;
  goal: number;
  strict: boolean;
  best: number;
  /** Local-date key (YYYY-MM-DD) of `today`. */
  dayKey: string;
  /** Matches and guesses made on `dayKey`. */
  todayMatches: number;
  todayGuesses: number;
  totalGuesses: number;
  totalMatches: number;
  /** Sequence plies on the starting side's own moves / on the opponent's replies. */
  ownMatched: number;
  ownTotal: number;
  oppMatched: number;
  oppTotal: number;
  /** Goals reached today (a run of `goal` matches in one line). */
  todayGoals: number;
  phases: Record<GamePhase, PhaseCounts>;
}

export function localDateKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const PHASES: GamePhase[] = ["opening", "middlegame", "endgame"];
const cnt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(1e9, Math.floor(v)) : 0);

export function defaultStats(now: Date = new Date()): EngineMatchStats {
  return {
    v: 1, goal: DEFAULT_GOAL, strict: false, best: 0, dayKey: localDateKey(now), todayMatches: 0, todayGuesses: 0,
    totalGuesses: 0, totalMatches: 0, ownMatched: 0, ownTotal: 0, oppMatched: 0, oppTotal: 0, todayGoals: 0,
    phases: { opening: { guesses: 0, matches: 0 }, middlegame: { guesses: 0, matches: 0 }, endgame: { guesses: 0, matches: 0 } },
  };
}

/** Parse stored stats defensively: anything unusable falls back to defaults, field by field. */
export function parseStats(raw: string | null | undefined, now: Date = new Date()): EngineMatchStats {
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
  const phases = (r.phases && typeof r.phases === "object" ? r.phases : {}) as Record<string, Record<string, unknown> | undefined>;
  const out: EngineMatchStats = {
    ...base,
    goal: clampGoal(r.goal),
    strict: r.strict === true,
    best: cnt(r.best),
    dayKey: typeof r.dayKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.dayKey) ? r.dayKey : base.dayKey,
    todayMatches: cnt(r.todayMatches),
    todayGuesses: cnt(r.todayGuesses),
    totalGuesses: cnt(r.totalGuesses),
    totalMatches: cnt(r.totalMatches),
    ownTotal: cnt(r.ownTotal),
    ownMatched: Math.min(cnt(r.ownMatched), cnt(r.ownTotal)),
    oppTotal: cnt(r.oppTotal),
    oppMatched: Math.min(cnt(r.oppMatched), cnt(r.oppTotal)),
    todayGoals: cnt(r.todayGoals),
    phases: { ...base.phases },
  };
  for (const ph of PHASES) out.phases[ph] = { guesses: cnt(phases[ph]?.guesses), matches: Math.min(cnt(phases[ph]?.matches), cnt(phases[ph]?.guesses)) };
  return rollDay(out, now);
}

/** A new local day starts today's counts from zero. */
export function rollDay(s: EngineMatchStats, now: Date): EngineMatchStats {
  const key = localDateKey(now);
  return s.dayKey === key ? s : { ...s, dayKey: key, todayMatches: 0, todayGuesses: 0, todayGoals: 0 };
}

export function loadStats(now: Date = new Date()): EngineMatchStats {
  try {
    return parseStats(localStorage.getItem(STATS_KEY), now);
  } catch {
    return defaultStats(now);
  }
}

export function saveStats(s: EngineMatchStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: stats just are not kept */
  }
}

/**
 * Fold one guess into the stats and the running run. `streak` is the matched run IN THE CURRENT LINE (the caller resets
 * it to 0 when a new starting position is shown); `best` is the longest such run. `own` says whether the guess was for
 * the side that started the sequence (true), the opponent's reply (false), or unknown (omitted: not counted by side).
 */
export function recordGuess(
  stats: EngineMatchStats,
  streak: number,
  matched: boolean,
  phase: GamePhase,
  now: Date = new Date(),
  own?: boolean,
): { stats: EngineMatchStats; streak: number; goalReached: boolean } {
  const s = rollDay(stats, now);
  const u = applyGuess({ streak, best: s.best, daily: s.todayMatches }, matched, s.goal);
  const ph = s.phases[phase] ?? { guesses: 0, matches: 0 };
  return {
    streak: u.streak,
    goalReached: u.goalReached,
    stats: {
      ...s,
      best: u.best,
      todayMatches: u.daily,
      todayGuesses: s.todayGuesses + 1,
      totalGuesses: s.totalGuesses + 1,
      totalMatches: s.totalMatches + (matched ? 1 : 0),
      todayGoals: s.todayGoals + (u.goalReached ? 1 : 0),
      ownTotal: s.ownTotal + (own === true ? 1 : 0),
      ownMatched: s.ownMatched + (own === true && matched ? 1 : 0),
      oppTotal: s.oppTotal + (own === false ? 1 : 0),
      oppMatched: s.oppMatched + (own === false && matched ? 1 : 0),
      phases: { ...s.phases, [phase]: { guesses: ph.guesses + 1, matches: ph.matches + (matched ? 1 : 0) } },
    },
  };
}

// ---- Recent positions ----

export function loadRecent(): string[] {
  try {
    const p = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(p) ? p.filter((x): x is string => typeof x === "string").slice(-RECENT_CAP) : [];
  } catch {
    return [];
  }
}

export function addRecent(recent: string[], id: string): string[] {
  return [...recent.filter((x) => x !== id), id].slice(-RECENT_CAP);
}

export function saveRecent(recent: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(-RECENT_CAP)));
  } catch {
    /* ignore */
  }
}

// ---- Position picker ----

export type PositionSource = "game" | "puzzle" | "opening";

export interface EngineMatchPosition {
  id: string;
  fen: string;
  source: PositionSource;
  phase: GamePhase;
  /** Stored engine lines (own games only); other positions are searched live after the guess. */
  lines?: MatchLine[];
  label: string;
}

export interface PickGame {
  id: string;
  playerColor: "w" | "b";
  analysis: Pick<GameAnalysisReport, "moves"> | null;
}
export interface PickPuzzle {
  id: string;
  fen: string;
  theme?: string;
}
export interface PickOptions {
  seed: number;
  /** Max positions returned (default 40). */
  count?: number;
  /** Ids to avoid (recently seen). They are used only if nothing else is left. */
  recent?: string[];
  includeOpenings?: boolean;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rnd: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Quiet opening positions: short mainline move lists, the position is the one after them. */
export const OPENING_LINES: string[] = [
  "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6",
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6",
  "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7",
  "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O",
  "e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7",
  "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5",
  "c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5",
  "Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7",
  "e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4",
  "d4 d5 Nf3 Nf6 Bf4 e6 e3 c5",
  "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4",
  "d4 Nf6 Nf3 g6 g3 Bg7 Bg2 O-O O-O d6",
];

function openingPositions(): EngineMatchPosition[] {
  const out: EngineMatchPosition[] = [];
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

/** True when the best move just recaptures on the square the opponent captured on. */
function isForcedRecapture(prev: AnalyzedMove | undefined, g: Chess, bestUci: string | undefined): boolean {
  if (!prev || !bestUci || !prev.san.includes("x")) return false;
  const m = moveFromUci(new Chess(g.fen()), bestUci);
  return !!m && m.isCapture() && m.to === prev.to;
}

/** Why a stored ply is (not) a good prediction exercise. Exported for tests. */
export function gamePositionFromMove(game: PickGame, idx: number): EngineMatchPosition | null {
  const moves = game.analysis?.moves;
  const mv = moves?.[idx];
  if (!moves || !mv || mv.color !== game.playerColor) return null;
  if (mv.ply < MIN_PLY || idx < MIN_PLY - 1) return null;
  if (!mv.fenBefore || !mv.topLines?.length) return null;
  let chess: Chess;
  try {
    chess = new Chess(mv.fenBefore);
  } catch {
    return null;
  }
  const legal = chess.moves().length;
  if (legal < 2) return null; // only move, or nothing to choose
  const lines = normalizeStoredLines(mv.fenBefore, mv.topLines);
  if (!lines.length) return null;
  const wp = winProb(lines[0].cp);
  const mover = game.playerColor === "w" ? wp : 1 - wp;
  if (mover > 0.95 || mover < 0.05) return null; // decided either way
  // Stored analysis has two lines: the conservative best-vs-second margin stands in for best-vs-third.
  if (!hasClearBestMove(lines, { color: game.playerColor })) return null;
  if (isForcedRecapture(moves[idx - 1], chess, mv.bestMoveUci ?? lines[0].uci)) return null;
  return {
    id: `g:${game.id}:${mv.ply}`,
    fen: mv.fenBefore,
    source: "game",
    phase: mv.phase ?? gamePhase(mv.fenBefore, mv.moveNumber),
    lines,
    label: `Your game, move ${mv.moveNumber}`,
  };
}

/**
 * Ordered queue of positions. Own-game positions come first and lead (three in every five when the
 * other kinds are available); puzzle-bank and opening positions add variety. Deterministic for a seed.
 * Recently seen ids are left out unless that would empty the queue.
 */
export function pickEngineMatchPositions(games: PickGame[], bank: PickPuzzle[], opts: PickOptions): EngineMatchPosition[] {
  const rnd = mulberry32(opts.seed);
  const count = Math.max(1, opts.count ?? 40);
  const recent = new Set(opts.recent ?? []);

  const own: EngineMatchPosition[] = [];
  for (const game of games) game.analysis?.moves.forEach((_, i) => {
    const p = gamePositionFromMove(game, i);
    if (p) own.push(p);
  });

  const puzzles: EngineMatchPosition[] = [];
  for (const b of bank) {
    try {
      const g = new Chess(b.fen);
      if (g.moves().length < 2) continue;
      const parts = b.fen.split(" ");
      puzzles.push({ id: `p:${b.id}`, fen: b.fen, source: "puzzle", phase: gamePhase(b.fen, Number.parseInt(parts[5] ?? "20", 10) || 20), label: "Puzzle position" });
    } catch {
      /* invalid fen */
    }
  }
  const openings = opts.includeOpenings === false ? [] : openingPositions();

  const split = (list: EngineMatchPosition[]) => {
    const fresh = shuffled(list.filter((p) => !recent.has(p.id)), rnd);
    const old = shuffled(list.filter((p) => recent.has(p.id)), rnd);
    return { fresh, old };
  };
  const o = split(own), p = split(puzzles), op = split(openings);
  const pools = { own: [...o.fresh], puz: [...p.fresh], op: [...op.fresh] };

  const out: EngineMatchPosition[] = [];
  const seen = new Set<string>();
  const push = (x: EngineMatchPosition | undefined) => {
    if (x && !seen.has(x.id) && out.length < count) {
      seen.add(x.id);
      out.push(x);
      return true;
    }
    return false;
  };
  // Pattern per five: own, own, puzzle, own, opening; an empty pool hands its slot to the next kind.
  const pattern: (keyof typeof pools)[] = ["own", "own", "puz", "own", "op"];
  const order: (keyof typeof pools)[] = ["own", "puz", "op"];
  let guard = 0;
  while (out.length < count && (pools.own.length || pools.puz.length || pools.op.length) && guard++ < 10000) {
    for (const slot of pattern) {
      const kinds = [slot, ...order.filter((k) => k !== slot)];
      const k = kinds.find((kk) => pools[kk].length);
      if (!k) break;
      push(pools[k].shift());
    }
  }
  // Nothing fresh left: fall back to what was seen recently so the queue is never empty.
  if (!out.length) for (const x of [...o.old, ...p.old, ...op.old]) push(x);
  return out;
}

// ---- Vetting before a position is shown ----

export interface VetResult {
  /** "clear": show it. "unclear": skip silently. "unavailable": the engine could not run (never fake lines). */
  status: "clear" | "unclear" | "unavailable";
  lines: MatchLine[];
}

/**
 * Check a position with a live MultiPV 3 search (cached by FEN) before it is shown, so the clear-best-move test
 * applies to every source; it is used for the STARTING position of a sequence only. The lines stay in the cache and are reused to judge the guess.
 */
export async function vetPosition(fen: string, analyze: AnalyzeLines, cache?: LineCache, opts: { minPlies?: number } = {}): Promise<VetResult> {
  const color = new Chess(fen).turn();
  let lines = cache?.get(fen) ?? [];
  if (lines.length < Math.min(LIVE_MULTIPV, new Chess(fen).moves().length)) {
    const r = await analyze(fen, { depth: LIVE_DEPTH, multipv: LIVE_MULTIPV });
    if (!r.available || !r.lines.length) return { status: "unavailable", lines: [] };
    lines = r.lines.slice(0, LIVE_MULTIPV);
    cache?.set(fen, lines);
  }
  // A sequence needs a line to play along: a too-short top line is skipped like an unclear position.
  const longEnough = !opts.minPlies || (lines[0]?.pvUci.length ?? 0) >= opts.minPlies;
  return { status: longEnough && hasClearBestMove(lines, { color }) ? "clear" : "unclear", lines };
}
