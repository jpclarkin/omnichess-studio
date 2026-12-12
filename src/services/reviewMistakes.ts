/**
 * "Review my mistakes": the user's own mistakes in ONE game, as a guided pass inside Game Review.
 *
 * Inclusion and ids are shared with My mistakes (drills): a move is in when its stored grade is
 * mistake / blunder / missed_win and it is not hidden by `isEngineTopFlagged` (the user played the
 * engine's top move), and each one is built by `mistakeExampleFor` (insights.ts), the same function
 * `computeInsights` uses, so the id is `${gameId}#${ply}` exactly as in the drill list.
 */
import type { GameAnalysisReport } from "../types/chess";
import { isEngineTopFlagged } from "../engine/gradeDisplay";
import { LESSONS } from "../data/lessons";
import { MISTAKE_GRADES, mistakeExampleFor, type MistakeExample, type MistakeGameSource, type MistakeType } from "./insights";

export interface ReviewGame extends MistakeGameSource {
  analysis: GameAnalysisReport | null;
}

export interface ReviewMistake extends MistakeExample {
  /** Eval before / after the played move in centipawns, White POV (stored analysis). */
  evalBefore: number;
  evalAfter: number;
  /** Seconds left on the user's clock after the move, when the PGN had clocks. */
  clockLeft: number | null;
}

/** True when this stored move is a drill-grade mistake of the user that My mistakes would list. */
export function isReviewMistake(m: { grade: string } & Parameters<typeof isEngineTopFlagged>[0]): boolean {
  return MISTAKE_GRADES.has(m.grade) && !isEngineTopFlagged(m);
}

/** The user's mistakes in this game, ordered by ply. Empty when the game is not analyzed. */
export function mistakesInGame(game: ReviewGame): ReviewMistake[] {
  if (!game.analysis) return [];
  const out: ReviewMistake[] = [];
  for (const m of game.analysis.moves) {
    if (m.color !== game.playerColor || !isReviewMistake(m)) continue;
    out.push({ ...mistakeExampleFor(game, m).example, evalBefore: m.evalBefore, evalAfter: m.evalAfter, clockLeft: m.clock ?? null });
  }
  return out.sort((a, b) => a.ply - b.ply);
}

/** Why the Review my mistakes button is off, or null when it can be used. */
export function reviewEntryReason(s: { hasGame: boolean; analyzed: boolean; count: number; locked: boolean }): string | null {
  if (s.locked) return "Available when your game ends";
  if (!s.hasGame) return "Open a game from My games to review its mistakes";
  if (!s.analyzed) return "This game isn't analyzed yet";
  if (s.count === 0) return "No mistakes to review in this game";
  return null;
}

/** "Review my mistakes (N)". */
export const entryLabel = (n: number): string => `Review my mistakes (${n})`;

/** "+0.8" style eval for the reveal line; mates and huge values read as such. */
export function evalText(cp: number): string {
  if (Math.abs(cp) >= 9000) return cp > 0 ? "mate for White" : "mate for Black";
  const v = (cp / 100).toFixed(1);
  return cp > 0 ? `+${v}` : v;
}

/** Win-chance drop as the card shows it: "-24% win chance". */
export function dropText(winDrop: number): string {
  return `-${Math.round(winDrop * 100)}% win chance`;
}

export const GRADE_NAMES: Record<string, string> = { mistake: "Mistake", blunder: "Blunder", missed_win: "Missed win" };

const LESSON_FOR: Record<MistakeType, string> = {
  hung_material: "hung_material",
  missed_tactic: "missed_tactic",
  missed_mate: "mates",
  allowed_mate: "mates",
  opening: "opening",
  endgame: "endgame",
  positional: "positional",
};

/** One line on why this kind of mistake happens, from the existing lesson summary (nothing invented). */
export function whyHint(type: MistakeType): string {
  return LESSONS[LESSON_FOR[type]]?.summary ?? "";
}
