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

/** The board's size in Engine match: the board is the whole task, so it may use more of the height than the shared default. */
export const ENGINE_MATCH_BOARD_SIZE = "min(640px, max(280px, calc(100dvh - 190px)))";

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
