// Where did the time go? Pure helpers over AnalyzedMove.clock (seconds left after the move, from [%clk]).
// Display only: no grading or analysis is changed here, and no engine data is read beyond the stored grade.
import type { AnalyzedMove, GamePhase } from "../types/chess";
import { displayGrade, type DisplayGrade } from "../engine/gradeDisplay";
import { isTimeTrouble } from "./insights";

export const NO_CLOCK_REASON = "no clock data in this game";
/** A move this many times the side's average that is also a mistake counts as "burned time on a mistake". */
export const BURN_FACTOR = 2;
/** A first move claiming more than this share of the starting clock is treated as bad data (e.g. berserk). */
export const MAX_FIRST_MOVE_SHARE = 0.3;
const SLOWEST_COUNT = 3;

export interface ClockMove {
  ply: number;
  moveNumber: number;
  san: string;
  color: "w" | "b";
  /** Seconds spent on this move, or null when it cannot be worked out (missing neighbour clock, odd data). */
  spent: number | null;
  /** Seconds left after the move. */
  clock: number;
  grade: DisplayGrade;
  timeTrouble: boolean;
  phase?: GamePhase;
}

export interface SlowMove {
  ply: number;
  moveNumber: number;
  color: "w" | "b";
  san: string;
  spent: number;
  grade: DisplayGrade;
}

export interface SideClockUse {
  color: "w" | "b";
  /** Own moves that have a clock, in order. */
  moves: ClockMove[];
  /** Sum of the known spent times. */
  totalSeconds: number;
  /** Mean over moves with a known spent time; null when none. */
  avgSeconds: number | null;
  slowest: SlowMove[];
  /** Move number at which the clock first dropped into time trouble; null if it never did. */
  timeTroubleStartMove: number | null;
  /** Share (0..1) of the known time spent in each phase; null when phases or times are unknown. */
  phaseShare: Record<GamePhase, number> | null;
  /** Moves that took >= 2x the average and were graded mistake, blunder or missed win. */
  burnedOnMistakes: number;
}

export interface ClockUse {
  initialSeconds: number | null;
  /** True when no increment was supplied, so per-move times ignore it (a move that only used the increment shows 0). */
  incrementAssumed: boolean;
  user: SideClockUse;
  opponent: SideClockUse | null;
}

const BAD_GRADES: ReadonlySet<DisplayGrade> = new Set<DisplayGrade>(["mistake", "blunder", "missed_win"]);

function hasClock(m: AnalyzedMove): boolean {
  return typeof m.clock === "number" && Number.isFinite(m.clock) && m.clock >= 0;
}

function sideUse(moves: AnalyzedMove[], color: "w" | "b", initialSeconds: number | null, increment: number): SideClockUse {
  const own = moves.filter((m) => m.color === color);
  const out: ClockMove[] = [];
  let prev: number | null = initialSeconds && initialSeconds > 0 ? initialSeconds : null;
  let first = true;
  for (const m of own) {
    if (!hasClock(m)) {
      prev = null; // gap: the next time cannot be trusted either
      first = false;
      continue;
    }
    const clock = m.clock as number;
    let spent: number | null = prev == null ? null : Math.max(0, prev - clock + increment);
    // Berserk (halved starting clock) or a wrong base time makes the first move look slow: drop it rather than guess.
    if (first && spent != null && initialSeconds && spent > initialSeconds * MAX_FIRST_MOVE_SHARE) spent = null;
    first = false;
    prev = clock;
    out.push({
      ply: m.ply,
      moveNumber: m.moveNumber,
      san: m.san,
      color,
      spent,
      clock,
      grade: displayGrade(m),
      timeTrouble: isTimeTrouble(clock, initialSeconds),
      phase: m.phase,
    });
  }
  const known = out.filter((c) => c.spent != null);
  const totalSeconds = known.reduce((a, c) => a + (c.spent as number), 0);
  const avgSeconds = known.length ? totalSeconds / known.length : null;
  const slowest = [...known]
    .sort((a, b) => (b.spent as number) - (a.spent as number) || a.ply - b.ply)
    .slice(0, SLOWEST_COUNT)
    .map((c) => ({ ply: c.ply, moveNumber: c.moveNumber, color, san: c.san, spent: c.spent as number, grade: c.grade }));
  const tt = out.find((c) => c.timeTrouble);
  const withPhase = known.filter((c) => c.phase);
  let phaseShare: SideClockUse["phaseShare"] = null;
  const phaseTotal = withPhase.reduce((a, c) => a + (c.spent as number), 0);
  if (withPhase.length && phaseTotal > 0) {
    phaseShare = { opening: 0, middlegame: 0, endgame: 0 };
    for (const c of withPhase) phaseShare[c.phase as GamePhase] += (c.spent as number) / phaseTotal;
  }
  const burnedOnMistakes =
    avgSeconds && avgSeconds > 0
      ? known.filter((c) => (c.spent as number) >= BURN_FACTOR * avgSeconds && BAD_GRADES.has(c.grade)).length
      : 0;
  return { color, moves: out, totalSeconds, avgSeconds, slowest, timeTroubleStartMove: tt ? tt.moveNumber : null, phaseShare, burnedOnMistakes };
}

