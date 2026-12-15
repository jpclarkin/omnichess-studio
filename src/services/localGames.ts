/**
 * Games played against the engine in this app ("local" games) are saved automatically when they end.
 * Pure helpers (record building, guards, idempotent save, stats filter) plus the one stored preference.
 *
 * Cloud compatibility: `games.platform` is a free `text not null` column (no check constraint) and the
 * sync-games Edge Function only reads `platform` to find the newest chess.com/lichess game, so a 'local'
 * record syncs exactly like the ones "Add to training plan" already created. No DB change is needed.
 *
 * Insights policy (see also insights.ts byTimeClass, timeControlFilter, timeControlGoal):
 *  - Mistakes, patterns, drills, openings, phases and accuracy MAY include local games; the preference
 *    `omnichess_include_local_games_v1` (default true) removes them everywhere at ONE place (`statsGames`).
 *  - Rating series, rating offsets, time-class shares/comparisons and weekly time-control goals ALWAYS
 *    exclude them: bot games are unrated and their clocks say nothing about online play.
 */
import type { GameRecord, Outcome, TimeClass } from "./gameTypes";
import type { GameAnalysisReport } from "../types/chess";
import { botKeyFor } from "./botCalibration";

export const INCLUDE_LOCAL_KEY = "omnichess_include_local_games_v1";

/** A game opened for review/drills only counts as a game vs the engine when at least this many plies were played. */
export const MIN_SAVE_PLIES = 4;
/** An explicit resignation is saved only after this many plies (an early resign is a restart, not a game). */
export const MIN_RESIGN_PLIES = 10;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The "Include games vs engine in my stats" preference; default true, any failure reads as true. */
export function loadIncludeLocal(storage: StorageLike | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(INCLUDE_LOCAL_KEY) !== "false";
  } catch {
    return true;
  }
}

export function saveIncludeLocal(value: boolean, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(INCLUDE_LOCAL_KEY, value ? "true" : "false");
  } catch {
    /* private mode / quota: the preference just does not persist */
  }
}

export const isLocalGame = (g: Pick<GameRecord, "platform">): boolean => g.platform === "local";

/** THE place the preference is applied: games that feed mistakes, patterns, drills and the profile. */
export function statsGames(games: GameRecord[], includeLocal: boolean): GameRecord[] {
  return includeLocal ? games : games.filter((g) => !isLocalGame(g));
}

/** Same, reading the stored preference (for code outside React). */
export function statsGamesFromPref(games: GameRecord[]): GameRecord[] {
  return statsGames(games, loadIncludeLocal());
}

/** Games that carry rating / time-control information (everything except games vs the engine). */
export function onlineGames(games: readonly GameRecord[]): GameRecord[] {
  return games.filter((g) => !isLocalGame(g));
}

// ------------------------------------------------------------------ building the record

export interface LocalGameInput {
  /** `Date.now()` when the game started: makes the id stable for the whole game. */
  startedAt: number;
  endedAt: number;
  playerColor: "w" | "b";
  /** The game-over banner text ("Checkmate. White wins.", "Player resigned. Black wins.", ...). */
  resultText: string;
  /** SAN moves of the whole game from the standard start. */
  sans: string[];
  /** Clocks (seconds) right after each ply n (1-based), if known; used for [%clk] comments. */
  clocksAfterPly?: Record<number, { w: number; b: number }>;
  botName: string;
  /** e.g. "Skill Level 4" or "Engine Elo 1400". */
  botStrength: string;
  /** Preset id and engine settings; written to the PGN as [Bot]/[BotElo]/[BotSkill]/[BotLabel] (see botCalibration.botOfGame). */
  botId?: string;
  botElo?: number;
  botSkill?: number;
  timeCategory: "bullet" | "blitz" | "rapid" | "classical" | "unlimited";
  minutes: number;
  increment: number;
  openingName: string | null;
}

export const localGameId = (startedAt: number) => `local:${startedAt}`;

export function timeClassFor(category: LocalGameInput["timeCategory"]): TimeClass {
  return category === "unlimited" ? "unknown" : category;
}

export type EndKind = "checkmated" | "resigned" | "timeout" | "stalemate" | "repetition" | "insufficient" | "agreed" | "unknown";

export function terminationKind(resultText: string): EndKind {
  const t = resultText.toLowerCase();
  if (/resign/.test(t)) return "resigned";
  if (/flagged|on time/.test(t)) return "timeout";
  if (/checkmate/.test(t)) return "checkmated";
  if (/stalemate/.test(t)) return "stalemate";
  if (/repetition/.test(t)) return "repetition";
  if (/insufficient/.test(t)) return "insufficient";
  if (/mutual draw/.test(t)) return "agreed";
  return "unknown";
}

/** Outcome from the player's side: "white wins" / "black wins" in the text, anything else is a draw. */
export function outcomeFromResultText(resultText: string, playerColor: "w" | "b"): Outcome {
  if (/white wins/i.test(resultText)) return playerColor === "w" ? "win" : "loss";
  if (/black wins/i.test(resultText)) return playerColor === "b" ? "win" : "loss";
  return "draw";
}

function pgnResult(outcome: Outcome, playerColor: "w" | "b"): "1-0" | "0-1" | "1/2-1/2" {
  if (outcome === "draw") return "1/2-1/2";
  return (outcome === "win") === (playerColor === "w") ? "1-0" : "0-1";
}

const pad = (n: number) => String(n).padStart(2, "0");

function clkTag(seconds: number): string {
  const s = Math.max(0, seconds);
  const whole = Math.floor(s);
  const tenth = Math.floor((s - whole) * 10);
  return `${Math.floor(whole / 3600)}:${pad(Math.floor((whole % 3600) / 60))}:${pad(whole % 60)}${tenth ? `.${tenth}` : ""}`;
}

