/** Small formatting helpers for the Engine match view (pure, tested). */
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

export function progressText(streak: number, goal: number): string {
  return `${Math.min(streak, goal)} / ${goal} in a row`;
}

/** Flame intensity 0-3 for the streak indicator. */
export function flameLevel(streak: number): 0 | 1 | 2 | 3 {
  return streak <= 0 ? 0 : streak < 3 ? 1 : streak < 6 ? 2 : 3;
}

export function resultHeadline(matched: boolean, isTop: boolean): string {
  if (!matched) return "Not quite";
  return isTop ? "Match! Engine's top move" : "Match! Within 0.15 of the best";
}

export function matchPercent(matches: number, guesses: number): string {
  return guesses > 0 ? `${Math.round((matches / guesses) * 100)}%` : "-";
}
