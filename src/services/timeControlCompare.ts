/**
 * Compare by time control: do you make the same kinds of mistakes in blitz as in rapid, and do
 * certain openings work better in one time control? Pure aggregation over per-time-control
 * Insights (each computed over its own window of the most recent analyzed games), independent of
 * the Improvement time-control selector.
 *
 * Thresholds (all documented here so they are easy to audit):
 *  - A column (time control) is comparable only with >= MIN_COLUMN_GAMES analyzed games.
 *  - A mistake type is flagged when the worse column's per-game rate is >= MISTAKE_RATIO (1.5x) the
 *    better column's, the worse column has >= MIN_TYPE_MISTAKES (4) of that type, and both columns
 *    are comparable. A zero rate in the better column counts as an unbounded ratio.
 *  - Opening cells with fewer than LOW_SAMPLE_GAMES (3) games are marked low sample; two cells are
 *    a clear difference when both have >= 3 games and their scores differ by >= SCORE_GAP (25 points).
 */
import { plural } from "./plural";
import { MISTAKE_LABELS, type Insights, type MistakeType, type OpeningStat } from "./insights";
import { TC_KEYS, TC_LABELS, type TcKey } from "./timeControlFilter";

export const MIN_COLUMN_GAMES = 5;
export const MIN_TYPE_MISTAKES = 4;
export const MISTAKE_RATIO = 1.5;
export const LOW_SAMPLE_GAMES = 3;
export const SCORE_GAP = 0.25;
export const TOP_OPENINGS = 6;
/** Fewer than this many time controls with analyzed games and there is nothing to compare. */
export const MIN_COLUMNS = 2;

export type TcInsights = Partial<Record<TcKey, Pick<Insights, "windowGames" | "avgAccuracy" | "mistakeCounts" | "totalMistakes" | "timeTroubleMistakes" | "openings">>>;

export interface CompareColumn {
  key: TcKey;
  label: string;
  games: number;
  accuracy: number | null;
  /** Share (0..1) of mistakes made in time trouble, null with no mistakes. */
  timeTroubleShare: number | null;
  comparable: boolean;
}

export interface MistakeRow {
  type: MistakeType;
  label: string;
  /** Mistakes per analyzed game, by column key. */
  perGame: Partial<Record<TcKey, number>>;
  counts: Partial<Record<TcKey, number>>;
  /** Set when one time control is notably worse than another. */
  flag: { worse: TcKey; better: TcKey; ratio: number } | null;
}

export interface OpeningCell { games: number; score: number; lowSample: boolean }
export interface OpeningCompareRow {
  name: string;
  color: "w" | "b";
  totalGames: number;
  cells: Partial<Record<TcKey, OpeningCell>>;
  /** Cells (time controls) with a clear difference, with the higher/lower scoring ones. */
  flag: { high: TcKey; low: TcKey; gap: number } | null;
}

export interface TimeControlComparison {
  columns: CompareColumn[];
  mistakes: MistakeRow[];
  mistakeHeadline: string | null;
  openings: OpeningCompareRow[];
  openingHeadline: string | null;
}

const PHRASE: Record<MistakeType, string> = {
  hung_material: "hang material",
  missed_tactic: "miss winning tactics",
  missed_mate: "miss checkmates",
  allowed_mate: "allow checkmates",
  opening: "make opening inaccuracies",
  endgame: "slip up in endgames",
  positional: "make positional or planning errors",
};

const lc = (k: TcKey) => TC_LABELS[k].toLowerCase();
const one = (x: number) => x.toFixed(1);

function frequency(ratio: number): string {
  if (!Number.isFinite(ratio)) return "far more often";
  if (ratio >= 1.75 && ratio < 2.5) return "about twice as often";
  if (ratio >= 2.5 && ratio < 3.5) return "about three times as often";
  return ratio < 1.75 ? "more often" : `about ${Math.round(ratio)} times as often`;
}

export function mistakeHeadlineFor(row: MistakeRow): string | null {
  const f = row.flag;
  if (!f) return null;
  return `You ${PHRASE[row.type]} ${frequency(f.ratio)} in ${lc(f.worse)} (${one(row.perGame[f.worse]!)} per game) as in ${lc(f.better)} (${one(row.perGame[f.better]!)}).`;
}

/** Short fragment for the coach profile, e.g. "hangs material about twice as often in blitz". */
export const PROFILE_PHRASE: Record<MistakeType, string> = {
  hung_material: "hangs material",
  missed_tactic: "misses winning tactics",
  missed_mate: "misses checkmates",
  allowed_mate: "allows checkmates",
  opening: "makes opening inaccuracies",
  endgame: "slips up in endgames",
  positional: "makes positional or planning errors",
};

function openingHeadlineFor(row: OpeningCompareRow): string | null {
  const f = row.flag;
  if (!f) return null;
  const hi = row.cells[f.high]!;
  const lo = row.cells[f.low]!;
  return `As ${row.color === "w" ? "White" : "Black"} in the ${row.name} you score ${Math.round(hi.score * 100)}% in ${lc(f.high)} (${plural(hi.games, "game")}) but ${Math.round(lo.score * 100)}% in ${lc(f.low)} (${plural(lo.games, "game")}).`;
}

