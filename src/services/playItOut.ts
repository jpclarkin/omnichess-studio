/**
 * "Play it out": start an engine game from a drill or reviewed position, so the user can practise
 * converting a win or holding a worse position. Everything here is pure (or a tiny registry); the
 * App owns the board state. Engine games are not stored in this app, and the engine plays through
 * the normal bot path (stockfishService, high priority), so there is no second worker.
 */
import { Chess } from "chess.js";
import { BOT_PROFILES } from "../data/bots";
import type { BotProfile } from "../types/chess";
import type { CoachingPrefs } from "./coachingPrefs";
import type { GameRecord, TimeClass } from "./gameTypes";
import type { BotGamePayload } from "./practiceLog";
import { MIN_GAMES_FOR_CLAIM, type OffsetEstimate } from "./botCalibration";

// ---- Strength ----

/** UCI_Elo range Stockfish accepts (the engine smoke test prints 1320-3190). */
export const ENGINE_ELO_MIN = 1320;
export const ENGINE_ELO_MAX = 3190;
/** Used when there is no rating to go on. */
export const DEFAULT_PLAY_IT_OUT_ELO = 1400;

export type PlayItOutKind = "conversion" | "hold";

export interface PlayerRatings {
  byClass: Partial<Record<TimeClass, number>>;
  /** Rating in the most recent rated game, any class. */
  latest: number | null;
}

export interface PlayItOutLevel {
  /** UCI_Elo (engine scale); absent when `skill` is used instead. */
  elo?: number;
  /** Skill Level 0-20, for players below UCI_Elo's minimum. */
  skill?: number;
  basis: "manual" | "rating" | "default" | "calibration";
  kind: PlayItOutKind;
  /** The rating the level came from (basis "rating"), and the time class it is for; null class = latest rated game. */
  rating?: number;
  ratingClass?: TimeClass | null;
}

/** Newest rated game per time class (and overall) gives the user's current rating. */
export function latestRatingsByClass(games: readonly GameRecord[]): PlayerRatings {
  const byClass: Partial<Record<TimeClass, number>> = {};
  const seen: Partial<Record<TimeClass, number>> = {};
  let latest: number | null = null;
  let latestAt = -1;
  for (const g of games) {
    if (g.platform === "local" || !g.rated) continue;
    const r = (g.playerColor === "w" ? g.white : g.black).rating;
    if (typeof r !== "number" || !Number.isFinite(r) || r <= 0) continue;
    if (g.endTime > (seen[g.timeClass] ?? -1)) {
      seen[g.timeClass] = g.endTime;
      byClass[g.timeClass] = r;
    }
    if (g.endTime > latestAt) {
      latestAt = g.endTime;
      latest = r;
    }
  }
  return { byClass, latest };
}

function levelFor(rating: number): { elo?: number; skill?: number } {
  // Measured (bot ladder): Skill 4 is stronger than Engine Elo 1400, so it must not be the pick for players
  // rated below the Elo range. Under 1200 the weakest skill setting is the gentlest level there is.
  if (rating < 1200) return { skill: 0 };
  const snapped = Math.round(rating / 50) * 50;
  return { elo: Math.min(ENGINE_ELO_MAX, Math.max(ENGINE_ELO_MIN, snapped)) };
}

/**
 * The engine level for a play-it-out game. Coaching prefs decide: bot level on "manual" with a saved
 * Elo uses that Elo; otherwise about the user's rating in the drill game's time class (falling back to
 * their latest rated game, then to 1400), clamped to what the engine supports. The ratings are
 * Chess.com/Lichess ones and UCI_Elo is an engine scale, so this is "about" their level, not exact.
 */
export function pickPlayItOutElo(
  prefs: Pick<CoachingPrefs, "adaptation" | "manual"> | null | undefined,
  ratings: PlayerRatings | null | undefined,
  timeClass: TimeClass | null | undefined,
  mistakeKind: PlayItOutKind,
  calibration?: Pick<OffsetEstimate, "estimate" | "games"> | null,
): PlayItOutLevel {
  const manual = prefs?.adaptation.botLevel === "manual" ? prefs.manual.botElo : null;
  if (manual) return { ...levelFor(manual), basis: "manual", kind: mistakeKind };
  // The user's own results vs the bots place them on the engine scale; use that instead of assuming Elo == rating.
  // Below the engine's minimum (or without enough games) the rating mapping below still applies.
  if (calibration && calibration.games >= MIN_GAMES_FOR_CLAIM && calibration.estimate >= ENGINE_ELO_MIN) {
    const snapped = Math.round(calibration.estimate / 50) * 50;
    return { elo: Math.min(ENGINE_ELO_MAX, Math.max(ENGINE_ELO_MIN, snapped)), basis: "calibration", kind: mistakeKind };
  }
  const classRating = timeClass ? ratings?.byClass[timeClass] : undefined;
  const rating = classRating ?? ratings?.latest ?? null;
  if (rating) return { ...levelFor(rating), basis: "rating", kind: mistakeKind, rating, ratingClass: classRating !== undefined ? timeClass : null };
  return { elo: DEFAULT_PLAY_IT_OUT_ELO, basis: "default", kind: mistakeKind };
}

