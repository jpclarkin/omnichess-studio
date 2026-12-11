import type { AnalyzedMove, GameAnalysisReport, MoveGrade } from "../types/chess";

type Side = "w" | "b";

export interface GameSummaryInput {
  report: GameAnalysisReport;
  /** The side the student played; omit when the game has no known user side. */
  studentColor?: Side;
  /** Opponent's display name and rating when known. */
  opponent?: { name: string; rating?: number | null } | null;
  /** Result and how it ended, e.g. "You lost on time". */
  resultText?: string | null;
  openingName?: string | null;
}

const ERROR_GRADES: ReadonlySet<MoveGrade> = new Set(["mistake", "blunder", "missed_win"]);
const GRADE_ORDER: MoveGrade[] = ["brilliant", "great", "best", "good", "inaccuracy", "mistake", "blunder", "missed_win"];
const GRADE_LABEL: Record<MoveGrade, string> = {
  brilliant: "brilliant",
  great: "great",
  best: "best",
  good: "good",
  inaccuracy: "inaccuracies",
  mistake: "mistakes",
  blunder: "blunders",
  missed_win: "missed wins",
};

export const MAX_KEY_MOMENTS = 8;
export const MAX_OPPONENT_ERRORS = 3;

/** "12." for White, "12..." for Black, then the SAN. */
export function moveLabel(m: Pick<AnalyzedMove, "moveNumber" | "color" | "san">): string {
  return `${m.moveNumber}${m.color === "b" ? "..." : "."} ${m.san}`;
}

/** How much the move cost its mover: win-chance drop when known, else the eval swing from the mover's view (pawns). */
export function moveCost(m: AnalyzedMove): number {
  if (typeof m.winDrop === "number") return m.winDrop;
  const swing = m.color === "w" ? m.evalBefore - m.evalAfter : m.evalAfter - m.evalBefore;
  return Math.max(0, swing) / 1000; // rough scale so it sorts like a 0..1 drop
}

function costText(m: AnalyzedMove): string {
  if (typeof m.winDrop === "number") return `-${Math.round(m.winDrop * 100)}% win chance`;
  const swing = m.color === "w" ? m.evalBefore - m.evalAfter : m.evalAfter - m.evalBefore;
  return `eval swing ${(Math.max(0, swing) / 100).toFixed(1)} pawns`;
}

function gradeText(g: MoveGrade): string {
  return g === "missed_win" ? "missed win" : g;
}

function countsText(counts: Record<MoveGrade, number> | undefined): string {
  if (!counts) return "none";
  const bits = GRADE_ORDER.filter((g) => (counts[g] ?? 0) > 0).map((g) => `${counts[g]} ${GRADE_LABEL[g]}`);
  return bits.length ? bits.join(", ") : "none";
}

function topErrors(moves: AnalyzedMove[], color: Side, cap: number): AnalyzedMove[] {
  return moves
    .filter((m) => m.color === color && ERROR_GRADES.has(m.grade))
    .sort((a, b) => moveCost(b) - moveCost(a))
    .slice(0, cap)
    .sort((a, b) => a.ply - b.ply);
}

function momentLine(m: AnalyzedMove, who: string): string {
  const best = m.bestMoveSan && m.bestMoveSan !== m.san ? `; engine preferred ${m.bestMoveSan}` : "";
  return `- ${who}${moveLabel(m)} (${gradeText(m.grade)}, ${costText(m)}${best})`;
}

/**
 * Compact plain-text summary of a reviewed game for the AI coach: who the student was, result,
 * opening, accuracy, grade counts and the key mistakes. Pure; never includes anything the caller
 * has not passed in. Callers must not use it while engine help is locked.
 */
export function summarizeGameForCoach(input: GameSummaryInput): string {
  const { report, studentColor, opponent, resultText, openingName } = input;
  const moves = report.moves ?? [];
  const lines: string[] = [];
  const colorName = (c: Side) => (c === "w" ? "White" : "Black");

  if (studentColor) {
    const opp = opponent?.name ? ` against ${opponent.name}${opponent.rating ? ` (${opponent.rating})` : ""}` : "";
    lines.push(`Student: played ${colorName(studentColor)}${opp}.`);
  } else {
    lines.push("Student: this game has no known user side (do not assume which colour the student played; ask if it matters).");
  }
  if (resultText) lines.push(`Result: ${resultText}.`);
  if (openingName) lines.push(`Opening: ${openingName}.`);
  lines.push(`Length: ${report.totalMoves} plies.`);

  const accOf = (c: Side) => Math.round(c === "w" ? report.whiteAccuracy : report.blackAccuracy);
  if (studentColor) {
    const opp: Side = studentColor === "w" ? "b" : "w";
    lines.push(`Accuracy: student ${accOf(studentColor)}%, opponent ${accOf(opp)}%.`);
    lines.push(`Student moves: ${countsText(report.gradeCounts?.[studentColor])}.`);
    lines.push(`Opponent moves: ${countsText(report.gradeCounts?.[opp])}.`);
  } else {
    lines.push(`Accuracy: White ${accOf("w")}%, Black ${accOf("b")}%.`);
    lines.push(`White moves: ${countsText(report.gradeCounts?.w)}.`);
    lines.push(`Black moves: ${countsText(report.gradeCounts?.b)}.`);
  }

  if (studentColor) {
    const mine = topErrors(moves, studentColor, MAX_KEY_MOMENTS);
    if (mine.length) {
      lines.push("Key moments (student's own mistakes, in game order):", ...mine.map((m) => momentLine(m, "")));
    } else {
      lines.push("Key moments: the student made no mistakes, blunders or missed wins.");
    }
    const theirs = topErrors(moves, studentColor === "w" ? "b" : "w", MAX_OPPONENT_ERRORS);
    if (theirs.length) {
      lines.push("Opponent's biggest errors:", ...theirs.map((m) => momentLine(m, "opponent ")));
    }
  } else {
    for (const c of ["w", "b"] as Side[]) {
      const errs = topErrors(moves, c, MAX_KEY_MOMENTS / 2);
      if (errs.length) lines.push(`${colorName(c)}'s key errors:`, ...errs.map((m) => momentLine(m, "")));
    }
  }
  return lines.join("\n");
}

/** True when the message asks for a review of the whole game rather than one move. */
export function isGameReviewRequest(message: string): boolean {
  const t = message.toLowerCase();
  return /\b(review|go over|go through|walk (me )?through|analy[sz]e|summar[iy][sz]e)\b[^.?!]*\b(this|the|my|our|whole|entire|full)\b[^.?!]*\bgame\b/.test(t) || /\bgame review\b/.test(t);
}
