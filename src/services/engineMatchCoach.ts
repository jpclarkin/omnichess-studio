/**
 * What the coach is told about an Engine match round, once the guess is in. Pure builders plus a tiny
 * module-level registry (like `coachBoards`) that the Engine match tab fills only after the answer is
 * revealed; before that nothing is published, so the coach never sees engine data for an open question.
 */
import { Chess } from "chess.js";
import { displayEvals, type GuessResult, type MatchLine } from "./engineMatch";
import { formatMoverEval, formatPv } from "./engineMatchDisplay";
import type { SequenceEndReason } from "./engineMatchSequence";
import type { CalcGrade, CalcState } from "./calcLine";

/** The played sequence, present once it is revealed (a miss, a stop or another end). */
export interface EngineMatchSequenceInfo {
  startFen: string;
  /** Numbered SAN of the matched plies, e.g. "1. e4 e5 2. Nf3". */
  matchedLine: string;
  matchedPlies: number;
  outcome: SequenceEndReason;
}

/** A submitted Calculate-the-line round: the line the student played for both sides and how far it matched the engine. */
export interface EngineMatchCalcLine {
  len: number;
  startFen: string;
  /** Numbered SAN of the student's whole line. */
  yourLine: string;
  /** Plies the student entered. */
  played: number;
  /** Unbroken run of plies that matched the engine from ply 1. */
  run: number;
  /** First ply that left the engine's choice, or null when every ply matched. */
  divergencePly: number | null;
  /** Whose ply it was at the divergence. */
  divergenceBy: "student" | "opponent" | null;
  /** Numbered SAN of the engine's line (the matched plies, then its best line from the divergence). */
  engineLine: string;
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
  /** Set for a submitted calculation line. `fen` is then the position of the first divergence (or the start when every ply matched). */
  calcLine?: EngineMatchCalcLine;
}

/** Build the round payload. Evals are from the mover's point of view and shown with the best raised to the guess when the guess rates higher. */
export function buildEngineMatchRound(input: { fen: string; playedSan: string; result: GuessResult; strict: boolean; streak: number; goal: number; sequence?: EngineMatchSequenceInfo; calcLine?: EngineMatchCalcLine }): EngineMatchRound {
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
    ...(input.calcLine ? { calcLine: input.calcLine } : {}),
  };
}

/**
 * The coach round for a SUBMITTED calculation line: the position of the first divergence (or the start when every ply
 * matched), the student's line, the graded plies, and the engine's top moves and line. Null when the engine could
 * not judge the line or no engine lines exist. The caller publishes it only after Submit.
 */
export function buildCalcLineRound(input: { state: CalcState; grade: CalcGrade; startLines: MatchLine[]; strict: boolean; goal: number }): EngineMatchRound | null {
  const { state, grade, strict, goal } = input;
  if (grade.status !== "ok" || grade.graded === 0) return null;
  const d = grade.divergence;
  const fen = d?.fen ?? state.startFen;
  const lines = d ? d.result.lines : input.startLines;
  if (!lines.length) return null;
  const color = new Chess(fen).turn();
  const result: GuessResult = d?.result ?? { status: "ok", matched: true, lines, matchIndexes: [0], playedIndex: -1, bestCp: color === "w" ? lines[0].cp : -lines[0].cp, playedCp: null, replyUci: null, searched: false };
  return buildEngineMatchRound({
    fen, playedSan: d?.san ?? state.plies[state.plies.length - 1]?.san ?? "", result, strict, streak: grade.run, goal,
    calcLine: {
      len: grade.len, startFen: state.startFen, yourLine: formatPv(state.startFen, state.plies.map((p) => p.san), 7), played: grade.played, run: grade.run,
      divergencePly: d?.ply ?? null, divergenceBy: d ? (d.own ? "student" : "opponent") : null, engineLine: formatPv(state.startFen, grade.engineSans, 7),
    },
  });
}

/** Prompt text for the round. Only supplied lines may be used to compare the guess with the engine's choice. */
export function describeEngineMatchRound(r: EngineMatchRound): string {
  const seq = r.sequence;
  const calc = r.calcLine;
  if (calc) {
    const where = calc.divergencePly === null
      ? `Every ply matched the engine${r.strict ? " (strict: top move only)" : ""}.`
      : `The line first left the engine's choice at ply ${calc.divergencePly} (the ${calc.divergenceBy === "student" ? "student's own move" : "opponent's reply"}): ${r.played.san} (${r.played.eval})${r.strict ? ", strict: top move only" : ", more than 0.15 pawns below the best"}. Position of the divergence: ${r.fen}. ${r.side} to move.`;
    return [
      `Engine match calculation round (the student played a ${calc.len}-ply line for BOTH sides with no feedback, then submitted it; evals are from ${r.side}'s point of view as the side to move, in pawns). Started from ${calc.startFen}.`,
      `The student's line (${calc.played} plies): ${calc.yourLine || "none"}. Unbroken run of plies matching the engine from ply 1: ${calc.run} of ${calc.played}; later plies cannot be compared once the position differs.`,
      where,
      calc.engineLine ? `The engine's line: ${calc.engineLine}` : "",
      calc.divergencePly === null ? "Engine's top moves from the start position:" : "Engine's top moves at the divergence:",
      ...r.top.map((m, i) => `${i + 1}. ${m.san} (${m.eval})${m.line ? ` line: ${m.line}` : ""}`),
      "To explain, compare using only the evals and lines above.",
    ].filter(Boolean).join("\n");
  }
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