/** Selector choices: "auto" (about your rating) or a preset bot id. */
export type PlayItOutChoice = "auto" | string;
export const PLAY_IT_OUT_PRESETS: BotProfile[] = BOT_PROFILES.filter((b) => b.id !== "sf-skill-0");

function movetimeFor(elo: number): number {
  return Math.round(Math.min(800, Math.max(400, 400 + (elo - 1400) * 0.4)));
}

/** The bot to play: a preset when the level matches one, else a custom UCI_Elo profile (the engine takes any value). */
export function botForLevel(level: { elo?: number; skill?: number }): BotProfile {
  if (level.elo === undefined) {
    return BOT_PROFILES.find((b) => b.engine.skill === (level.skill ?? 0)) ?? BOT_PROFILES[0];
  }
  const preset = BOT_PROFILES.find((b) => b.engine.elo === level.elo);
  if (preset) return preset;
  return {
    id: "sf-elo-custom",
    name: `Stockfish — about ${level.elo}`,
    level: "Custom",
    strengthLabel: `Engine Elo ${level.elo}`,
    description: `Stockfish limited with UCI_Elo ${level.elo} (engine scale).`,
    engine: { elo: level.elo, movetime: movetimeFor(level.elo) },
  };
}

/** "Skill Level 4" or "about 1450 Elo": the resolved level, in words. */
export function resolvedLevelText(level: { elo?: number; skill?: number }): string {
  return level.elo !== undefined ? `about ${level.elo} Elo` : `Skill Level ${level.skill ?? 0}`;
}

/** Where the automatic level came from: "your bullet rating 1187", "your latest rating 1187", ... */
export function levelBasisText(level: PlayItOutLevel): string {
  if (level.basis === "manual") return "your saved bot level";
  if (level.basis === "calibration") return "from your results against the bots";
  if (level.basis === "default") return "no rating found, using the default";
  return `your ${level.ratingClass ?? "latest"} rating ${level.rating}`;
}

/** Dropdown label for the auto option: "About your rating: Skill Level 4 (your bullet rating 1187)". */
export function autoOptionLabel(level: PlayItOutLevel): string {
  if (level.basis === "calibration") return `About your level: Engine Elo ${level.elo} (${levelBasisText(level)})`;
  return `${level.basis === "manual" ? "Your saved level" : "About your rating"}: ${resolvedLevelText(level)} (${levelBasisText(level)})`;
}

/** Bot name for an automatically chosen level, so the game header says what was picked rather than a preset name. */
export function autoBotName(level: { elo?: number; skill?: number }): string {
  return `Stockfish, about your level (${resolvedLevelText(level)})`;
}

/** The card's second line for an automatic bot: where the level came from, not a preset ladder number ("Level 2"). */
export function autoBotSubtitle(level: PlayItOutLevel): string {
  if (level.basis === "manual") return "Your saved level";
  if (level.basis === "default") return "Default level";
  return `From your ${level.ratingClass ?? "latest"} rating ${level.rating}`;
}

export function resolvePlayItOutBot(choice: PlayItOutChoice, auto: PlayItOutLevel): BotProfile {
  if (choice !== "auto") {
    const preset = BOT_PROFILES.find((b) => b.id === choice);
    if (preset) return preset;
  }
  // The id (and engine settings) stay those of the matching preset; only the shown name changes.
  return { ...botForLevel(auto), name: autoBotName(auto), level: autoBotSubtitle(auto) };
}

/** "about 1450" / "Skill Level 4" for the line under the button. */
export function levelText(bot: BotProfile): string {
  if (bot.engine.elo) return `about ${bot.engine.elo}`;
  if (bot.engine.skill !== undefined) return `${bot.strengthLabel.toLowerCase()}`;
  return "full strength";
}

// ---- Eligibility ----

export interface PlayItOutPosition {
  fen: string;
  /** The side that made the mistake (the user's side). */
  color: "w" | "b";
}

/** A position can be played on when the FEN is valid, not already over, and the mover is the user's side. */
export function canPlayItOut(p: PlayItOutPosition, opts: { locked?: boolean } = {}): boolean {
  if (opts.locked) return false;
  const g = buildPositionGame(p.fen, p.color);
  return g !== null;
}

/** Review: offered on the user's own mistakes (same rule as Retry), never while a live game hides engine help. */
export function canPlayItOutFromReview(
  move: { color: "w" | "b"; fenBefore: string; grade: string },
  retrySide: "w" | "b" | null,
  locked: boolean,
): boolean {
  if (locked) return false;
  if (retrySide !== null && move.color !== retrySide) return false;
  if (!["blunder", "mistake", "missed_win"].includes(move.grade)) return false;
  return canPlayItOut({ fen: move.fenBefore, color: move.color });
}

export function playItOutLabel(wasAhead: boolean): string {
  return wasAhead ? "Practise converting this" : "Play it out vs Stockfish";
}

// ---- Game builder ----

export interface PositionGame {
  game: Chess;
  playerColor: "w" | "b";
  isFlipped: boolean;
  /** Side to move is the engine's: it plays its move as soon as the game starts. */
  engineMovesFirst: boolean;
}

