import type { AnalyzedMove, GameAnalysisReport, MoveGrade } from "../types/chess";
import { isEngineTopFlagged } from "../engine/gradeDisplay";
import { clockUse, hasClockUse, coachClockSentence } from "./clockUse";
import { classifyMistake, isTimeTrouble, timeTroubleLabel } from "./insights";
import type { ConfirmResult } from "./confirmSearch";
import { motifsForMistake, MOTIF_LABELS, TAGGED_TYPES } from "./tacticMotifs";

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
  /** Initial clock in seconds when known; sets the 10% time-trouble threshold. */
  initialSeconds?: number | null;
  /** Stored game id and deeper-search results (keyed `${gameId}#${ply}`). Softened / reversed mistakes are left out of the key moments. */
  gameId?: string | null;
  confirmed?: ReadonlyMap<string, ConfirmResult>;
}

type ConfirmLookup = (m: AnalyzedMove) => ConfirmResult | undefined;
const noConfirm: ConfirmLookup = () => undefined;
const isCleared = (r: ConfirmResult | undefined) => r?.status === "softened" || r?.status === "reversed";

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
/** Up to this many plies are listed in full; longer games are trimmed to head + non-good moves + tail. */
export const MAX_TABLE_PLIES = 150;
export const TABLE_HEAD_PLIES = 40;
export const TABLE_TAIL_PLIES = 20;

const PERFECT_GRADES: ReadonlySet<MoveGrade> = new Set(["brilliant", "great", "best"]);
const PHASES = ["opening", "middlegame", "endgame"] as const;

/** Eval after the move in pawns from White's view with explicit sign; mates as M3 / -M3. Null when unknown. */
export function formatEval(m: AnalyzedMove): string | null {
  const s = m.scoreAfter;
  if (s) {
    if (s.mate != null) return s.mate < 0 ? `-M${Math.abs(s.mate)}` : `M${s.mate}`;
    if (Number.isFinite(s.cp)) return signedPawns(s.cp);
  }
  return Number.isFinite(m.evalAfter) ? signedPawns(m.evalAfter) : null;
}

function signedPawns(cp: number): string {
  const p = Math.round(cp) / 100;
  return `${p >= 0 ? "+" : "-"}${Math.abs(p).toFixed(1)}`;
}

/** The engine's top-line eval in the position BEFORE the move (what the best move would have kept), White's view. Null when unknown. */
export function formatBestLineEval(m: AnalyzedMove): string | null {
  const s = m.scoreBefore;
  if (s) {
    if (s.mate != null) return s.mate < 0 ? `-M${Math.abs(s.mate)}` : `M${s.mate}`;
    if (Number.isFinite(s.cp)) return signedPawns(s.cp);
  }
  return Number.isFinite(m.evalBefore) ? signedPawns(m.evalBefore) : null;
}

/** The engine's preferred move with its move number in the same notation as the played move, e.g. "6... h6". */
export function preferredLabel(m: AnalyzedMove): string {
  return moveLabel({ moveNumber: m.moveNumber, color: m.color, san: m.bestMoveSan });
}

function tableLine(m: AnalyzedMove, studentColor: Side | undefined): string {
  const ev = formatEval(m);
  const g = effGrade(m);
  const differs = !PERFECT_GRADES.has(g) && m.bestMoveSan && m.bestMoveSan !== m.san;
  const kept = differs ? formatBestLineEval(m) : null;
  const pref = differs ? `; engine's ${preferredLabel(m)} would have kept${kept ? ` ${kept}` : " a better eval"}` : "";
  const mark = studentColor && m.color === studentColor ? " *" : "";
  return `${moveLabel(m)}${mark} (${gradeText(g)}${ev ? `, eval after ${ev}` : ""}${pref})`;
}

/** Grade shown to the coach: an error-graded move that is the engine's own top move counts as best (stored data unchanged). */
function effGrade(m: AnalyzedMove): MoveGrade {
  return isEngineTopFlagged(m) ? "best" : m.grade;
}

/** Stored per-side counts with engine-top "errors" moved from their error grade to best, so counts agree with the listed moves. */
function adjustedCounts(moves: AnalyzedMove[], color: Side, counts: Record<MoveGrade, number> | undefined): Record<MoveGrade, number> | undefined {
  if (!counts) return counts;
  const out = { ...counts };
  for (const m of moves) {
    if (m.color !== color || !isEngineTopFlagged(m) || (out[m.grade] ?? 0) <= 0) continue;
    out[m.grade]--;
    out.best = (out.best ?? 0) + 1;
  }
  return out;
}

