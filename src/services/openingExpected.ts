/**
 * Expected vs actual score per opening.
 *
 * Expected = the average, over games that reach move 12 (ply 24) with an
 * analysis, of the win probability for the user's side given the engine eval
 * after ply 24 (converted PER GAME, then averaged). Win probability is used as
 * an approximation of expected score. Actual = the real score (win 1, draw 0.5).
 * Gap = actual - expected, in percentage points.
 */
import type { AnalyzedMove } from "../types/chess";
import { winProb, winProbFor } from "../engine/grading";

export const EXPECTED_PLY = 24;
/** A headline needs at least this many games with an expected score... */
export const HEADLINE_MIN_GAMES = 4;
/** ...and a gap of at least this many percentage points. */
export const HEADLINE_MIN_GAP = 15;
/** Gaps within +-this many points are shown neutral. */
export const NEUTRAL_GAP = 5;
/** Fewer games than this is low sample. */
export const EXPECTED_LOW_SAMPLE = 3;

/** Expected score (0..1) for `color` after ply 24, or null if the analysis doesn't reach it. */
export function expectedScoreAfterMove12(moves: AnalyzedMove[] | undefined, color: "w" | "b"): number | null {
  if (!moves?.length) return null;
  const m = moves.find((x) => x.ply === EXPECTED_PLY);
  if (!m) return null;
  if (m.scoreAfter) return winProbFor(m.scoreAfter, color);
  if (typeof m.evalAfter !== "number" || !Number.isFinite(m.evalAfter)) return null;
  const wp = winProb(m.evalAfter); // clamps mate-sized values
  return color === "w" ? wp : 1 - wp;
}

export interface ExpectedAgg {
  /** Mean expected score (0..1) over `games`, null when no game qualifies. */
  expected: number | null;
  /** Games the expected figure is based on. */
  games: number;
}

export function aggregateExpected(values: (number | null)[]): ExpectedAgg {
  const v = values.filter((x): x is number => x != null);
  return { expected: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, games: v.length };
}

/** Actual minus expected, in percentage points (null if no expected). */
export function gapPoints(actual: number, expected: number | null): number | null {
  return expected == null ? null : (actual - expected) * 100;
}

export type GapTone = "good" | "bad" | "neutral";
export function gapTone(gap: number | null): GapTone {
  if (gap == null || Math.abs(gap) <= NEUTRAL_GAP) return "neutral";
  return gap > 0 ? "good" : "bad";
}

export const isLowSample = (games: number) => games < EXPECTED_LOW_SAMPLE;

export interface HeadlineInput {
  name: string;
  score: number;
  expected: number | null;
  expectedGames: number;
}

/** One plain-language sentence about the opening with the biggest clear gap, or null. */
export function expectedHeadline(openings: HeadlineInput[]): string | null {
  let best: { o: HeadlineInput; gap: number } | null = null;
  for (const o of openings) {
    const gap = gapPoints(o.score, o.expected);
    if (gap == null || o.expectedGames < HEADLINE_MIN_GAMES || Math.abs(gap) < HEADLINE_MIN_GAP - 1e-9) continue;
    if (!best || Math.abs(gap) > Math.abs(best.gap)) best = { o, gap };
  }
  if (!best) return null;
  const { o, gap } = best;
  const exp = Math.round(o.expected! * 100);
  const act = Math.round(o.score * 100);
  return gap < 0
    ? `In the ${o.name} you average a ${exp}% expected score after move 12 but score ${act}%: you give away good positions in this opening.`
    : `In the ${o.name} you average a ${exp}% expected score after move 12 and score ${act}%: you convert better than the position deserves.`;
}

export interface MoveExpected {
  expected: number;
  games: number;
  actual: number;
}
/** Expected vs actual for an Explorer move row; null when no game qualifies. */
export function moveExpected(m: { games: number; wins: number; draws: number; expectedSum: number; expectedGames: number }): MoveExpected | null {
  if (!m.expectedGames || !m.games) return null;
  return { expected: m.expectedSum / m.expectedGames, games: m.expectedGames, actual: (m.wins + m.draws * 0.5) / m.games };
}
