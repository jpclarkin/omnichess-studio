/**
 * What the coach is told about an Engine match round, once the guess is in. Pure builders plus a tiny
 * module-level registry (like `coachBoards`) that the Engine match tab fills only after the answer is
 * revealed; before that nothing is published, so the coach never sees engine data for an open question.
 */
import { Chess } from "chess.js";
import { displayEvals, type GuessResult } from "./engineMatch";
import { formatMoverEval, formatPv } from "./engineMatchDisplay";
import type { SequenceEndReason } from "./engineMatchSequence";

/** The played sequence, present once it is revealed (a miss, a stop or another end). */
export interface EngineMatchSequenceInfo {
  startFen: string;
  /** Numbered SAN of the matched plies, e.g. "1. e4 e5 2. Nf3". */
  matchedLine: string;
  matchedPlies: number;
  outcome: SequenceEndReason;
}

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
  /** Set for a revealed sequence. `fen` is then the position where it ended (the miss, or the position after the last match). */
  sequence?: EngineMatchSequenceInfo;
}

/** Build the round payload. Evals are from the mover's point of view and shown with the best raised to the guess when the guess rates higher. */
export function buildEngineMatchRound(input: { fen: string; playedSan: string; result: GuessResult; strict: boolean; streak: number; goal: number; sequence?: EngineMatchSequenceInfo }): EngineMatchRound {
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
    played: { san: input.playedSan, eval: input.sequence && input.sequence.outcome !== "miss" ? "matched" : playedEval, alsoBest: shown.alsoBest && result.playedIndex !== 0 },
    top,
    matched: result.matched,
    strict: input.strict,
    streak: input.streak,
    goal: input.goal,
    ...(input.sequence ? { sequence: input.sequence } : {}),
  };
}

/** Prompt text for the round. Only supplied lines may be used to compare the guess with the engine's choice. */
export function describeEngineMatchRound(r: EngineMatchRound): string {
  const seq = r.sequence;
  if (seq) {
    const ended = seq.outcome === "miss" ? "ended with a miss" : `ended (${seq.outcome === "stop" ? "the student stopped" : seq.outcome === "cap" ? "the ply cap" : "the game cannot go on"}) with every ply matched`;
    const head = `Engine match sequence (the student played the best move for each side in turn; evals are from ${r.side}'s point of view as the side to move, in pawns). Started from ${seq.startFen}. Matched plies: ${seq.matchedLine || "none"} (${seq.matchedPlies}). The sequence ${ended}.`;
    const tail = seq.outcome === "miss"
      ? `Position of the miss: ${r.fen}. ${r.side} to move. The student's last move: ${r.played.san} (${r.played.eval}), not a match${r.strict ? " (strict: top move only)" : " (more than 0.15 pawns below the best)"}.`
      : `Final position: ${r.fen}. ${r.side} to move.`;
    return [head, tail, "Engine's top moves for that position:", ...r.top.map((m, i) => `${i + 1}. ${m.san} (${m.eval})${m.line ? ` line: ${m.line}` : ""}`), "To explain, compare using only the evals and lines above."].join("\n");
  }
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