export function compareTimeControls(byClass: TcInsights): TimeControlComparison {
  const columns: CompareColumn[] = [];
  for (const key of TC_KEYS) {
    const ins = byClass[key];
    if (!ins || !ins.windowGames) continue;
    columns.push({
      key,
      label: TC_LABELS[key],
      games: ins.windowGames,
      accuracy: ins.avgAccuracy,
      timeTroubleShare: ins.totalMistakes ? ins.timeTroubleMistakes / ins.totalMistakes : null,
      comparable: ins.windowGames >= MIN_COLUMN_GAMES,
    });
  }
  if (columns.length < MIN_COLUMNS) return { columns, mistakes: [], mistakeHeadline: null, openings: [], openingHeadline: null };

  const comparable = columns.filter((c) => c.comparable);
  const mistakes: MistakeRow[] = (Object.keys(MISTAKE_LABELS) as MistakeType[]).map((type) => {
    const perGame: MistakeRow["perGame"] = {};
    const counts: MistakeRow["counts"] = {};
    for (const c of columns) {
      const n = byClass[c.key]!.mistakeCounts[type];
      counts[c.key] = n;
      perGame[c.key] = n / c.games;
    }
    let flag: MistakeRow["flag"] = null;
    if (comparable.length >= 2) {
      const sorted = [...comparable].sort((a, b) => perGame[b.key]! - perGame[a.key]!);
      const worse = sorted[0];
      const better = sorted[sorted.length - 1];
      const w = perGame[worse.key]!;
      const b = perGame[better.key]!;
      const ratio = b === 0 ? Infinity : w / b;
      if (counts[worse.key]! >= MIN_TYPE_MISTAKES && w > 0 && ratio >= MISTAKE_RATIO) flag = { worse: worse.key, better: better.key, ratio };
    }
    return { type, label: MISTAKE_LABELS[type], perGame, counts, flag };
  });
  const flagged = mistakes.filter((m) => m.flag).sort((a, b) => (b.perGame[b.flag!.worse]! - b.perGame[b.flag!.better]!) - (a.perGame[a.flag!.worse]! - a.perGame[a.flag!.better]!));
  const mistakeHeadline = flagged.length ? mistakeHeadlineFor(flagged[0]) : null;

  // Openings: most-played per colour across the compared windows.
  const openings: OpeningCompareRow[] = [];
  for (const color of ["w", "b"] as const) {
    const byName = new Map<string, OpeningCompareRow>();
    for (const c of columns) {
      for (const o of byClass[c.key]!.openings as OpeningStat[]) {
        if (o.color !== color || o.name === "Unknown opening") continue;
        let row = byName.get(o.name);
        if (!row) byName.set(o.name, (row = { name: o.name, color, totalGames: 0, cells: {}, flag: null }));
        row.totalGames += o.games;
        row.cells[c.key] = { games: o.games, score: o.score, lowSample: o.games < LOW_SAMPLE_GAMES };
      }
    }
    const top = [...byName.values()].sort((a, b) => b.totalGames - a.totalGames || a.name.localeCompare(b.name)).slice(0, TOP_OPENINGS);
    for (const row of top) {
      const solid = (Object.keys(row.cells) as TcKey[]).filter((k) => !row.cells[k]!.lowSample);
      if (solid.length >= 2) {
        solid.sort((a, b) => row.cells[b]!.score - row.cells[a]!.score);
        const high = solid[0];
        const low = solid[solid.length - 1];
        const gap = row.cells[high]!.score - row.cells[low]!.score;
        if (gap >= SCORE_GAP - 1e-9) row.flag = { high, low, gap };
      }
    }
    openings.push(...top);
  }
  const flaggedOpenings = openings.filter((o) => o.flag).sort((a, b) => b.flag!.gap - a.flag!.gap || b.totalGames - a.totalGames);
  const openingHeadline = flaggedOpenings.length ? openingHeadlineFor(flaggedOpenings[0]) : null;

  return { columns, mistakes, mistakeHeadline, openings, openingHeadline };
}

/** One line for the coach profile, only when a clear mistake difference exists. */
export function profileComparisonLine(cmp: TimeControlComparison): string | null {
  const flagged = cmp.mistakes.filter((m) => m.flag);
  if (!flagged.length) return null;
  const m = flagged.sort((a, b) => (b.perGame[b.flag!.worse]! - b.perGame[b.flag!.better]!) - (a.perGame[a.flag!.worse]! - a.perGame[a.flag!.better]!))[0];
  const f = m.flag!;
  return `${TC_LABELS[f.worse]} vs ${lc(f.better)}: ${PROFILE_PHRASE[m.type]} ${frequency(f.ratio)} in ${lc(f.worse)}`;
}
