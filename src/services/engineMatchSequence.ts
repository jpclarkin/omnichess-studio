/**
 * Engine match sequences: the user plays the engine's choice for the side to move, the position advances with THEIR
 * move, and the other side's best move is asked next, alternating, until a miss, a stop, a terminal position or the
 * ply cap. The engine never plays a move. Pure state machine (no React, no engine import).
 */
import { Chess } from "chess.js";
import type { GuessResult } from "./engineMatch";
import { formatPv } from "./engineMatchDisplay";

/** A sequence ends after this many plies even if every guess matched. */
export const MAX_SEQUENCE_PLIES = 24;
/** A starting position needs an engine line at least this long, so a sequence can be played out. */
export const MIN_START_PLIES = 3;

export type SequenceEndReason = "miss" | "stop" | "cap" | "terminal" | "unavailable";

export interface SequenceStep {
  /** Position the move was played from. */
  fen: string;
  uci: string;
  san: string;
  side: "w" | "b";
  /** 1-based position in the sequence. */
  seqIndex: number;
  /** Counted as a match (every kept step is). */
  matched: true;
}

export interface SequenceState {
  startFen: string;
  /** The position now (after the user's last matched move). */
  fen: string;
  steps: SequenceStep[];
  end: SequenceEndReason | null;
  /** The move that ended a sequence with a miss, as SAN from `fen`. */
  missSan: string | null;
}

export function startSequence(fen: string): SequenceState {
  return { startFen: fen, fen, steps: [], end: null, missSan: null };
}

export const sideOf = (fen: string): "w" | "b" => (fen.split(" ")[1] === "b" ? "b" : "w");

/** The seq index, side and ownership the NEXT guess will have. */
export function nextGuessInfo(s: SequenceState): { seqIndex: number; side: "w" | "b"; own: boolean } {
  const side = sideOf(s.fen);
  return { seqIndex: s.steps.length + 1, side, own: side === sideOf(s.startFen) };
}

/** "Your move?" for the side that started the sequence, "Your opponent's best reply?" for the other. */
export function promptText(s: SequenceState): string {
  return nextGuessInfo(s).own ? "Your move?" : "Your opponent's best reply?";
}

/** Why a position cannot be played on: game over, or fewer than two legal moves (nothing to choose). */
export function isTerminal(fen: string): boolean {
  const g = new Chess(fen);
  return g.isGameOver() || g.moves().length < 2;
}

export interface GuessOutcome {
  state: SequenceState;
  /** True when the sequence is over after this guess. */
  ended: boolean;
}

/**
 * Fold one judged guess into the sequence. A match plays the USER's move (not the engine's) and continues unless the
 * position is terminal or the ply cap is hit; a miss ends it; an unavailable engine ends it without counting.
 */
export function applyGuessToSequence(s: SequenceState, played: { uci: string; san: string }, result: Pick<GuessResult, "status" | "matched">): GuessOutcome {
  if (s.end) return { state: s, ended: true };
  if (result.status === "engine_unavailable") return { state: { ...s, end: "unavailable" }, ended: true };
  if (!result.matched) return { state: { ...s, end: "miss", missSan: played.san }, ended: true };
  const info = nextGuessInfo(s);
  const g = new Chess(s.fen);
  g.move({ from: played.uci.slice(0, 2), to: played.uci.slice(2, 4), promotion: played.uci[4] });
  const step: SequenceStep = { fen: s.fen, uci: played.uci, san: played.san, side: info.side, seqIndex: info.seqIndex, matched: true };
  const steps = [...s.steps, step];
  const end: SequenceEndReason | null = isTerminal(g.fen()) ? "terminal" : steps.length >= MAX_SEQUENCE_PLIES ? "cap" : null;
  return { state: { ...s, fen: g.fen(), steps, end }, ended: end !== null };
}

/** The user chose to stop after at least one match. */
export function stopSequence(s: SequenceState): SequenceState {
  return s.end || !s.steps.length ? s : { ...s, end: "stop" };
}

const moveLabel = (fen: string, san: string) => {
  const num = Number.parseInt(fen.split(" ")[5] ?? "1", 10) || 1;
  return sideOf(fen) === "w" ? `${num}. ${san}` : `${num}... ${san}`;
};

/** "1. e4 e5 2. Nf3" for the matched plies; empty when there are none. */
export function matchedLine(s: SequenceState): string {
  return formatPv(s.startFen, s.steps.map((x) => x.san), MAX_SEQUENCE_PLIES);
}

/** Compact record: "Your sequence: 1. e4 e5 2. Nf3 (all matched) - missed at 2... Nc6". */
export function sequenceRecord(s: SequenceState): string {
  const line = matchedLine(s);
  const head = line ? `Your sequence: ${line} (all matched)` : "Your sequence: no move matched";
  if (s.end === "miss" && s.missSan) return `${head} — missed at ${moveLabel(s.fen, s.missSan)}`;
  return head;
}

/** Every ply as numbered SAN with its verdict, for the reveal. The missed ply, if any, is last. */
export function sequencePlies(s: SequenceState): { label: string; san: string; matched: boolean; own: boolean }[] {
  const start = sideOf(s.startFen);
  const out = s.steps.map((x) => ({ label: moveLabel(x.fen, x.san), san: x.san, matched: true, own: x.side === start }));
  if (s.end === "miss" && s.missSan) out.push({ label: moveLabel(s.fen, s.missSan), san: s.missSan, matched: false, own: sideOf(s.fen) === start });
  return out;
}

/** One sentence about the kind of miss, derived only from which side's ply was missed. */
export function missNote(s: SequenceState): string | null {
  if (s.end !== "miss") return null;
  const own = nextGuessInfo(s).own;
  if (own) return s.steps.length ? "You found the opponent's best replies but missed your own best continuation." : "You missed the best first move.";
  return "You found your own moves but missed the opponent's best defence.";
}

export function endHeadline(reason: SequenceEndReason, plies: number): string {
  switch (reason) {
    case "miss": return "Not quite";
    case "stop": return `Sequence complete: ${plies} ${plies === 1 ? "ply" : "plies"} matched`;
    case "cap": return `Sequence complete: ${plies} plies matched (the longest allowed)`;
    case "terminal": return `Sequence complete: ${plies} ${plies === 1 ? "ply" : "plies"} matched, the game ends here`;
    case "unavailable": return "Stockfish is not available";
  }
}

/** Own-side and opponent-side match rates once there are enough of each to be meaningful. */
export const SIDE_RATE_MIN = 10;
