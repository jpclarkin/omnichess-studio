/**
 * Data-driven pattern mining: finds slices of your own moves (piece moved, phase, time left,
 * position state, ...) where you make mistakes far more often than your own average.
 *
 * Pure function of the stored games. Rates use ALL your analyzed moves as the denominator
 * (not only the mistakes), and the mistake definition matches `Insights.mistakes`
 * (mistake / blunder / missed_win, minus engine-top-move flags).
 *
 * Statistical safeguards (all tested):
 *  - a slice needs >= MIN_OPPORTUNITIES moves, >= MIN_MISTAKES mistakes across >= MIN_GAMES games;
 *  - its rate must be >= MIN_LIFT x your overall mistake rate (and still >= MIN_SHRUNK_LIFT after shrinkage);
 *  - ranking uses shrinkage toward your baseline, shrunk = (mistakes + k*baseline) / (opportunities + k),
 *    and scores the win-chance cost that exceeds what the baseline rate would explain, so a small lucky
 *    slice cannot outrank a well-sampled one;
 *  - a pair slice explained by one of its single dimensions (similar lift) is dropped for the simpler one,
 *    slices sharing most of their mistakes are not both shown, at most 2 per dimension family, 6 overall;
 *  - trivial single slices (colour alone, time control alone) are never reported.
 */
import { scoreToCp } from "../engine/grading";
import { isEngineTopFlagged } from "../engine/gradeDisplay";
import { isTimeTrouble } from "./insights";
import type { GameRecord } from "./gameTypes";
import type { AnalyzedMove } from "../types/chess";
import { plural } from "./plural";

export const MIN_OPPORTUNITIES = 25;
export const MIN_MISTAKES = 4;
export const MIN_GAMES = 3;
export const MIN_LIFT = 1.5;
export const MIN_SHRUNK_LIFT = 1.3;
export const SHRINKAGE_K = 20;
export const MAX_PATTERNS = 6;
export const MAX_PER_FAMILY = 2;
/** Analyzed games needed before any pattern is reported. */
export const MIN_ANALYZED_GAMES = 20;
/** Minimum moves in each half of the window for a trend. */
export const TREND_MIN_OPPORTUNITIES = 10;
const DEDUP_SINGLE_RATIO = 0.85;
const OVERLAP_LIMIT = 0.7;

const MISTAKE_GRADES = new Set(["mistake", "blunder", "missed_win"]);

export type Dim = "piece" | "phase" | "color" | "time" | "state" | "capture" | "check" | "moveNo" | "opening" | "opponent" | "timeControl";
export type PatternDimensions = Partial<Record<Dim, string>>;
export type Reliability = "low" | "medium" | "high";
export type TrendStatus = "improving" | "steady" | "worsening" | "new" | "unknown";

export interface PatternTrend {
  status: TrendStatus;
  /** Recent rate minus older rate, in percentage points; null when unknown. */
  changePp: number | null;
  /** Mistake rate (0..1) in the older half of the window; set when the trend is known. */
  olderRate?: number;
  /** Mistake rate (0..1) in the recent half of the window; set when the trend is known. */
  recentRate?: number;
  /** Games in the recent half, for wording like "over your last 15 games". */
  recentGames?: number;
}

export interface Pattern {
  /** Stable across runs: the sorted dimension=value pairs. */
  id: string;
  title: string;
  /** One plain sentence with the numbers. */
  explanation: string;
  dimensions: PatternDimensions;
  mistakes: number;
  opportunities: number;
  rate: number;
  baselineRate: number;
  lift: number;
  /** Win-chance lost in these mistakes, in percentage points (sum of winDrop x 100). */
  costPct: number;
  games: number;
  /** Share (0..1) of all your mistakes that fall in this slice. */
  share: number;
  reliability: Reliability;
  /** Ids of this slice's mistakes (same ids as Insights.mistakes), costliest first. */
  drillIds: string[];
  trend: PatternTrend;
  /** Ranking score (shrunk avoidable cost); higher is more important. */
  score: number;
}

export interface PatternResult {
  patterns: Pattern[];
  analyzedGames: number;
  ownMoves: number;
  mistakes: number;
  baselineRate: number;
  /** False when there are too few analyzed games for reliable patterns. */
  enough: boolean;
  minGames: number;
}

