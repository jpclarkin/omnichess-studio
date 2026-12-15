/**
 * Turns analyzed games into plain, checkable statistics about your play.
 * Everything here is a pure function of the stored games (no guessing,
 * no invented ratings): ratings come from the platforms themselves.
 */
import { Chess } from "chess.js";
import type { AnalyzedMove, GamePhase } from "../types/chess";
import { materialBalance } from "../engine/grading";
import { isEngineTopFlagged } from "../engine/gradeDisplay";
import { aggregateExpected, expectedScoreAfterMove12 } from "./openingExpected";
import { uciLineFens } from "../engine/stockfishService";
import type { GameRecord, Outcome, Platform, TimeClass } from "./gameStore";
import { computePerformanceTrends, type PerfTrends } from "./performanceTrend";
import { motifsForMistake, TAGGED_TYPES, type MotifId } from "./tacticMotifs";

export type MistakeType =
  | "hung_material"
  | "missed_tactic"
  | "missed_mate"
  | "allowed_mate"
  | "opening"
  | "endgame"
  | "positional";

export const MISTAKE_LABELS: Record<MistakeType, string> = {
  hung_material: "Left material en prise",
  missed_tactic: "Missed a winning tactic",
  missed_mate: "Missed a checkmate",
  allowed_mate: "Allowed a checkmate",
  opening: "Opening inaccuracy",
  endgame: "Endgame technique",
  positional: "Positional / planning error",
};

export interface MistakeExample {
  id: string; // `${gameId}#${ply}`
  gameId: string;
  ply: number;
  moveNumber: number;
  fen: string;
  color: "w" | "b";
  playedSan: string;
  bestSan: string;
  bestLineSan: string[];
  /** Engine score of the position (White POV), used to judge alternative answers in drills. */
  scoreBefore: { cp: number; mate: number | null } | null;
  type: MistakeType;
  /** Primary tactical motif of the engine's better move (missed_tactic / missed_mate / hung_material only; unset when none was found). */
  motif?: MotifId;
  motifs?: MotifId[];
  grade: AnalyzedMove["grade"];
  winDrop: number;
  phase: GamePhase;
  timeTrouble: boolean;
  opponent: string;
  endTime: number;
  url: string;
}

export interface OpeningStat {
  key: string;
  color: "w" | "b";
  name: string;
  eco: string | null;
  games: number;
  score: number; // 0..1
  avgEvalAt12: number | null; // centipawns from your side
  /** Mean win probability (0..1) after move 12 over games that reach it; null if none. */
  expectedScore: number | null;
  /** Games the expected score is based on (analyzed and reaching move 12). */
  expectedGames: number;
  openingAccuracy: number | null;
  sampleGameIds: string[];
  /** Most recent game in this group (by endTime). */
  latestGameId: string;
  latestEndTime: number;
}

export interface RatingSeries {
  platform: Platform;
  timeClass: TimeClass;
  points: { t: number; rating: number }[];
  latest: number;
  change30d: number | null;
}

export interface PeriodStats {
  games: number;
  accuracy: number | null;
  blundersPerGame: number | null;
  score: number | null;
}

/**
 * Conversion of winning positions. Definition (one sentence): of the analyzed games in the
 * window, "winning" games are those where the engine rated you +3 or better (or a forced mate
 * for you) after any move in the game; "converted" are the winning games you went on to win.
 */
export interface ConversionStats {
  /** Analyzed games in the window (the denominator every Improvement figure shares). */
  windowGames: number;
  /** Games where you reached +3 or better at some point. */
  winningGames: number;
  /** Of those, how many you won. */
  converted: number;
  /** Ids of winning games you drew or lost. */
  thrown: string[];
}

/** Caption stating what a conversion figure counts, its window and sample size. */
export function conversionCaption(c: ConversionStats): string {
  return `${c.converted} of ${c.winningGames} games where you reached +3 or better (engine eval after any move, or a forced mate) were wins, among your last ${c.windowGames} analyzed games.`;
}

