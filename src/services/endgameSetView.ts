import { ENDGAMES, ENDGAME_CATEGORIES, type Endgame, type EndgameCategory } from "../data/endgames";
import { goalAchieved, type EndgameProgress, type EndgameRecord } from "./endgameProgress";
import type { EndgamePlayPosition } from "../components/improve/EndgameSet";
import { makeVariant, type EndgameVariant } from "./endgameVariants";

/** Pure helpers for the must-know endgames card (kept out of the component file). */

export function endgameDoneCount(progress: EndgameProgress, set: readonly Endgame[] = ENDGAMES): number {
  return set.filter((e) => goalAchieved(e.goal, progress[e.id]?.best)).length;
}

export function endgameSummaryTitle(progress: EndgameProgress, set: readonly Endgame[] = ENDGAMES): string {
  return `Must-know endgames (${endgameDoneCount(progress, set)}/${set.length} done)`;
}

export function groupByCategory(set: readonly Endgame[] = ENDGAMES): { category: EndgameCategory; items: Endgame[] }[] {
  return ENDGAME_CATEGORIES.map((category) => ({ category, items: set.filter((e) => e.category === category) })).filter((g) => g.items.length > 0);
}

/** Short status line under a position; empty when never tried. */
export function endgameStatus(goal: Endgame["goal"], rec: EndgameRecord | undefined): string {
  if (!rec) return "";
  if (goalAchieved(goal, rec.best)) return rec.attempts === 1 ? "Goal achieved" : `Goal achieved (${rec.attempts} tries)`;
  return `Practise again: best so far is ${rec.best === "lost" ? "a loss" : "a draw"} (${rec.attempts} ${rec.attempts === 1 ? "try" : "tries"})`;
}

/**
 * The game to start for an endgame: a variant of it chosen by `seed` (see endgameVariants.ts). The endgameId
 * stays the parent's, so progress counts any variant.
 */
export function buildPlayPosition(e: Endgame, botElo?: number, seed: number = Date.now()): EndgamePlayPosition {
  const v = makeVariant(e, seed);
  return {
    fen: v.fen,
    userColor: v.userColor,
    label: v.kind === "original" ? e.title : `${e.title} (${v.label})`,
    source: "endgame_set",
    returnTo: "endgames",
    endgameId: e.id,
    ...(botElo ? { botElo } : {}),
  };
}

/** What "Show me" displays: the idea, the user's key moves and the whole line of the variant being played (no moves for a random placement). */
export function shownKeyMoves(e: Endgame, variant: EndgameVariant | null): { idea: string; moves: string[]; line: LineSegment[]; userColor: "white" | "black"; note: string } {
  if (!variant || variant.kind === "original") {
    return { idea: e.idea, moves: e.keyMoves, line: lineSegments(e.fen, e.line, e.userColor), userColor: e.userColor, note: "" };
  }
  if (variant.kind === "random") {
    return { idea: variant.idea, moves: [], line: [], userColor: variant.userColor, note: "Fresh random placement: no fixed key moves, use the idea above." };
  }
  return { idea: variant.idea, moves: variant.keyMoves, line: lineSegments(variant.fen, variant.line, variant.userColor), userColor: variant.userColor, note: "" };
}

/** One move of the stored line for the "Show me" panel; `mine` marks the user's own moves (the others are the engine's replies). */
export interface LineSegment {
  /** "1." before a White move, "1..." before the first move when Black starts; null otherwise. */
  number: string | null;
  san: string;
  mine: boolean;
}

/** The stored line with move numbers, from the FEN the line starts at. */
export function lineSegments(fen: string, line: readonly string[], userColor: "white" | "black"): LineSegment[] {
  const parts = fen.split(" ");
  let white = parts[1] !== "b";
  let moveNo = Number(parts[5]) || 1;
  const out: LineSegment[] = [];
  line.forEach((san, i) => {
    out.push({ number: white ? `${moveNo}.` : i === 0 ? `${moveNo}...` : null, san, mine: white === (userColor === "white") });
    if (!white) moveNo++;
    white = !white;
  });
  return out;
}

// ---- Card state kept for the session (open/closed, and which variant was last started) ----

export const ENDGAMES_OPEN_KEY = "omnichess_endgames_open_v1";
export const ENDGAME_VARIANTS_KEY = "omnichess_endgame_variants_v1";

export function parseOpenFlag(raw: string | null | undefined): boolean | null {
  return raw === "1" ? true : raw === "0" ? false : null;
}

export function readEndgamesOpen(): boolean | null {
  try {
    return parseOpenFlag(sessionStorage.getItem(ENDGAMES_OPEN_KEY));
  } catch {
    return null;
  }
}

export function writeEndgamesOpen(open: boolean): void {
  try {
    sessionStorage.setItem(ENDGAMES_OPEN_KEY, open ? "1" : "0");
  } catch {
    /* storage unavailable: the card just starts collapsed next time */
  }
}

/** { endgameId: seed } of the variants started this session. */
export function parseVariantSeeds(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, number> = {};
    for (const [id, seed] of Object.entries(v)) if (typeof seed === "number" && Number.isFinite(seed)) out[id] = seed;
    return out;
  } catch {
    return {};
  }
}

export function readVariantSeeds(): Record<string, number> {
  try {
    return parseVariantSeeds(sessionStorage.getItem(ENDGAME_VARIANTS_KEY));
  } catch {
    return {};
  }
}

export function writeVariantSeeds(seeds: Record<string, number>): void {
  try {
    sessionStorage.setItem(ENDGAME_VARIANTS_KEY, JSON.stringify(seeds));
  } catch {
    /* storage unavailable */
  }
}