export interface PatternOpts {
  /** Most recent analyzed games to use (matches computeInsights). */
  window?: number;
  /** Analyzed games needed before reporting anything. */
  minGames?: number;
  maxPatterns?: number;
}

// ---------------------------------------------------------------- features

interface MoveRow {
  gameId: string;
  id: string;
  mistake: boolean;
  cost: number; // winDrop 0..1 for mistakes
  recent: boolean;
  vals: Partial<Record<Dim, string>>;
}

function pieceOf(san: string): string {
  const c = san[0];
  if (c === "O") return "K"; // castling is a king move
  return c >= "A" && c <= "Z" ? c : "P";
}

function moveBucket(n: number): string {
  return n <= 10 ? "1-10" : n <= 20 ? "11-20" : n <= 30 ? "21-30" : "31+";
}

function stateOf(m: AnalyzedMove): string | null {
  const s = m.color === "w" ? 1 : -1;
  const cp = m.scoreBefore ? scoreToCp(m.scoreBefore) : m.evalBefore;
  if (cp == null || Number.isNaN(cp)) return null;
  const v = s * cp;
  if (v >= 300) return "ahead";
  if (v <= -300) return "behind";
  if (Math.abs(v) <= 100) return "balanced";
  return null; // in between: not a clear state
}

function timeBucket(clock: number | null | undefined, initial: number | null): string | null {
  if (clock == null) return null;
  if (isTimeTrouble(clock, initial)) return "low";
  if (!initial) return null;
  return clock > initial * 0.5 ? "plenty" : "medium";
}

function openingFamily(g: GameRecord): string | null {
  const name = g.openingName?.split(":")[0].trim();
  return name ? `${g.playerColor}|${name}` : null;
}

function opponentBand(g: GameRecord): string | null {
  const mine = g.playerColor === "w" ? g.white.rating : g.black.rating;
  const theirs = g.playerColor === "w" ? g.black.rating : g.white.rating;
  if (mine == null || theirs == null) return null;
  const d = theirs - mine;
  return d >= 50 ? "higher" : d <= -50 ? "lower" : "similar";
}

const SINGLE_SKIP = new Set<Dim>(["color", "timeControl"]);
const DIMS: Dim[] = ["piece", "phase", "color", "time", "state", "capture", "check", "moveNo", "opening", "opponent", "timeControl"];

const PAIRS: [Dim, Dim][] = (() => {
  const out: [Dim, Dim][] = [];
  for (let i = 0; i < DIMS.length; i++)
    for (let j = i + 1; j < DIMS.length; j++) {
      const [a, b] = [DIMS[i], DIMS[j]];
      if ((a === "color" && b === "opening") || (a === "phase" && b === "moveNo")) continue; // redundant by construction
      out.push([a, b]);
    }
  return out;
})();

// ---------------------------------------------------------------- accumulation

interface Acc {
  dims: PatternDimensions;
  opps: number;
  mistakes: number;
  cost: number;
  games: Set<string>;
  ids: { id: string; cost: number }[];
  recentOpps: number;
  recentMistakes: number;
  olderOpps: number;
  olderMistakes: number;
  /** Games in the recent half where this situation came up (the trend's actual recent sample). */
  recentGameIds: Set<string>;
}

function bump(map: Map<string, Acc>, key: string, dims: () => PatternDimensions, r: MoveRow) {
  let a = map.get(key);
  if (!a) {
    a = { dims: dims(), opps: 0, mistakes: 0, cost: 0, games: new Set(), ids: [], recentOpps: 0, recentMistakes: 0, olderOpps: 0, olderMistakes: 0, recentGameIds: new Set() };
    map.set(key, a);
  }
  a.opps++;
  if (r.recent) {
    a.recentOpps++;
    a.recentGameIds.add(r.gameId);
  }
  else a.olderOpps++;
  if (r.mistake) {
    a.mistakes++;
    a.cost += r.cost;
    a.games.add(r.gameId);
    a.ids.push({ id: r.id, cost: r.cost });
    if (r.recent) a.recentMistakes++;
    else a.olderMistakes++;
  }
}

// ---------------------------------------------------------------- statistics

/** Rate shrunk toward the baseline: (mistakes + k*baseline) / (opportunities + k). */
export function shrunkRate(mistakes: number, opportunities: number, baseline: number, k = SHRINKAGE_K): number {
  return (mistakes + k * baseline) / (opportunities + k);
}