/**
 * Time spent per move for `color` (and the opponent). Spent = previous own clock - this clock + increment;
 * the first move uses the starting clock. Clamped at 0. `increment` unknown (undefined/null) is treated as 0.
 * Returns null with a reason when `color` has no clock data at all.
 */
export function clockUse(
  moves: AnalyzedMove[],
  color: "w" | "b",
  initialSeconds?: number | null,
  increment?: number | null,
): ClockUse | { none: true; reason: string } {
  const init = initialSeconds && initialSeconds > 0 ? initialSeconds : null;
  const inc = typeof increment === "number" && Number.isFinite(increment) && increment > 0 ? increment : 0;
  const user = sideUse(moves, color, init, inc);
  if (!user.moves.length) return { none: true, reason: NO_CLOCK_REASON };
  const opp = sideUse(moves, color === "w" ? "b" : "w", init, inc);
  return { initialSeconds: init, incrementAssumed: increment == null, user, opponent: opp.moves.length ? opp : null };
}

export function hasClockUse(r: ReturnType<typeof clockUse>): r is ClockUse {
  return !("none" in r);
}

/** Seconds used from the starting clock at the side's move number `n` (the last move at or before it), or null. */
export function usedByMove(side: SideClockUse, initialSeconds: number | null, n: number): { used: number; moveNumber: number } | null {
  if (!initialSeconds) return null;
  let last: ClockMove | null = null;
  for (const m of side.moves) if (m.moveNumber <= n) last = m;
  if (!last) return null;
  return { used: Math.max(0, initialSeconds - last.clock), moveNumber: last.moveNumber };
}

