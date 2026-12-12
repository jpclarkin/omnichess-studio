/**
 * Rolling average of the per-game performance estimate (the raw Lichess-scale number Game Review
 * shows before any learned rating offset) next to the rating you actually had, per platform and
 * time control. The offset is deliberately not applied by default: it is learned from your own
 * actual-minus-estimate residuals, so applying it would force the gap to zero. Pure functions of the stored games; display/aggregation only.
 */
import { estimatePerformance, applyRatingOffset } from "../engine/performanceModel";
import { offsetKey, type RatingOffset } from "./ratingOffset";
import type { GameRecord, Platform, TimeClass } from "./gameTypes";

/** Games averaged in each rolling point. */
export const PERF_WINDOW = 10;
/** Estimated games needed before a time control is charted. */
export const MIN_ESTIMATED_GAMES = 5;
/** Gaps smaller than this are described as "about your rating". */
export const SMALL_GAP = 25;

const TRACKED: TimeClass[] = ["bullet", "blitz", "rapid", "classical"];

export interface PerfPoint {
  t: number;
  /** Rating you had in this game (from the game record). */
  rating: number;
  /** This game's performance estimate (mid). */
  perf: number;
  /** Mean of `rating` over the trailing window (up to PERF_WINDOW games). */
  ratingAvg: number;
  /** Mean of `perf` over the same trailing window. */
  perfAvg: number;
}

export interface PerfTrend {
  platform: Platform;
  timeClass: TimeClass;
  /** Estimated games available (chronological). */
  games: number;
  /** Window actually used for the latest point (<= PERF_WINDOW). */
  window: number;
  points: PerfPoint[];
  /** Latest rolling performance minus the rolling actual rating (negative = playing below rating). */
  gap: number | null;
  offset: number;
  summary: string;
}

export interface PerfTrends {
  trends: PerfTrend[];
  /** Time controls with analyzed games but too few usable estimates, with a reason-bearing note. */
  insufficient: { platform: Platform; timeClass: TimeClass; estimated: number; analyzed: number }[];
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function perfSummary(timeClass: string, gap: number, window: number): string {
  const label = cap(timeClass);
  const last = `over the last ${window} games`;
  const r = Math.round(gap / 5) * 5;
  if (Math.abs(r) < SMALL_GAP) return `${label}: playing about at your rating ${last} (within ${SMALL_GAP} points).`;
  return `${label}: playing about ${Math.abs(r)} points ${r < 0 ? "below" : "above"} your rating ${last}.`;
}

/** Rolling means over trailing windows (partial at the start). */
export function rollingMean(xs: number[], window: number): number[] {
  return xs.map((_, i) => mean(xs.slice(Math.max(0, i - window + 1), i + 1)));
}

export function computePerformanceTrends(
  games: GameRecord[],
  /** Optional per-platform offsets; none by default (see file comment). */
  offsets: Map<string, RatingOffset> = new Map(),
  window = PERF_WINDOW,
): PerfTrends {
  const groups = new Map<string, { platform: Platform; timeClass: TimeClass; analyzed: number; rows: { t: number; rating: number; perf: number }[] }>();
  for (const g of games) {
    if (!g.analysis || !g.rated || g.platform === "local" || !TRACKED.includes(g.timeClass)) continue;
    const k = offsetKey(g.platform, g.timeClass);
    let grp = groups.get(k);
    if (!grp) groups.set(k, (grp = { platform: g.platform, timeClass: g.timeClass, analyzed: 0, rows: [] }));
    grp.analyzed++;
    const rating = g.playerColor === "w" ? g.white.rating : g.black.rating;
    if (!rating) continue;
    const est = applyRatingOffset(
      estimatePerformance(g.analysis.moves, g.playerColor, {
        accuracy: g.playerColor === "w" ? g.analysis.whiteAccuracy : g.analysis.blackAccuracy,
        timeClass: g.timeClass,
      }),
      offsets.get(k)?.offset ?? 0,
    );
    if (!est || est.kind !== "range") continue;
    grp.rows.push({ t: g.endTime, rating, perf: est.mid });
  }

  const trends: PerfTrend[] = [];
  const insufficient: PerfTrends["insufficient"] = [];
  for (const [k, grp] of groups) {
    const rows = grp.rows.sort((a, b) => a.t - b.t);
    if (rows.length < MIN_ESTIMATED_GAMES) {
      insufficient.push({ platform: grp.platform, timeClass: grp.timeClass, estimated: rows.length, analyzed: grp.analyzed });
      continue;
    }
    const ratingAvg = rollingMean(rows.map((r) => r.rating), window);
    const perfAvg = rollingMean(rows.map((r) => r.perf), window);
    const points = rows.map((r, i) => ({ ...r, ratingAvg: ratingAvg[i], perfAvg: perfAvg[i] }));
    const used = Math.min(window, rows.length);
    const last = points[points.length - 1];
    const gap = Math.round(last.perfAvg - last.ratingAvg);
    trends.push({
      platform: grp.platform,
      timeClass: grp.timeClass,
      games: rows.length,
      window: used,
      points,
      gap,
      offset: offsets.get(k)?.offset ?? 0,
      summary: perfSummary(grp.timeClass, gap, used),
    });
  }
  trends.sort((a, b) => b.games - a.games);
  insufficient.sort((a, b) => b.analyzed - a.analyzed);
  return { trends, insufficient };
}

const platformName = (p: Platform) => (p === "chess.com" ? "Chess.com" : "Lichess");

/**
 * One compact line for a platform + time control that has analyzed rated games but too few
 * usable estimates to chart, so no time control is silently dropped from the card.
 */
export function insufficientLine(i: PerfTrends["insufficient"][number]): string {
  const where = `${platformName(i.platform)} ${i.timeClass}`;
  if (i.timeClass === "bullet" && i.estimated === 0) return `${where}: no estimate for bullet (${i.analyzed} analyzed)`;
  return `${where}: ${i.estimated} of ${MIN_ESTIMATED_GAMES} estimated games needed (${i.analyzed} analyzed)`;
}
