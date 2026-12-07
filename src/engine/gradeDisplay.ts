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

export function displayGrade(m: TopInfo & Pick<AnalyzedMove, "grade">): DisplayGrade {
  if (m.grade !== "best") return m.grade;
  return playedEngineTop(m) === false ? "excellent" : "best";
}