/** "[TimeControl]" value: "600", "180+2", or "-" for untimed. */
export function timeControlTag(minutes: number, increment: number, unlimited: boolean): string {
  if (unlimited || !minutes) return "-";
  return increment ? `${minutes * 60}+${increment}` : `${minutes * 60}`;
}

/** PGN with the standard headers and, when the app recorded clocks, a [%clk] comment after each move. */
export function buildLocalPgn(i: LocalGameInput, outcome: Outcome): string {
  const d = new Date(i.startedAt);
  const white = i.playerColor === "w" ? "You" : botDisplayName(i);
  const black = i.playerColor === "b" ? "You" : botDisplayName(i);
  const result = pgnResult(outcome, i.playerColor);
  const headers: [string, string][] = [
    ["Event", "OmniChess vs Stockfish"],
    ["Site", "OmniChess Studio"],
    ["Date", `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`],
    ["White", white],
    ["Black", black],
    ["Result", result],
    ["TimeControl", timeControlTag(i.minutes, i.increment, i.timeCategory === "unlimited")],
  ];
  const key = botKeyFor({ id: i.botId, elo: i.botElo, skill: i.botSkill });
  if (key) {
    headers.push(["Bot", key]);
    if (i.botElo !== undefined) headers.push(["BotElo", String(i.botElo)]);
    else if (i.botSkill !== undefined) headers.push(["BotSkill", String(i.botSkill)]);
    if (i.botStrength) headers.push(["BotLabel", i.botStrength]);
  }
  const parts: string[] = [];
  i.sans.forEach((san, idx) => {
    const ply = idx + 1;
    const isWhite = ply % 2 === 1;
    const clocks = i.clocksAfterPly?.[ply];
    const clk = clocks ? ` {[%clk ${clkTag(isWhite ? clocks.w : clocks.b)}]}` : "";
    const num = isWhite ? `${(ply + 1) / 2}. ` : parts.length && !/\}$/.test(parts[parts.length - 1]) ? "" : `${ply / 2}... `;
    parts.push(`${num}${san}${clk}`);
  });
  return `${headers.map(([k, v]) => `[${k} "${v.replace(/"/g, "'")}"]`).join("\n")}\n\n${parts.join(" ")} ${result}\n`;
}

/** "Stockfish (Skill Level 4)" / "Stockfish (Engine Elo 1400)". */
export function botDisplayName(i: Pick<LocalGameInput, "botName" | "botStrength">): string {
  const base = /stockfish/i.test(i.botName) ? "Stockfish" : i.botName;
  return i.botStrength ? `${base} (${i.botStrength})` : base;
}

export function buildLocalGameRecord(i: LocalGameInput): GameRecord {
  const outcome = outcomeFromResultText(i.resultText, i.playerColor);
  const unlimited = i.timeCategory === "unlimited";
  const bot = { name: botDisplayName(i), rating: null };
  const you = { name: "You", rating: null };
  return {
    id: localGameId(i.startedAt),
    platform: "local",
    url: "",
    endTime: i.endedAt,
    timeClass: timeClassFor(i.timeCategory),
    initialSeconds: unlimited || !i.minutes ? null : i.minutes * 60,
    rated: false,
    white: i.playerColor === "w" ? you : bot,
    black: i.playerColor === "b" ? you : bot,
    playerColor: i.playerColor,
    outcome,
    termination: terminationKind(i.resultText),
    eco: null,
    openingName: i.openingName,
    pgn: buildLocalPgn(i, outcome),
    analysis: null,
  };
}

// ------------------------------------------------------------------ when to save

export interface AutosaveGuard {
  liveMode: string | null;
  mode: string;
  storedGameId: string | null;
  /** A game started from a drill / endgame / Retry position (never a full game). */
  positionGame: boolean;
  resultText: string;
  plies: number;
}

/** True when a just-finished game should be saved: vs-computer, not reopened, standard start, long enough. */
export function shouldAutosaveGame(g: AutosaveGuard): boolean {
  if (g.liveMode !== "vs-computer" || g.mode === "pass-play" || g.storedGameId || g.positionGame) return false;
  if (!g.resultText || g.resultText === "Loaded game" || /^claimed /i.test(g.resultText)) return false;
  const min = terminationKind(g.resultText) === "resigned" ? MIN_RESIGN_PLIES : MIN_SAVE_PLIES;
  return g.plies >= min;
}

export interface GameWriter {
  has(id: string): Promise<boolean>;
  put(game: GameRecord): Promise<void>;
}

/**
 * Save once per id: a repeated call (effect re-run, strict mode, a record already added to the plan) never
 * overwrites what is stored. Returns true when this call wrote the record.
 */
export async function saveLocalGameOnce(store: GameWriter, record: GameRecord): Promise<boolean> {
  if (await store.has(record.id)) return false;
  await store.put(record);
  return true;
}

/** "Add to training plan" on an auto-saved game: same record and id, with the analysis attached. */
export function withAnalysis(existing: GameRecord, analysis: GameAnalysisReport): GameRecord {
  return { ...existing, analysis, analysisError: null };
}

// ------------------------------------------------------------------ display

/** "vs Stockfish (Skill Level 4)" for the Games list; falls back to the opponent name. */
export function localOpponentLabel(g: Pick<GameRecord, "white" | "black" | "playerColor">): string {
  const opp = g.playerColor === "w" ? g.black.name : g.white.name;
  return /^vs /i.test(opp) ? opp : `vs ${opp}`;
}

/** Games that background analysis should pick up (any platform, no analysis, no earlier failure). */
export function pendingGames(games: readonly GameRecord[]): GameRecord[] {
  return games.filter((g) => !g.analysis && !g.analysisError);
}