export function fmtDuration(s: number): string {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

export function fmtSeconds(s: number): string {
  const t = Math.round(s);
  return t >= 90 ? fmtDuration(t) : `${t} s`;
}

export function gradeWord(g: DisplayGrade): string {
  return g === "missed_win" ? "missed win" : g;
}

export function moveRef(m: { moveNumber: number; color: "w" | "b"; san: string }): string {
  return `${m.moveNumber}${m.color === "b" ? "..." : "."} ${m.san}`;
}

/** "Move 14 Nxd4: 38 s (mistake) - 1:12 left" */
export function tooltipText(c: ClockMove): string {
  const t = c.spent == null ? "time unknown" : fmtSeconds(c.spent);
  const g = c.grade === "mistake" || c.grade === "blunder" || c.grade === "inaccuracy" || c.grade === "missed_win" ? ` (${gradeWord(c.grade)})` : "";
  return `Move ${moveRef(c)}: ${t}${g} - ${fmtDuration(c.clock)} left`;
}

/** Plain-language summary under the chart. */
export function summaryText(use: ClockUse, whoYou = "You"): string[] {
  const u = use.user;
  const out: string[] = [];
  const lastN = Math.min(20, u.moves[u.moves.length - 1].moveNumber);
  const by = usedByMove(u, use.initialSeconds, lastN);
  if (by && use.initialSeconds) out.push(`${whoYou} spent ${fmtDuration(by.used)} of ${fmtDuration(use.initialSeconds)} by move ${by.moveNumber}.`);
  const s = u.slowest[0];
  if (s) {
    const bad = BAD_GRADES.has(s.grade) || s.grade === "inaccuracy";
    out.push(`Slowest: ${moveRef(s)} (${fmtSeconds(s.spent)}${bad ? `, ${/^[aeiou]/.test(gradeWord(s.grade)) ? "an" : "a"} ${gradeWord(s.grade)}` : ""}).`);
  }
  out.push(u.timeTroubleStartMove != null ? `Time trouble began at move ${u.timeTroubleStartMove}.` : "You never got into time trouble.");
  if (u.burnedOnMistakes > 0) out.push(`${u.burnedOnMistakes} long think${u.burnedOnMistakes === 1 ? "" : "s"} ended in a mistake.`);
  return out;
}

export interface ChartBar {
  ply: number;
  index: number;
  x: number;
  width: number;
  /** Bar height in px (0 for unknown time). */
  h: number;
  move: ClockMove;
}

export interface ChartLayout {
  bars: ChartBar[];
  maxSpent: number;
  maxClock: number;
  slotWidth: number;
  /** y for each own move's remaining clock (secondary axis, top = most). */
  userClockPoints: { x: number; y: number }[];
  opponentClockPoints: { x: number; y: number }[];
  /** x-range of the time-trouble shading, or null. */
  troubleRegion: { x: number; width: number } | null;
}

/** Scale one game's data into chart pixels. Bars grow from the bottom; the clock lines use their own axis. */
export function chartLayout(use: ClockUse, width: number, height: number, pad = 2): ChartLayout {
  const n = Math.max(use.user.moves.length, use.opponent?.moves.length ?? 0, 1);
  const slot = width / n;
  const innerH = Math.max(1, height - pad * 2);
  const maxSpent = Math.max(1, ...use.user.moves.map((m) => m.spent ?? 0));
  const maxClock = Math.max(1, use.initialSeconds ?? 0, ...use.user.moves.map((m) => m.clock), ...(use.opponent?.moves.map((m) => m.clock) ?? []));
  const barW = Math.max(1, slot * 0.7);
  const bars = use.user.moves.map((move, index) => ({
    ply: move.ply,
    index,
    x: index * slot + (slot - barW) / 2,
    width: barW,
    h: move.spent == null ? 0 : Math.max(move.spent > 0 ? 1 : 0, (move.spent / maxSpent) * innerH),
    move,
  }));
  const line = (ms: ClockMove[]) => ms.map((m, i) => ({ x: i * slot + slot / 2, y: pad + innerH - (m.clock / maxClock) * innerH }));
  const firstTT = use.user.moves.findIndex((m) => m.timeTrouble);
  return {
    bars,
    maxSpent,
    maxClock,
    slotWidth: slot,
    userClockPoints: line(use.user.moves),
    opponentClockPoints: use.opponent ? line(use.opponent.moves) : [],
    troubleRegion: firstTT >= 0 ? { x: firstTT * slot, width: width - firstTT * slot } : null,
  };
}

/** One short sentence for the coach summary, or "" when nothing useful. */
export function coachClockSentence(use: ClockUse): string {
  const u = use.user;
  const bits: string[] = [];
  if (u.slowest.length) bits.push(`slowest ${u.slowest.map((s) => `${moveRef(s)} ${fmtSeconds(s.spent)}`).join(", ")}`);
  if (u.timeTroubleStartMove != null) bits.push(`time trouble began at move ${u.timeTroubleStartMove}`);
  return bits.length ? `Time use: ${bits.join("; ")}.` : "";
}