/**
 * Ranking score: the win-chance cost (percentage points) in excess of what your baseline rate would
 * explain, scaled by how much of the shrunk rate is real excess. Small samples shrink toward the baseline
 * and so score near zero however large their raw lift.
 */
export function rankScore(costPct: number, mistakes: number, opportunities: number, baseline: number, k = SHRINKAGE_K): number {
  const sr = shrunkRate(mistakes, opportunities, baseline, k);
  if (sr <= 0) return 0;
  return costPct * Math.max(0, (sr - baseline) / sr);
}

export function reliabilityOf(opportunities: number, mistakes: number, games: number): Reliability {
  if (opportunities >= 80 && mistakes >= 10 && games >= 6) return "high";
  if (opportunities >= 40 && mistakes >= 6 && games >= 4) return "medium";
  return "low";
}

/** Recent half vs older half of the window. Noise is not a trend: needs both halves sampled and a clear gap. */
export function trendOf(recentOpps: number, recentMistakes: number, olderOpps: number, olderMistakes: number, recentGames?: number): PatternTrend {
  if (recentOpps < TREND_MIN_OPPORTUNITIES || olderOpps < TREND_MIN_OPPORTUNITIES) return { status: "unknown", changePp: null };
  const r = recentMistakes / recentOpps;
  const o = olderMistakes / olderOpps;
  const changePp = (r - o) * 100;
  const detail = { changePp, olderRate: o, recentRate: r, ...(recentGames ? { recentGames } : {}) };
  if (olderMistakes === 0 && recentMistakes >= 2) return { status: "new", ...detail };
  const tol = Math.max(0.03, 0.25 * o);
  if (r - o > tol) return { status: "worsening", ...detail };
  if (o - r > tol) return { status: "improving", ...detail };
  return { status: "steady", ...detail };
}

const pctWhole = (x: number) => `${Math.round(x * 100)}%`;

/** Plain-words trend for a pattern chip, from the two half-window rates; null when there is no trend to show. */
export function trendLabel(t: PatternTrend): string | null {
  if (t.status === "unknown") return null;
  if (t.status === "steady") return "Steady";
  const span = t.recentGames ? `over your last ${plural(t.recentGames, "game")} with this pattern` : "in your recent games";
  if (t.olderRate == null || t.recentRate == null) {
    return t.status === "improving" ? "Improving" : t.status === "worsening" ? "Getting worse" : "New lately";
  }
  const from = pctWhole(t.olderRate);
  const to = pctWhole(t.recentRate);
  if (t.status === "improving") return `Improving: mistake rate down from ${from} to ${to} ${span}`;
  if (t.status === "worsening") return `Getting worse: mistake rate up from ${from} to ${to} ${span}`;
  return `New lately: mistake rate was ${from} before, now ${to} ${span}`;
}

/** Tooltip for the trend chip: says what is compared. */
export function trendTip(t: PatternTrend): string {
  const recent = t.recentGames ? `your most recent ${plural(t.recentGames, "game")} with this pattern` : "your more recent games";
  return `Compares how often these moves were mistakes in ${recent} with the older games in the same window. A change smaller than the noise shows as steady.`;
}

/** Cost in "games' worth of win chances": 100 win-chance points are one game. */
export function costGamesWorth(costPct: number): string {
  const n = Math.max(0, costPct) / 100;
  if (n < 0.1) return "less than a tenth of a game's";
  if (n >= 9.95) return `${Math.round(n)} games'`;
  const one = n.toFixed(1);
  return one === "1.0" ? "1 game's" : `${one} games'`;
}

export function costSentence(costPct: number): string {
  return `These mistakes cost you about ${costGamesWorth(costPct)} worth of win chances.`;
}

export const COST_TIP = "Every mistake gives away some chance of winning. Adding up what these mistakes gave away, beyond what your usual mistake rate would explain, is about this many games' worth of results (100 percentage points of win chance = 1 game).";

// ---------------------------------------------------------------- text

const PIECE_NAMES: Record<string, string> = { K: "King", Q: "Queen", R: "Rook", B: "Bishop", N: "Knight", P: "Pawn" };
const PHASE_TEXT: Record<string, string> = { opening: "in the opening", middlegame: "in the middlegame", endgame: "in the endgame" };
const TIME_TEXT: Record<string, string> = { plenty: "with plenty of time left", medium: "with a moderate clock", low: "when low on time" };
const STATE_TEXT: Record<string, string> = { ahead: "when you are clearly ahead", behind: "when you are clearly behind", balanced: "in level positions" };
const OPP_TEXT: Record<string, string> = { higher: "against higher-rated opponents", lower: "against lower-rated opponents", similar: "against similarly rated opponents" };

