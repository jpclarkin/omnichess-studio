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

/** What "Show me" displays: key moves of the variant being played (empty for a random placement, which has none). */
export function shownKeyMoves(e: Endgame, variant: EndgameVariant | null): { moves: string[]; note: string } {
  if (!variant || variant.kind === "original") return { moves: e.keyMoves, note: "" };
  if (variant.kind === "random") return { moves: [], note: "Fresh random placement: no fixed key moves, use the idea above." };
  return { moves: variant.keyMoves, note: "" };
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

