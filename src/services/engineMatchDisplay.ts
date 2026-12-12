/** Small formatting helpers for the Engine match view (pure, tested). */
import { Chess } from "chess.js";
import { moverCp, type MatchLine } from "./engineMatch";

/** Eval from the mover's point of view: "+0.35", "-1.20", "#3" (mate for the mover) or "#-2". */
export function formatMoverEval(line: Pick<MatchLine, "cp" | "mate">, color: "w" | "b"): string {
  if (line.mate !== null && line.mate !== 0) {
    const n = color === "w" ? line.mate : -line.mate;
    return n > 0 ? `#${n}` : `#-${Math.abs(n)}`;
  }
  const v = moverCp(line, color) / 100;
  return `${v > 0 ? "+" : ""}${v.toFixed(2)}`;
}

/** Progress of the run in the current line, in plies. */
export function progressText(run: number, goal: number): string {
  return `In this line: ${Math.min(run, goal)} / ${goal} ${goal === 1 ? "ply" : "plies"}`;
}

/** Guess the evaluation: goal progress is exact answers in a row (not plies of a line). */
export const guessGoalText = (streak: number, goal: number) => `${Math.min(streak, goal)} / ${goal} in a row`;

export const plyText = (n: number) => `${n} ${n === 1 ? "ply" : "plies"}`;

/** "Your moves 78% \u00b7 opponent's replies 54%" once there are enough of each; otherwise null. */
export function sideRatesText(s: { ownMatched: number; ownTotal: number; oppMatched: number; oppTotal: number }, min = 10): string | null {
  if (s.ownTotal < min || s.oppTotal < min) return null;
  return `Your moves ${matchPercent(s.ownMatched, s.ownTotal)} \u00b7 opponent's replies ${matchPercent(s.oppMatched, s.oppTotal)}`;
}

/** Flame intensity 0-3 for the streak indicator. */
export function flameLevel(streak: number): 0 | 1 | 2 | 3 {
  return streak <= 0 ? 0 : streak < 3 ? 1 : streak < 6 ? 2 : 3;
}

export function resultHeadline(matched: boolean, isTop: boolean): string {
  if (!matched) return "Not quite";
  return isTop ? "Match! Engine's top move" : "Match! Within 0.15 of the best";
}

/** One-line confirmation after a match; says nothing about the engine's other moves. */
export function matchConfirmation(san: string, isTop: boolean, bestSan: string): string {
  return isTop ? `Match: ${san} was the engine's choice` : `Match: ${san} (within 0.15 of the engine's best ${bestSan})`;
}

export function matchPercent(matches: number, guesses: number): string {
  return guesses > 0 ? `${Math.round((matches / guesses) * 100)}%` : "-";
}

/** The board's size in Engine match: the board is the whole task, so it may use more of the height than the shared default. */
export const ENGINE_BOARD_MAX = 640;
export const ENGINE_BOARD_MIN = 300;
/**
 * Height budget (px) outside the board per view, MEASURED at 1084 x 703 (R15): Calculate the line had 253 above the board and 93 from the board's bottom
 * to Submit's bottom (+16 bottom padding), so 362 at the old layout. The exercise switch and the Mode/Source selectors now share one wrapping row
 * (-48 above, no separate hint line), so calc is ~314; 315 leaves the Submit row's bottom about 12px inside the fold. match/eval are unchanged.
 */
export const ENGINE_BOARD_RESERVE = { calc: 315, match: 250, eval: 220 } as const;
/** Measured chrome for the Calculate the line view (px): above the board (after the merged selector row) and from the board's bottom to Submit's bottom. */
export const CALC_CHROME = { above: 205, belowToSubmit: 93, aboveBefore: 253 } as const;
export type EngineBoardKind = keyof typeof ENGINE_BOARD_RESERVE;
export const engineBoardSize = (k: EngineBoardKind) => `min(${ENGINE_BOARD_MAX}px, max(${ENGINE_BOARD_MIN}px, calc(100dvh - ${ENGINE_BOARD_RESERVE[k]}px)))`;
/** The same rule in pixels, for tests. */
export const engineBoardPx = (viewportH: number, k: EngineBoardKind) => Math.min(ENGINE_BOARD_MAX, Math.max(ENGINE_BOARD_MIN, viewportH - ENGINE_BOARD_RESERVE[k]));
export const ENGINE_MATCH_BOARD_SIZE = engineBoardSize("match");

/** "White to move" / "Black to move" for the position on the board now (the new side after the user's move). */
export function sideToMoveLabel(fen: string | null | undefined): string {
  if (!fen) return "Loading…";
  return `${fen.split(" ")[1] === "b" ? "Black" : "White"} to move`;
}

/** A PV as numbered SAN from `fen`: "1... Rxe3 2. Ka2 Rb8", first `maxPlies` plies. Empty when it does not replay. */
export function formatPv(fen: string, pvSan: string[], maxPlies = 6): string {
  try {
    const g = new Chess(fen);
    const out: string[] = [];
    for (const san of pvSan.slice(0, maxPlies)) {
      const num = Number.parseInt(g.fen().split(" ")[5] ?? "1", 10) || 1;
      const white = g.turn() === "w";
      const m = g.move(san);
      out.push(white ? `${num}. ${m.san}` : out.length === 0 ? `${num}... ${m.san}` : m.san);
    }
    return out.join(" ");
  } catch {
    return "";
  }
}