export function patternTitle(d: PatternDimensions): string {
  const piece = d.piece ? PIECE_NAMES[d.piece] ?? d.piece : null;
  let head: string;
  if (d.check) head = piece ? `${piece} checks` : "Checking moves";
  else if (d.capture === "capture") head = piece ? `${piece} captures` : "Captures";
  else if (d.capture === "quiet") head = piece ? `Quiet ${piece} moves` : "Quiet (non-capturing) moves";
  else head = piece ? `${piece} moves` : "Moves";
  const tail: string[] = [];
  if (d.phase) tail.push(PHASE_TEXT[d.phase]);
  if (d.moveNo) tail.push(`around moves ${d.moveNo}`);
  if (d.time) tail.push(TIME_TEXT[d.time]);
  if (d.state) tail.push(STATE_TEXT[d.state]);
  if (d.opening) {
    const [c, name] = d.opening.split("|");
    tail.push(`as ${c === "w" ? "White" : "Black"} in the ${name}`);
  } else if (d.color) tail.push(`as ${d.color === "w" ? "White" : "Black"}`);
  if (d.opponent) tail.push(OPP_TEXT[d.opponent]);
  if (d.timeControl) tail.push(`in ${d.timeControl} games`);
  return [head, ...tail].join(" ");
}

const pct0 = (x: number) => `${Math.round(x * 100)}%`;

export function patternExplanation(p: Pick<Pattern, "title" | "rate" | "baselineRate" | "lift" | "costPct" | "games">): string {
  return `${p.title}: ${pct0(p.rate)} of these moves are mistakes versus ${pct0(p.baselineRate)} overall (${p.lift.toFixed(1)}x), costing you about ${costGamesWorth(p.costPct)} worth of win chances over ${p.games} ${p.games === 1 ? "game" : "games"}.`;
}

// ---------------------------------------------------------------- mining