/** True if the engine rated this analyzed game +3 or better for the player after any move, or found a forced mate for them. */
export function reachedWinning(g: GameRecord): boolean {
  const a = g.analysis;
  if (!a) return false;
  const s = sideSign(g.playerColor);
  return a.moves.some((m) => (s * m.evalAfter >= 300 && Math.abs(m.evalAfter) < 9000) || (m.scoreAfter?.mate != null && m.scoreAfter.mate * s > 0));
}

export interface Insights {
  gamesTotal: number;
  analyzedGames: number;
  windowGames: number;
  record: Record<Outcome, number>;
  avgAccuracy: number | null;
  phase: Record<GamePhase, { accuracy: number | null; errorsPer100: number | null; moves: number }>;
  mistakes: MistakeExample[];
  /** Inaccuracy-grade drills only; deliberately excluded from `mistakes` and every stat derived from it. */
  inaccuracies: MistakeExample[];
  mistakeCounts: Record<MistakeType, number>;
  timeTroubleMistakes: number;
  totalMistakes: number;
  /** Error-graded moves skipped because the played move was the engine's top move (a deeper search lowered its eval). */
  engineTopMoveFlags: number;
  conversion: ConversionStats;
  openings: OpeningStat[];
  recent: PeriodStats;
  previous: PeriodStats;
  ratings: RatingSeries[];
  /** Rolling performance estimate vs actual rating, from the full archive (not the stats window). */
  perfTrends: PerfTrends;
  byTimeClass: { timeClass: TimeClass; games: number; score: number; accuracy: number | null }[];
}

export const MISTAKE_GRADES = new Set(["mistake", "blunder", "missed_win"]);
const sideSign = (c: "w" | "b") => (c === "w" ? 1 : -1);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const scoreOf = (o: Outcome) => (o === "win" ? 1 : o === "draw" ? 0.5 : 0);

function sanLineToUci(fen: string, sans: string[]): string[] {
  const g = new Chess(fen);
  const out: string[] = [];
  for (const s of sans) {
    try {
      const m = g.move(s);
      out.push(m.from + m.to + (m.promotion ?? ""));
    } catch {
      break;
    }
  }
  return out;
}

/** Material (from the mover's side) after following `uci` for up to `plies` moves. */
function materialAfter(fen: string, uci: string[], plies: number, color: "w" | "b"): number {
  const fens = uciLineFens(fen, uci.slice(0, plies));
  return sideSign(color) * materialBalance(fens.length ? fens[fens.length - 1] : fen);
}

// Classifying replays positions with chess.js, which is slow; a move's classification
// never changes, so remember it per move object (unchanged games keep their objects).
const mistakeTypeCache = new WeakMap<AnalyzedMove, MistakeType>();

export function classifyMistake(m: AnalyzedMove): MistakeType {
  let type = mistakeTypeCache.get(m);
  if (!type) {
    type = classifyMistakeUncached(m);
    mistakeTypeCache.set(m, type);
  }
  return type;
}

function classifyMistakeUncached(m: AnalyzedMove): MistakeType {
  const s = sideSign(m.color);
  const before = m.scoreBefore;
  const after = m.scoreAfter;
  if (after?.mate != null && after.mate * s < 0) return "allowed_mate";
  if (before?.mate != null && before.mate * s > 0 && !(after?.mate != null && after.mate * s > 0)) return "missed_mate";

  // Opponent's best reply wins material you just left hanging.
  if (m.replyLineUci?.length) {
    const matNow = s * materialBalance(m.fenAfter);
    const matLater = materialAfter(m.fenAfter, m.replyLineUci, 2, m.color);
    if (matNow - matLater >= 2) return "hung_material";
  }
  // The engine's best move would have won material and you didn't play it.
  if (m.bestLineSan?.length) {
    const bestUci = sanLineToUci(m.fenBefore, m.bestLineSan);
    const matBefore = s * materialBalance(m.fenBefore);
    const gain = materialAfter(m.fenBefore, bestUci, 3, m.color) - matBefore;
    if (gain >= 2) return "missed_tactic";
  }
  if (m.phase === "opening") return "opening";
  if (m.phase === "endgame") return "endgame";
  return "positional";
}