/** Per-side average accuracy by phase, e.g. "Accuracy by phase: opening You 94 / Opponent 88, ...". Null without phase+accuracy data. */
export function phaseAccuracyLine(moves: AnalyzedMove[], studentColor?: Side): string | null {
  const sides: Side[] = studentColor ? [studentColor, studentColor === "w" ? "b" : "w"] : ["w", "b"];
  const name = (c: Side) => (studentColor ? (c === studentColor ? "You" : "Opponent") : c === "w" ? "White" : "Black");
  const parts: string[] = [];
  for (const ph of PHASES) {
    const bits: string[] = [];
    for (const c of sides) {
      const accs = moves.filter((m) => m.color === c && m.phase === ph && typeof m.accuracy === "number").map((m) => m.accuracy as number);
      if (accs.length) bits.push(`${name(c)} ${Math.round(accs.reduce((a, b) => a + b, 0) / accs.length)}`);
    }
    if (bits.length) parts.push(`${ph} ${bits.join(" / ")}`);
  }
  return parts.length ? `Accuracy by phase: ${parts.join(", ")}.` : null;
}

function evalTable(moves: AnalyzedMove[], studentColor: Side | undefined): string[] {
  if (!moves.length) return [];
  const ordered = [...moves].sort((a, b) => a.ply - b.ply);
  const evalLegend = "Evals are in pawns from White's point of view (M3 = White mates in 3, -M3 = Black mates in 3).";
  const legend = studentColor
    ? `${evalLegend} Moves marked * are YOURS (the student plays ${studentColor === "w" ? "White" : "Black"}); unmarked moves are the opponent's (${studentColor === "w" ? "Black" : "White"}). Never attribute a * move to the opponent.`
    : `${evalLegend} The student's side is unknown, so no move is marked as theirs; refer to moves by colour (White/Black).`;
  const legendEval =
    ' "eval after" is the evaluation after the played move; "would have kept" is the evaluation the engine\'s preferred move keeps (its top line before the move). They are two alternatives from the same position, NOT a before/after change. Quote the move numbers exactly as listed. If the preferred move uses a different piece than the played move, just say the engine preferred it.';
  const out: string[] = [];
  if (ordered.length <= MAX_TABLE_PLIES) {
    out.push(`Move-by-move evaluations (every ply, engine-graded). ${legend}${legendEval}`);
    out.push(...ordered.map((m) => tableLine(m, studentColor)));
    return out;
  }
  const keep = new Set<number>();
  ordered.forEach((m, i) => {
    if (i < TABLE_HEAD_PLIES || i >= ordered.length - TABLE_TAIL_PLIES || effGrade(m) !== "good" && !PERFECT_GRADES.has(effGrade(m))) keep.add(i);
  });
  out.push(
    `Move-by-move evaluations (trimmed: this game has ${ordered.length} plies, so only the first ${TABLE_HEAD_PLIES}, every inaccuracy/mistake/blunder/missed win, and the last ${TABLE_TAIL_PLIES} are listed; "..." marks omitted good or best moves). ${legend}${legendEval}`
  );
  let prev = -1;
  ordered.forEach((m, i) => {
    if (!keep.has(i)) return;
    if (prev >= 0 && i !== prev + 1) out.push("...");
    out.push(tableLine(m, studentColor));
    prev = i;
  });
  return out;
}

