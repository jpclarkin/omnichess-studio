/**
 * Presentation-only label for a graded move in Game Review.
 *
 * The STORED grade (`AnalyzedMove.grade`, from `gradeMove` in grading.ts) is
 * never changed here: it feeds the performance model, Improve insights and
 * drills. grading.ts treats "engine's top move OR within 0.02 win-chance of it"
 * as `best` (grading.ts `nearBest`), so a move the engine ranks second can be
 * stored as `best`. Showing "Best" for it contradicts the engine line shown
 * beside it, so for display only:
 *   - stored `best` and the played move IS the engine's top move -> "best"
 *   - stored `best` but the engine preferred another move        -> "excellent"
 *     (still within 0.02 win-chance of the top move, i.e. a tiny eval loss)
 *   - stored inaccuracy/mistake/blunder/missed_win but the played move IS the engine's top move
 *     (deeper "after" search came out lower)                       -> "best" (see isEngineTopFlagged)
 *   - every other stored grade is shown as stored.
 * If we cannot tell what the engine's top move was, the stored grade is kept.
 */
import type { AnalyzedMove, MoveGrade } from "../types/chess";

export type DisplayGrade = MoveGrade | "excellent";

const stripSan = (s: string) => s.replace(/[+#!?]+$/g, "");

/** True/false when we can tell whether the played move was the engine's top move; null when unknown. */
type TopInfo = Pick<AnalyzedMove, "san"> & Partial<Pick<AnalyzedMove, "uci" | "bestMoveUci" | "bestMoveSan" | "topLines">>;

export function playedEngineTop(m: TopInfo): boolean | null {
  const topUci = m.bestMoveUci || m.topLines?.[0]?.uci;
  if (m.uci && topUci) return m.uci === topUci;
  const topSan = m.bestMoveSan || m.topLines?.[0]?.san;
  if (topSan) return stripSan(topSan) === stripSan(m.san);
  return null;
}

const TOP_MOVE_FLAGGED_GRADES: ReadonlySet<MoveGrade> = new Set(["inaccuracy", "mistake", "blunder", "missed_win"]);

/** Note shown in place of a "better move" claim when the played move is the engine's own top move. */
export const ENGINE_TOP_MOVE_NOTE = "Engine's top move; its evaluation dropped on a deeper search.";

/**
 * True when the stored grade is an error (inaccuracy/mistake/blunder/missed win) although the played
 * move IS the engine's top move. gameAnalysis grades a move by comparing two independent searches, so
 * the deeper "after" search can come out lower even for the engine's own choice. Display-only: the
 * stored grade, accuracy and performance numbers are untouched.
 */
export function isEngineTopFlagged(m: TopInfo & Pick<AnalyzedMove, "grade">): boolean {
  return TOP_MOVE_FLAGGED_GRADES.has(m.grade) && playedEngineTop(m) === true;
}

export function displayGrade(m: TopInfo & Pick<AnalyzedMove, "grade">): DisplayGrade {
  if (isEngineTopFlagged(m)) return "best";
  if (m.grade !== "best") return m.grade;
  return playedEngineTop(m) === false ? "excellent" : "best";
}