/**
 * Time-trouble threshold, relative to the time control:
 *   threshold seconds = clamp(share * initialSeconds, floorSeconds, capSeconds)
 * With the defaults (5%, 5s..45s): 60s -> 5s, 180s -> 9s, 300s -> 15s, 600s -> 30s, 900s+ -> 45s.
 * Unknown base time falls back to the old flat 30 seconds. (Increment is not stored on GameRecord.)
 */
export const TIME_TROUBLE = { share: 0.05, floorSeconds: 5, capSeconds: 45, unknownSeconds: 30 } as const;

/** Seconds on the clock below which a move counts as time trouble. */
export function timeTroubleSeconds(initialSeconds?: number | null): number {
  const c = TIME_TROUBLE;
  if (!initialSeconds || initialSeconds <= 0) return c.unknownSeconds;
  return Math.max(c.floorSeconds, Math.min(c.capSeconds, c.share * initialSeconds));
}

/** General wording of the rule, for text that spans time controls. */
export function timeTroubleRule(): string {
  const c = TIME_TROUBLE;
  return `under ${Math.round(c.share * 100)}% of the starting clock (at least ${c.floorSeconds} and at most ${c.capSeconds} seconds)`;
}

/** Wording for one game's threshold, e.g. "under 15s". */
export function timeTroubleLabel(initialSeconds?: number | null): string {
  return `under ${Math.round(timeTroubleSeconds(initialSeconds))}s`;
}

export function isTimeTrouble(clock: number | null | undefined, initialSeconds?: number | null): boolean {
  if (clock == null) return false;
  return clock < timeTroubleSeconds(initialSeconds);
}

/** The slice of a game a drill / mistake example needs (a GameRecord satisfies it). */
export interface MistakeGameSource {
  id: string;
  playerColor: "w" | "b";
  initialSeconds?: number | null;
  white: { name: string };
  black: { name: string };
  endTime: number;
  url: string;
}

/**
 * The ONE place a graded move of the user's becomes a drill (`MistakeExample`, id `${gameId}#${ply}`).
 * `computeInsights` and the Review "Review my mistakes" walkthrough both call it, so ids, classification
 * and fields cannot drift. The caller decides inclusion (grade filter + `isEngineTopFlagged`).
 */
export function mistakeExampleFor(g: MistakeGameSource, m: AnalyzedMove): { example: MistakeExample; type: MistakeType; timeTrouble: boolean } {
  const phase = m.phase ?? "middlegame";
  const type = classifyMistake(m);
  const tt = isTimeTrouble(m.clock, g.initialSeconds);
  const tags = TAGGED_TYPES.has(type) ? motifsForMistake(`${g.id}#${m.ply}`, m.fenBefore, m.bestLineSan, m.bestMoveSan) : undefined;
  const example: MistakeExample = {
    id: `${g.id}#${m.ply}`,
    gameId: g.id,
    ply: m.ply,
    moveNumber: m.moveNumber,
    fen: m.fenBefore,
    color: m.color,
    playedSan: m.san,
    bestSan: m.bestMoveSan,
    bestLineSan: m.bestLineSan ?? [m.bestMoveSan],
    scoreBefore: m.scoreBefore ?? null,
    type,
    ...(tags ? { motif: tags.primary!, motifs: tags.motifs } : {}),
    grade: m.grade,
    winDrop: m.winDrop ?? 0,
    phase,
    timeTrouble: tt,
    opponent: g.playerColor === "w" ? g.black.name : g.white.name,
    endTime: g.endTime,
    url: g.url,
  };
  return { example, type, timeTrouble: tt };
}

