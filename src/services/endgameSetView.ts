import { ENDGAMES, ENDGAME_CATEGORIES, type Endgame, type EndgameCategory } from "../data/endgames";
import { goalAchieved, type EndgameProgress, type EndgameRecord } from "./endgameProgress";
import type { EndgamePlayPosition } from "../components/improve/EndgameSet";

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

export function buildPlayPosition(e: Endgame, botElo?: number): EndgamePlayPosition {
  return { fen: e.fen, userColor: e.userColor, label: e.title, source: "endgame_set", returnTo: "endgames", endgameId: e.id, ...(botElo ? { botElo } : {}) };
}