/** The initial board for a position game; null for an invalid or finished position. */
export function buildPositionGame(fen: string, userColor: "w" | "b"): PositionGame | null {
  let game: Chess;
  try {
    game = new Chess(fen);
  } catch {
    return null;
  }
  if (game.isGameOver()) return null;
  return { game, playerColor: userColor, isFlipped: userColor === "b", engineMovesFirst: game.turn() !== userColor };
}

// ---- Return record ----

/** Where "Back to drill" goes. Read once by the screen it names, then cleared. */
export type ReturnTo =
  | { kind: "improve"; tab?: "plan" | "drills" | "insights" | "games"; drillId?: string; /** Back to endgames: the card to scroll to. */ endgameId?: string }
  | { kind: "review"; gameId: string; ply?: number };

export const RETURN_TO_KEY = "omnichess_play_it_out_return_v1";
/** A record older than this is ignored (it was never picked up). */
export const RETURN_TO_TTL_MS = 60_000;

const IMPROVE_TABS = ["plan", "drills", "insights", "games"] as const;

export function parseReturnTo(raw: unknown): ReturnTo | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o.kind === "improve") {
    const tab = IMPROVE_TABS.find((t) => t === o.tab);
    const drillId = typeof o.drillId === "string" && o.drillId ? o.drillId.slice(0, 200) : undefined;
    const endgameId = typeof o.endgameId === "string" && o.endgameId ? o.endgameId.slice(0, 200) : undefined;
    return { kind: "improve", ...(tab ? { tab } : {}), ...(drillId ? { drillId } : {}), ...(endgameId ? { endgameId } : {}) };
  }
  if (o.kind === "review" && typeof o.gameId === "string" && o.gameId) {
    const ply = typeof o.ply === "number" && Number.isInteger(o.ply) && o.ply >= 0 ? o.ply : undefined;
    return { kind: "review", gameId: o.gameId.slice(0, 200), ...(ply !== undefined ? { ply } : {}) };
  }
  return null;
}

export function serializeReturnTo(r: ReturnTo, at: number): string {
  return JSON.stringify({ ...r, at });
}

/** Parse a stored record; null when malformed or older than the TTL. */
export function parseStoredReturnTo(raw: string | null | undefined, now: number): ReturnTo | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { at?: unknown } | null;
    if (typeof o?.at !== "number" || now - o.at > RETURN_TO_TTL_MS || now < o.at - 1000) return null;
    return parseReturnTo(o);
  } catch {
    return null;
  }
}

export function saveReturnTo(r: ReturnTo, now: number = Date.now()): void {
  try {
    sessionStorage.setItem(RETURN_TO_KEY, serializeReturnTo(r, now));
  } catch {
    /* storage unavailable: Back still opens the tab */
  }
}

export function peekReturnTo(now: number = Date.now()): ReturnTo | null {
  try {
    return parseStoredReturnTo(sessionStorage.getItem(RETURN_TO_KEY), now);
  } catch {
    return null;
  }
}

export function clearReturnTo(): void {
  try {
    sessionStorage.removeItem(RETURN_TO_KEY);
  } catch {
    /* storage unavailable */
  }
}

// ---- Practice log ----

export type PlayItOutSource = "drill" | "review" | "endgame_set";

export interface PositionGameInfo {
  fen: string;
  source: PlayItOutSource;
  drillId?: string;
  /** Set when the game was started from the must-know endgames card; the result is recorded against it. */
  endgameId?: string;
  label: string;
  returnTo: ReturnTo | null;
}

/** Label of the bar's Back button: where the position game came from. */
export function backToSourceLabel(info: Pick<PositionGameInfo, "source"> & { returnTo: ReturnTo | null }): string {
  if (info.returnTo?.kind === "review") return "Back to review";
  return info.source === "endgame_set" ? "Back to endgames" : "Back to drill";
}

/** Small stable hash (FNV-1a, hex) so the log names the start position without storing a FEN. */
export function hashFen(fen: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < fen.length; i++) {
    h ^= fen.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** The `bot_game` payload for a finished position game: the normal fields plus where it came from. */
export function positionGamePayload(
  base: BotGamePayload,
  info: PositionGameInfo | null,
): BotGamePayload {
  if (!info) return base;
  return {
    ...base,
    source: "play_it_out",
    startFen: hashFen(info.fen),
    ...(info.drillId ? { drillId: info.drillId } : {}),
  };
}

// ---- Request registry (App registers; buttons call) ----

export interface PlayItOutRequest {
  fen: string;
  userColor: "w" | "b";
  bot: BotProfile;
  label: string;
  source: PlayItOutSource;
  drillId?: string;
  endgameId?: string;
  /** Undefined = let the App decide (Review: reopen the stored game on screen). */
  returnTo?: ReturnTo | null;
}

let handler: ((r: PlayItOutRequest) => void) | null = null;

export function setPlayItOutHandler(fn: ((r: PlayItOutRequest) => void) | null): void {
  handler = fn;
}

export function requestPlayItOut(r: PlayItOutRequest): boolean {
  if (!handler) return false;
  handler(r);
  return true;
}
