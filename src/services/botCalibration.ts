/**
 * How the user really scores against each engine level, and what that says about their strength.
 *
 * The bots' "Engine Elo" is Stockfish's UCI_Elo scale, NOT a Chess.com / Lichess rating, so the honest way to
 * place the user on it is their own results. Everything here is pure; only games vs the engine (platform
 * "local") count, and the stored record shape is unchanged: the bot identity lives in the PGN headers
 *   [Bot "sf-elo-1700"] [BotElo "1700"] | [BotSkill "4"] [BotLabel "Engine Elo 1700"] (+ the existing [TimeControl]).
 * Older saved games without the headers are recognised from the opponent name ("Stockfish (Engine Elo 1400)").
 *
 * Formulas (the same ones the UI explains):
 *  - score s = (wins + draws / 2) / games.
 *  - shrunk score s' = (points + 1) / (games + 2): one pseudo-win and one pseudo-loss, i.e. two pseudo-games at 0.5,
 *    so a few games can never claim an extreme result.
 *  - gap = 400 * log10(s' / (1 - s')): the Elo difference whose standard expectation equals s'. Clamped to +-800.
 *  - estimate vs one bot = botEngineElo + gap, rounded to the nearest 50.
 *  - estimateOffset: games-weighted mean over levels with >= 3 games and a known engine Elo; no claim below 5 games.
 */
import type { GameRecord, TimeClass } from "./gameTypes";

export type Confidence = "few games" | "rough" | "fair";

/** Fewer than this many games against the bots overall: no strength claim at all. */
export const MIN_GAMES_FOR_CLAIM = 5;
/** A level needs at least this many games to feed the combined estimate. */
export const MIN_GAMES_PER_LEVEL = 3;
const MAX_GAP = 800;
/** Estimates stay inside what the engine scale can sensibly describe. */
const ESTIMATE_MIN = 800;
const ESTIMATE_MAX = 3300;

export function confidenceFor(games: number): Confidence {
  return games < 5 ? "few games" : games < 10 ? "rough" : "fair";
}

// ------------------------------------------------------------------ bot identity

export interface BotIdentity {
  /** "sf-elo-1700", "sf-skill-4", "sf-full". */
  key: string;
  elo?: number;
  skill?: number;
  /** "Engine Elo 1700", "Skill Level 4", "Unlimited". */
  label: string;
  /** The [TimeControl] header ("300+2", "-"), when present. */
  timeControl?: string;
}

/** Stable key for a bot level: Elo and Skill levels by value (custom "about your level" bots join their Elo's row). */
export function botKeyFor(b: { id?: string; elo?: number; skill?: number }): string | null {
  if (b.elo !== undefined && Number.isFinite(b.elo)) return `sf-elo-${Math.round(b.elo)}`;
  if (b.skill !== undefined && Number.isFinite(b.skill)) return `sf-skill-${Math.round(b.skill)}`;
  return b.id || null;
}

function header(pgn: string, name: string): string | undefined {
  const m = new RegExp(`^\\[${name} "([^"]*)"\\]`, "m").exec(pgn);
  return m?.[1];
}

function labelFor(elo: number | undefined, skill: number | undefined, key: string): string {
  if (elo !== undefined) return `Engine Elo ${elo}`;
  if (skill !== undefined) return `Skill Level ${skill}`;
  return key === "sf-full" ? "Unlimited" : key;
}

/** The bot a saved game was played against; null for games from chess.com / lichess or unrecognisable opponents. */
export function botOfGame(g: Pick<GameRecord, "platform" | "pgn" | "white" | "black" | "playerColor">): BotIdentity | null {
  if (g.platform !== "local") return null;
  const timeControl = header(g.pgn ?? "", "TimeControl");
  const tc = timeControl !== undefined ? { timeControl } : {};
  const hBot = header(g.pgn ?? "", "Bot");
  if (hBot) {
    const e = Number(header(g.pgn, "BotElo"));
    const s = Number(header(g.pgn, "BotSkill"));
    const elo = header(g.pgn, "BotElo") !== undefined && Number.isFinite(e) ? e : undefined;
    const skill = header(g.pgn, "BotSkill") !== undefined && Number.isFinite(s) ? s : undefined;
    const key = botKeyFor({ id: hBot, elo, skill }) ?? hBot;
    return { key, elo, skill, label: header(g.pgn, "BotLabel") || labelFor(elo, skill, key), ...tc };
  }
  // Older games: "Stockfish (Engine Elo 1400)" / "Stockfish (Skill Level 4)" / "Stockfish (Unlimited)" / "Stockfish".
  const opp = (g.playerColor === "w" ? g.black : g.white).name;
  if (!/stockfish/i.test(opp)) return null;
  const elo = /engine elo (\d{3,4})/i.exec(opp)?.[1];
  if (elo) return { key: `sf-elo-${Number(elo)}`, elo: Number(elo), label: `Engine Elo ${Number(elo)}`, ...tc };
  const skill = /skill level (\d{1,2})/i.exec(opp)?.[1];
  if (skill) return { key: `sf-skill-${Number(skill)}`, skill: Number(skill), label: `Skill Level ${Number(skill)}`, ...tc };
  return { key: "sf-full", label: "Unlimited", ...tc };
}

