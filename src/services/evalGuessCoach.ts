/**
 * What the coach is told about an Eval guess round, once the answer is in. Like engineMatchCoach: pure builders
 * plus a tiny registry the Eval guess view fills only after the answer is revealed, so the coach never sees the
 * engine's evaluation before the guess.
 */
import { Chess } from "chess.js";
import { materialBalance } from "../engine/grading";
import { bandLabel, formatPawns, formatTruth, type Band, type EvalTruth, type InputMode } from "./evalGuess";
import { formatPv } from "./engineMatchDisplay";

export interface EvalGuessRound {
  /** Position BEFORE the answer. */
  fen: string;
  side: "White" | "Black";
  mode: InputMode;
  /** The guess as the student gave it: a band label (Quick) or pawns from White's view (Precise). */
  guess: string;
  /** Engine eval from White's point of view, e.g. "+1.3" or "Mate in 3 for White". */
  eval: string;
  evalBand: string;
  bestSan: string;
  line: string;
  /** Material, White minus Black in pawns. */
  material: number;
  result: "correct" | "close" | "off" | "hit" | "miss";
}

export function buildEvalGuessRound(input: { fen: string; mode: InputMode; guessedBand: Band; guessPawns?: number; truth: EvalTruth; result: EvalGuessRound["result"] }): EvalGuessRound {
  const { fen, truth } = input;
  return {
    fen,
    side: new Chess(fen).turn() === "w" ? "White" : "Black",
    mode: input.mode,
    guess: input.mode === "precise" && input.guessPawns !== undefined ? `${formatPawns(input.guessPawns)} pawns` : bandLabel(input.guessedBand),
    eval: formatTruth(truth),
    evalBand: bandLabel(truth.band),
    bestSan: truth.bestSan,
    line: formatPv(fen, truth.pvSan, 4),
    material: materialBalance(fen),
    result: input.result,
  };
}

/** Prompt text for the round. Only the supplied numbers may be used to explain the evaluation. */
export function describeEvalGuessRound(r: EvalGuessRound): string {
  const mat = r.material === 0 ? "level" : `${r.material > 0 ? "White" : "Black"} is up ${Math.abs(r.material)} pawn${Math.abs(r.material) === 1 ? "" : "s"}`;
  return [
    "Eval guess round (the student estimated Stockfish's evaluation of a position; all evals are from White's point of view, in pawns).",
    `Position: ${r.fen}. ${r.side} to move.`,
    `The student's guess: ${r.guess} (${r.mode} mode). Result: ${r.result}.`,
    `Engine evaluation: ${r.eval} (${r.evalBand}). Engine's best move: ${r.bestSan}${r.line ? `, line ${r.line}` : ""}.`,
    `Material count: ${mat}.`,
    "Explain why the position is evaluated this way using only the evaluation, material count and engine line above; do not invent other features.",
  ].join("\n");
}

let current: EvalGuessRound | null = null;

export const evalGuessRounds = {
  /** Publish a round; the returned cleanup clears it only if it is still the current one. */
  publish(round: EvalGuessRound): () => void {
    current = round;
    return () => {
      if (current === round) current = null;
    };
  },
  current(): EvalGuessRound | null {
    return current;
  },
};