function fmtClock(s: number): string {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** One line saying whether clock times were saved for this game and, if so, the student's low point and time-trouble mistakes. */
export function clockLine(moves: AnalyzedMove[], studentColor: Side | undefined, initialSeconds: number | null): string {
  const timed = moves.filter((m) => typeof m.clock === "number" && Number.isFinite(m.clock));
  if (!timed.length) return "Clock times were not saved for this game (do not guess about time use).";
  if (!studentColor) return `Clock times are available for ${timed.length} of ${moves.length} plies (seconds left after each move), but the student's side is unknown, so say nothing about the student's time use.`;
  const mine = timed.filter((m) => m.color === studentColor);
  if (!mine.length) return "Clock times were saved for the opponent's moves only; your own clock is unknown.";
  const low = mine.reduce((a, b) => ((b.clock as number) < (a.clock as number) ? b : a));
  let s = `Clock times are available for ${mine.length} of your moves: you had ${fmtClock(low.clock as number)} left at your lowest, after ${moveLabel(low)}.`;
  const slips = mine.filter((m) => ERROR_GRADES.has(m.grade) && !isEngineTopFlagged(m) && isTimeTrouble(m.clock, initialSeconds));
  const all = moves.filter((m) => m.color === studentColor && ERROR_GRADES.has(m.grade) && !isEngineTopFlagged(m));
  if (all.length) {
    s += slips.length
      ? ` ${slips.length} of your ${all.length} mistakes/blunders/missed wins came in time trouble (${timeTroubleLabel(initialSeconds)}): ${slips.slice(0, 4).map((m) => `${moveLabel(m)} at ${fmtClock(m.clock as number)}`).join(", ")}.`
      : ` None of your ${all.length} mistakes/blunders/missed wins came in time trouble.`;
  }
  const use = clockUse(moves, studentColor, initialSeconds);
  if (hasClockUse(use)) {
    const t = coachClockSentence(use);
    if (t) s += ` ${t}`;
  }
  return s;
}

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

function topErrors(moves: AnalyzedMove[], color: Side, cap: number, confirmOf: ConfirmLookup = noConfirm): AnalyzedMove[] {
  return moves
    .filter((m) => m.color === color && ERROR_GRADES.has(m.grade) && !isEngineTopFlagged(m) && !isCleared(confirmOf(m)))
    .sort((a, b) => moveCost(b) - moveCost(a))
    .slice(0, cap)
    .sort((a, b) => a.ply - b.ply);
}

/** "; missed fork" when the engine's better move was a recognisable tactic. */
function motifText(m: AnalyzedMove): string {
  if (!m.bestLineSan?.length || !TAGGED_TYPES.has(classifyMistake(m))) return "";
  const r = motifsForMistake(`${m.color}${m.ply}`, m.fenBefore, m.bestLineSan, m.bestMoveSan);
  return r?.primary && r.primary !== "other" ? ` (missed ${MOTIF_LABELS[r.primary].toLowerCase()})` : "";
}

function momentLine(m: AnalyzedMove, who: string, c?: ConfirmResult): string {
  // A finished deeper search supplies the engine's preferred move; the stored move and cost stay as analysed.
  const bestSan = c?.status === "confirmed" && c.bestSan ? c.bestSan : m.bestMoveSan;
  const deeper = c?.status === "confirmed" && c.bestSan ? ` (depth ${c.depth})` : "";
  const best = bestSan && bestSan !== m.san ? `; engine preferred ${preferredLabel({ ...m, bestMoveSan: bestSan })}${deeper}` : "";
  return `- ${who}${moveLabel(m)} (${gradeText(m.grade)}, ${costText(m)}${best})${motifText(m)}`;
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
  const confirmOf: ConfirmLookup = (m) => (input.gameId ? input.confirmed?.get(`${input.gameId}#${m.ply}`) : undefined);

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
    lines.push(`Student moves: ${countsText(adjustedCounts(moves, studentColor, report.gradeCounts?.[studentColor]))}.`);
    lines.push(`Opponent moves: ${countsText(adjustedCounts(moves, opp, report.gradeCounts?.[opp]))}.`);
  } else {
    lines.push(`Accuracy: White ${accOf("w")}%, Black ${accOf("b")}%.`);
    lines.push(`White moves: ${countsText(adjustedCounts(moves, "w", report.gradeCounts?.w))}.`);
    lines.push(`Black moves: ${countsText(adjustedCounts(moves, "b", report.gradeCounts?.b))}.`);
  }

  if (studentColor) {
    const mine = topErrors(moves, studentColor, MAX_KEY_MOMENTS, confirmOf);
    if (mine.length) {
      lines.push(`Key moments (YOUR own mistakes as ${colorName(studentColor)}, in game order):`, ...mine.map((m) => momentLine(m, `You (${colorName(studentColor)}): `, confirmOf(m))));
    } else {
      lines.push("Key moments: the student made no mistakes, blunders or missed wins.");
    }
    const theirs = topErrors(moves, studentColor === "w" ? "b" : "w", MAX_OPPONENT_ERRORS);
    if (theirs.length) {
      lines.push(`Opponent's biggest errors (the opponent plays ${colorName(studentColor === "w" ? "b" : "w")}):`, ...theirs.map((m) => momentLine(m, `Opponent (${colorName(studentColor === "w" ? "b" : "w")}): `)));
    }
  } else {
    for (const c of ["w", "b"] as Side[]) {
      const errs = topErrors(moves, c, MAX_KEY_MOMENTS / 2);
      if (errs.length) lines.push(`${colorName(c)}'s key errors:`, ...errs.map((m) => momentLine(m, "")));
    }
  }
  const phases = phaseAccuracyLine(moves, studentColor);
  if (phases) lines.push(phases);
  lines.push(clockLine(moves, studentColor, input.initialSeconds ?? null));
  lines.push(...evalTable(moves, studentColor));
  return lines.join("\n");
}

/** True when the message asks for a review of the whole game rather than one move. */
export function isGameReviewRequest(message: string): boolean {
  const t = message.toLowerCase();
  return /\b(review|go over|go through|walk (me )?through|analy[sz]e|summar[iy][sz]e)\b[^.?!]*\b(this|the|my|our|whole|entire|full)\b[^.?!]*\bgame\b/.test(t) || /\bgame review\b/.test(t);
}