// ------------------------------------------------------------------ aggregation

export interface Tally {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** Points / games, 0..1. */
  score: number;
}

export interface BotResult extends Tally {
  key: string;
  elo?: number;
  skill?: number;
  label: string;
  /** Same tally per time class (only classes with games). */
  byClass: Partial<Record<TimeClass, Tally>>;
}

const emptyTally = (): Tally => ({ games: 0, wins: 0, draws: 0, losses: 0, score: 0 });

function addTo(t: Tally, outcome: GameRecord["outcome"]): void {
  t.games++;
  if (outcome === "win") t.wins++;
  else if (outcome === "loss") t.losses++;
  else t.draws++;
  t.score = (t.wins + t.draws / 2) / t.games;
}

/** A game that was actually played out: unknown / abandoned endings do not count (an explicit resignation is a loss). */
function isFinished(g: GameRecord): boolean {
  const t = (g.termination || "").toLowerCase();
  return t !== "" && t !== "unknown" && t !== "abandoned";
}

/** The user's results per bot level, weakest level first (Skill levels, then Elo ascending, then unlimited). */
export function botResults(games: readonly GameRecord[]): BotResult[] {
  const map = new Map<string, BotResult>();
  for (const g of games) {
    if (!isFinished(g)) continue;
    const bot = botOfGame(g);
    if (!bot) continue;
    let r = map.get(bot.key);
    if (!r) {
      r = { ...emptyTally(), key: bot.key, elo: bot.elo, skill: bot.skill, label: bot.label, byClass: {} };
      map.set(bot.key, r);
    }
    addTo(r, g.outcome);
    const c = (r.byClass[g.timeClass] ??= emptyTally());
    addTo(c, g.outcome);
  }
  const rank = (r: BotResult) => (r.skill !== undefined ? r.skill : r.elo !== undefined ? 100 + r.elo : 1e6);
  return [...map.values()].sort((a, b) => rank(a) - rank(b));
}

// ------------------------------------------------------------------ the numbers

/** Elo difference implied by a score vs the bot, after shrinking toward 50% (see the file header). */
export function impliedGap(score: number, games: number): { gap: number; shrunk: number; confidence: Confidence } {
  const n = Math.max(0, games);
  const points = Math.min(1, Math.max(0, score)) * n;
  const shrunk = (points + 1) / (n + 2);
  const gap = Math.max(-MAX_GAP, Math.min(MAX_GAP, 400 * Math.log10(shrunk / (1 - shrunk))));
  return { gap: Math.round(gap), shrunk, confidence: confidenceFor(n) };
}

const round50 = (n: number) => Math.round(n / 50) * 50;
const clampEstimate = (n: number) => Math.min(ESTIMATE_MAX, Math.max(ESTIMATE_MIN, n));

export interface HumanEquivalent {
  /** Rounded to 50, on the engine scale. */
  elo: number;
  confidence: Confidence;
  text: string;
}

/** "About 1950 on the engine scale" from the score against one bot; null under 5 games (no claim). */
export function humanEquivalent(botEngineElo: number, score: number, games: number): HumanEquivalent | null {
  if (games < MIN_GAMES_FOR_CLAIM) return null;
  const { gap, confidence } = impliedGap(score, games);
  const elo = clampEstimate(round50(botEngineElo + gap));
  return { elo, confidence, text: `about ${elo} on the engine scale` };
}

export interface RatingsLike {
  byClass: Partial<Record<TimeClass, number>>;
  latest: number | null;
}