export function minePatterns(games: GameRecord[], opts: PatternOpts = {}): PatternResult {
  const window = opts.window ?? 100;
  const minGames = opts.minGames ?? MIN_ANALYZED_GAMES;
  const maxPatterns = opts.maxPatterns ?? MAX_PATTERNS;
  const analyzed = games.filter((g) => g.analysis).sort((a, b) => b.endTime - a.endTime).slice(0, window);
  const recentCount = Math.floor(analyzed.length / 2);

  const rows: MoveRow[] = [];
  analyzed.forEach((g, gi) => {
    const recent = gi < recentCount;
    const fam = openingFamily(g);
    const opp = opponentBand(g);
    for (const m of g.analysis!.moves) {
      if (m.color !== g.playerColor) continue;
      const mistake = MISTAKE_GRADES.has(m.grade) && !isEngineTopFlagged(m);
      const san = m.san ?? "";
      const vals: MoveRow["vals"] = {
        piece: pieceOf(san),
        phase: m.phase ?? "middlegame",
        color: m.color,
        capture: san.includes("x") ? "capture" : "quiet",
        moveNo: moveBucket(m.moveNumber),
        timeControl: g.timeClass === "unknown" ? undefined : g.timeClass,
      };
      if (san.includes("+") || san.includes("#")) vals.check = "check";
      const t = timeBucket(m.clock, g.initialSeconds);
      if (t) vals.time = t;
      const s = stateOf(m);
      if (s) vals.state = s;
      if (fam) vals.opening = fam;
      if (opp) vals.opponent = opp;
      rows.push({ gameId: g.id, id: `${g.id}#${m.ply}`, mistake, cost: mistake ? m.winDrop ?? 0 : 0, recent, vals });
    }
  });

  const totalMistakes = rows.filter((r) => r.mistake).length;
  const baselineRate = rows.length ? totalMistakes / rows.length : 0;
  const base: PatternResult = { patterns: [], analyzedGames: analyzed.length, ownMoves: rows.length, mistakes: totalMistakes, baselineRate, enough: analyzed.length >= minGames, minGames };
  if (!base.enough || totalMistakes === 0) return base;

  const slices = new Map<string, Acc>();
  for (const r of rows) {
    const v = r.vals;
    for (const d of DIMS) {
      const x = v[d];
      if (x === undefined || SINGLE_SKIP.has(d)) continue;
      bump(slices, `${d}=${x}`, () => ({ [d]: x }), r);
    }
    for (const [a, b] of PAIRS) {
      const x = v[a];
      const y = v[b];
      if (x === undefined || y === undefined) continue;
      bump(slices, `${a}=${x}&${b}=${y}`, () => ({ [a]: x, [b]: y }), r);
    }
  }
  // Singles skipped as reportable (color, timeControl) are still looked up when deduplicating pairs.
  const singleLift = (d: Dim, x: string): number => {
    const a = slices.get(`${d}=${x}`);
    if (a) return a.opps && baselineRate ? a.mistakes / a.opps / baselineRate : 0;
    return 0;
  };
  // Colour / time-control singles are not accumulated above, so derive them from the rows on demand.
  const lazySingle = new Map<string, number>();
  const trivialSingleLift = (d: Dim, x: string): number => {
    const key = `${d}=${x}`;
    let v = lazySingle.get(key);
    if (v === undefined) {
      let o = 0;
      let mi = 0;
      for (const r of rows) if (r.vals[d] === x) { o++; if (r.mistake) mi++; }
      v = o && baselineRate ? mi / o / baselineRate : 0;
      lazySingle.set(key, v);
    }
    return v;
  };

  interface Cand extends Pattern { family: string; idSet: Set<string> }
  const cands: Cand[] = [];
  for (const [key, a] of slices) {
    if (a.opps < MIN_OPPORTUNITIES || a.mistakes < MIN_MISTAKES || a.games.size < MIN_GAMES) continue;
    const rate = a.mistakes / a.opps;
    const lift = rate / baselineRate;
    if (lift < MIN_LIFT) continue;
    if (shrunkRate(a.mistakes, a.opps, baselineRate) / baselineRate < MIN_SHRUNK_LIFT) continue;
    const dimKeys = Object.keys(a.dims) as Dim[];
    // Pair explained by one of its singles with a similar lift: keep the simpler single.
    if (dimKeys.length === 2) {
      const explained = dimKeys.some((d) => {
        const x = a.dims[d]!;
        const sl = SINGLE_SKIP.has(d) ? trivialSingleLift(d, x) : singleLift(d, x);
        return sl >= lift * DEDUP_SINGLE_RATIO;
      });
      if (explained) continue;
    }
    const costPct = a.cost * 100;
    const title = patternTitle(a.dims);
    const ids = [...a.ids].sort((x, y) => y.cost - x.cost).map((x) => x.id);
    const p: Cand = {
      id: key,
      title,
      explanation: "",
      dimensions: a.dims,
      mistakes: a.mistakes,
      opportunities: a.opps,
      rate,
      baselineRate,
      lift,
      costPct,
      games: a.games.size,
      share: a.mistakes / totalMistakes,
      reliability: reliabilityOf(a.opps, a.mistakes, a.games.size),
      drillIds: ids,
      trend: trendOf(a.recentOpps, a.recentMistakes, a.olderOpps, a.olderMistakes, a.recentGameIds.size),
      score: rankScore(costPct, a.mistakes, a.opps, baselineRate),
      family: dimKeys.sort().join("+"),
      idSet: new Set(ids),
    };
    p.explanation = patternExplanation(p);
    cands.push(p);
  }

  cands.sort((a, b) => b.score - a.score || a.family.length - b.family.length || (a.id < b.id ? -1 : 1));
  const chosen: Cand[] = [];
  const perFamily = new Map<string, number>();
  for (const c of cands) {
    if (chosen.length >= maxPatterns) break;
    if ((perFamily.get(c.family) ?? 0) >= MAX_PER_FAMILY) continue;
    const overlaps = chosen.some((s) => {
      let inter = 0;
      for (const id of c.idSet) if (s.idSet.has(id)) inter++;
      return inter / Math.min(c.idSet.size, s.idSet.size) > OVERLAP_LIMIT;
    });
    if (overlaps) continue;
    chosen.push(c);
    perFamily.set(c.family, (perFamily.get(c.family) ?? 0) + 1);
  }
  base.patterns = chosen.map(({ family: _f, idSet: _s, ...p }) => p);
  return base;
}
