/**
 * What the coach is told about an Engine match round, once the guess is in. Pure builders plus a tiny
 * module-level registry (like `coachBoards`) that the Engine match tab fills only after the answer is
 * revealed; before that nothing is published, so the coach never sees engine data for an open question.
 */
import { Chess } from "chess.js";
import { displayEvals, type GuessResult } from "./engineMatch";
import { formatMoverEval, formatPv } from "./engineMatchDisplay";

export interface EngineMatchRoundMove {
  san: string;
  /** Mover-POV eval text, e.g. "+0.35" or "#3". */
  eval: string;
  /** Numbered SAN of the engine line, first plies only. */
  line: string;
}

export interface EngineMatchRound {
  /** Position BEFORE the user's guess. */
  fen: string;
  side: "White" | "Black";
  played: { san: string; eval: string; /** The guess evaluates as well as the engine's best (or better, by search noise). */ alsoBest: boolean };
  top: EngineMatchRoundMove[];
  matched: boolean;
  strict: boolean;
  streak: number;
  goal: number;
}

/** Build the round payload. Evals are from the mover's point of view and shown with the best raised to the guess when the guess rates higher. */
export function buildEngineMatchRound(input: { fen: string; playedSan: string; result: GuessResult; strict: boolean; streak: number; goal: number }): EngineMatchRound {
  const { fen, result } = input;
  const color = new Chess(fen).turn();
  const top = result.lines.slice(0, 3).map((l) => ({ san: l.san, eval: formatMoverEval(l, color), line: formatPv(fen, l.pvSan, 6) }));
  const shown = displayEvals(result.bestCp, result.playedCp);
  const listed = result.playedIndex >= 0 ? result.lines[result.playedIndex] : null;
  const playedEval = listed
    ? formatMoverEval(listed, color)
    : result.playedCp !== null
      ? formatMoverEval({ cp: color === "w" ? result.playedCp : -result.playedCp, mate: null }, color)
      : "not evaluated";
  return {
    fen,
    side: color === "w" ? "White" : "Black",
    played: { san: input.playedSan, eval: playedEval, alsoBest: shown.alsoBest && result.playedIndex !== 0 },
    top,
    matched: result.matched,
    strict: input.strict,
    streak: input.streak,
    goal: input.goal,
  };
}

/** Prompt text for the round. Only supplied lines may be used to compare the guess with the engine's choice. */
export function describeEngineMatchRound(r: EngineMatchRound): string {
  const lines = r.top.map((m, i) => `${i + 1}. ${m.san} (${m.eval})${m.line ? ` line: ${m.line}` : ""}`);
  return [
    `Engine match round (the student guessed which move Stockfish would choose; evals below are from ${r.side}'s point of view as the side to move, in pawns).`,
    `Position BEFORE the guess: ${r.fen}. ${r.side} to move.`,
    `The student's guess: ${r.played.san} (${r.played.eval})${r.played.alsoBest ? ", as good as the engine's best" : ""}. Counted as a match: ${r.matched ? "yes" : "no"}${r.strict ? " (strict: top move only)" : " (any move within 0.15 pawns of the best counts)"}. Streak: ${r.streak} of goal ${r.goal}.`,
    "Engine's top moves for that position:",
    ...lines,
    "To explain why the engine's move was better, compare the guess with these moves using only the evals and lines above.",
  ].join("\n");
}

let current: EngineMatchRound | null = null;

export const engineMatchRounds = {
  /** Publish a round; the returned cleanup clears it only if it is still the current one. */
  publish(round: EngineMatchRound): () => void {
    current = round;
    return () => {
      if (current === round) current = null;
    };
  },
  current(): EngineMatchRound | null {
    return current;
  },
};