export interface OffsetEstimate {
  /** The user's strength on the engine scale, rounded to 50. */
  estimate: number;
  /** Games behind it (levels with >= 3 games only). */
  games: number;
  levels: number;
  confidence: Confidence;
  /** The user's own rating compared with, and the time class it is for (null = latest rated game). */
  rating: number | null;
  ratingClass: TimeClass | null;
  /** estimate - rating; null without a rating. */
  difference: number | null;
  verdict: "easier" | "harder" | "similar" | null;
}

/** Time class with the most games across the given results (ties: first seen), or null. */
function dominantClass(results: readonly BotResult[]): TimeClass | null {
  const counts = new Map<TimeClass, number>();
  for (const r of results) for (const [c, t] of Object.entries(r.byClass) as [TimeClass, Tally][]) counts.set(c, (counts.get(c) ?? 0) + t.games);
  let best: TimeClass | null = null;
  let max = 0;
  for (const [c, n] of counts) if (c !== "unknown" && n > max) { best = c; max = n; }
  return best;
}

/**
 * One estimate of the user's strength on the engine scale from every level with >= 3 games (weighted by games),
 * compared with their own rating for `ratingClass` (default: the class they played most vs the bots, then their
 * latest rating). Null when fewer than 5 games back it: no claim.
 */
export function estimateOffset(results: readonly BotResult[], ratings?: RatingsLike | null, ratingClass?: TimeClass | null): OffsetEstimate | null {
  const used = results.filter((r) => r.elo !== undefined && r.games >= MIN_GAMES_PER_LEVEL);
  const games = used.reduce((s, r) => s + r.games, 0);
  if (games < MIN_GAMES_FOR_CLAIM) return null;
  const sum = used.reduce((s, r) => s + r.games * ((r.elo as number) + impliedGap(r.score, r.games).gap), 0);
  const estimate = clampEstimate(round50(sum / games));
  const cls = ratingClass ?? dominantClass(used);
  const classRating = cls ? ratings?.byClass[cls] : undefined;
  const rating = classRating ?? ratings?.latest ?? null;
  const difference = rating ? estimate - rating : null;
  return {
    estimate, games, levels: used.length, confidence: confidenceFor(games),
    rating, ratingClass: classRating !== undefined ? cls : null, difference,
    verdict: difference === null ? null : difference >= 100 ? "easier" : difference <= -100 ? "harder" : "similar",
  };
}

// ------------------------------------------------------------------ words

/** "5.5/6" / "5/6". */
export function scoreText(t: Pick<Tally, "wins" | "draws" | "games">): string {
  const pts = t.wins + t.draws / 2;
  return `${Number.isInteger(pts) ? pts : pts.toFixed(1)}/${t.games}`;
}

/** "5-1-0" as W-D-L. */
export const wdlText = (t: Pick<Tally, "wins" | "draws" | "losses">) => `${t.wins}-${t.draws}-${t.losses}`;

/** The plain-language line for one bot level; never claims anything under 5 games. */
export function levelLine(r: BotResult): string {
  const base = `You scored ${scoreText(r)} against ${r.label}.`;
  if (r.games < MIN_GAMES_FOR_CLAIM) return `${base} Too few games to say much: play a few more.`;
  if (r.elo === undefined) return `${base} This level has no engine Elo, so it is not used for the estimate.`;
  const he = humanEquivalent(r.elo, r.score, r.games);
  return he ? `${base} Your results suggest ${he.text} (${he.confidence}).` : base;
}

/** The headline for the combined estimate, e.g. "...higher than your blitz rating of 1432: the bots are easier than their label for you." */
export function offsetLine(o: OffsetEstimate): string {
  const head = `Across ${o.games} games your results suggest your strength is about ${o.estimate} on the engine scale (${o.confidence}).`;
  if (o.rating === null || o.verdict === null) return head;
  const which = `your ${o.ratingClass ?? "latest"} rating of ${o.rating}`;
  if (o.verdict === "similar") return `${head} That is close to ${which}.`;
  return o.verdict === "easier"
    ? `${head} That is higher than ${which}: the bots are easier than their label for you.`
    : `${head} That is lower than ${which}: the bots are harder than their label for you.`;
}

/** Small muted line under a bot in the picker: "You: 5/6 (rough)". */
export function pickerLine(r: Pick<BotResult, "wins" | "draws" | "games">): string {
  return `You: ${scoreText(r)} (${confidenceFor(r.games)})`;
}