function periodStats(games: GameRecord[]): PeriodStats {
  if (!games.length) return { games: 0, accuracy: null, blundersPerGame: null, score: null };
  const accs: number[] = [];
  let blunders = 0;
  for (const g of games) {
    const a = g.analysis!;
    accs.push(g.playerColor === "w" ? a.whiteAccuracy : a.blackAccuracy);
    blunders += a.gradeCounts[g.playerColor].blunder + a.gradeCounts[g.playerColor].missed_win;
  }
  return {
    games: games.length,
    accuracy: mean(accs),
    blundersPerGame: blunders / games.length,
    score: mean(games.map((g) => scoreOf(g.outcome))),
  };
}

function ratingSeries(games: GameRecord[]): RatingSeries[] {
  const groups = new Map<string, GameRecord[]>();
  for (const g of games) {
    if (!g.rated || g.platform === "local") continue;
    const k = `${g.platform}|${g.timeClass}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(g);
  }
  const out: RatingSeries[] = [];
  for (const [k, gs] of groups) {
    const [platform, timeClass] = k.split("|") as [Platform, TimeClass];
    const points = gs
      .map((g) => ({ t: g.endTime, rating: (g.playerColor === "w" ? g.white.rating : g.black.rating) ?? NaN }))
      .filter((p) => !Number.isNaN(p.rating))
      .sort((a, b) => a.t - b.t);
    if (points.length < 2) continue;
    const latest = points[points.length - 1];
    const monthAgo = latest.t - 30 * 86_400_000;
    const base = points.find((p) => p.t >= monthAgo);
    out.push({ platform, timeClass, points, latest: latest.rating, change30d: base ? latest.rating - base.rating : null });
  }
  return out.sort((a, b) => b.points.length - a.points.length);
}

/**
 * @param games all stored games (newest first)
 * @param window how many of the most recent analyzed games to base stats on
 */
export function computeInsights(games: GameRecord[], window = 100): Insights {
  const sorted = [...games].sort((a, b) => b.endTime - a.endTime);
  const analyzed = sorted.filter((g) => g.analysis);
  const win = analyzed.slice(0, window);

  const record: Record<Outcome, number> = { win: 0, loss: 0, draw: 0 };
  const phaseAcc: Record<GamePhase, number[]> = { opening: [], middlegame: [], endgame: [] };
  const phaseErr: Record<GamePhase, number> = { opening: 0, middlegame: 0, endgame: 0 };
  const mistakes: MistakeExample[] = [];
  const inaccuracies: MistakeExample[] = [];
  const mistakeCounts = Object.fromEntries(Object.keys(MISTAKE_LABELS).map((k) => [k, 0])) as Record<MistakeType, number>;
  let timeTroubleMistakes = 0;
  let engineTopMoveFlags = 0;
  const conversion: ConversionStats = { windowGames: win.length, winningGames: 0, converted: 0, thrown: [] as string[] };
  const openingMap = new Map<string, { stat: OpeningStat; evals: number[]; accs: number[]; scores: number[]; exps: (number | null)[] }>();
  const accAll: number[] = [];

  for (const g of win) {
    const a = g.analysis!;
    record[g.outcome]++;
    const mine = a.moves.filter((m) => m.color === g.playerColor);
    accAll.push(g.playerColor === "w" ? a.whiteAccuracy : a.blackAccuracy);
    const s = sideSign(g.playerColor);

    // Converting winning positions: you reached ≥ +3 (from your side) at some point.
    if (reachedWinning(g)) {
      conversion.winningGames++;
      if (g.outcome === "win") conversion.converted++;
      else conversion.thrown.push(g.id);
    }

    for (const m of mine) {
      const phase = m.phase ?? "middlegame";
      if (m.accuracy != null) phaseAcc[phase].push(m.accuracy);
      const isInaccuracy = m.grade === "inaccuracy";
      if (!isInaccuracy && !MISTAKE_GRADES.has(m.grade)) continue;
      // The engine's own top move is never a "better move was X" drill, whatever the deeper search said.
      if (isEngineTopFlagged(m)) { engineTopMoveFlags++; continue; }
      const { example, type, timeTrouble: tt } = mistakeExampleFor(g, m);
      if (!isInaccuracy) {
        phaseErr[phase]++;
        mistakeCounts[type]++;
        if (tt) timeTroubleMistakes++;
      }
      (isInaccuracy ? inaccuracies : mistakes).push(example);
    }

    // Openings, grouped by your color + opening family (text before ":").
    const family = (g.openingName ?? "Unknown opening").split(":")[0].trim();
    const key = `${g.playerColor}|${family}`;
    if (!openingMap.has(key)) {
      openingMap.set(key, {
        stat: { key, color: g.playerColor, name: family, eco: g.eco, games: 0, score: 0, avgEvalAt12: null, expectedScore: null, expectedGames: 0, openingAccuracy: null, sampleGameIds: [], latestGameId: g.id, latestEndTime: g.endTime },
        evals: [], accs: [], scores: [], exps: [],
      });
    }
    const o = openingMap.get(key)!;
    o.stat.games++;
    if (g.endTime > o.stat.latestEndTime) { o.stat.latestEndTime = g.endTime; o.stat.latestGameId = g.id; }
    o.scores.push(scoreOf(g.outcome));
    if (o.stat.sampleGameIds.length < 5) o.stat.sampleGameIds.push(g.id);
    const at12 = a.moves.find((m) => m.ply === 24) ?? a.moves[a.moves.length - 1];
    if (at12 && Math.abs(at12.evalAfter) < 9000) o.evals.push(s * at12.evalAfter);
    o.exps.push(expectedScoreAfterMove12(a.moves, g.playerColor));
    mine.filter((m) => m.moveNumber <= 12 && m.accuracy != null).forEach((m) => o.accs.push(m.accuracy!));
  }

  const openings = [...openingMap.values()]
    .map(({ stat, evals, accs, scores, exps }) => {
      const agg = aggregateExpected(exps);
      return {
      ...stat,
      expectedScore: agg.expected,
      expectedGames: agg.games,
      score: mean(scores) ?? 0,
      avgEvalAt12: evals.length ? Math.round(mean(evals)!) : null,
      openingAccuracy: accs.length ? Math.round(mean(accs)!) : null,
      };
    })
    .sort((a, b) => b.games - a.games);

  const phase = Object.fromEntries(
    (["opening", "middlegame", "endgame"] as GamePhase[]).map((p) => {
      const n = phaseAcc[p].length;
      return [p, { moves: n, accuracy: n ? Math.round(mean(phaseAcc[p])!) : null, errorsPer100: n ? (phaseErr[p] / n) * 100 : null }];
    })
  ) as Insights["phase"];

  const tcMap = new Map<TimeClass, GameRecord[]>();
  // Games vs the engine have no meaningful time class (and no rating): they never enter time-class stats.
  win.filter((g) => g.platform !== "local").forEach((g) => tcMap.set(g.timeClass, [...(tcMap.get(g.timeClass) ?? []), g]));

  return {
    gamesTotal: sorted.length,
    analyzedGames: analyzed.length,
    windowGames: win.length,
    record,
    avgAccuracy: accAll.length ? Math.round(mean(accAll)!) : null,
    phase,
    mistakes: mistakes.sort((a, b) => b.endTime - a.endTime || b.winDrop - a.winDrop),
    inaccuracies: inaccuracies.sort((a, b) => b.endTime - a.endTime || b.winDrop - a.winDrop),
    mistakeCounts,
    timeTroubleMistakes,
    totalMistakes: mistakes.length,
    engineTopMoveFlags,
    conversion,
    openings,
    recent: periodStats(analyzed.slice(0, 20)),
    previous: periodStats(analyzed.slice(20, 40)),
    ratings: ratingSeries(sorted),
    perfTrends: computePerformanceTrends(sorted),
    byTimeClass: [...tcMap.entries()].map(([timeClass, gs]) => ({
      timeClass,
      games: gs.length,
      score: mean(gs.map((g) => scoreOf(g.outcome))) ?? 0,
      accuracy: periodStats(gs).accuracy,
    })),
  };
}
