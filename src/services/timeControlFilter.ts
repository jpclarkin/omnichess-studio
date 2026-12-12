/**
 * Time-control selector for My Improvement: pure helpers that narrow the stored games to one
 * time control and recompute insights from only those games (each class gets its own window of
 * the most recent analyzed games). "All" is exactly the unfiltered computation. The weekly Plan
 * deliberately ignores this and always uses all games.
 */
import type { GameRecord, TimeClass } from "./gameTypes";
import { computeInsights, type Insights } from "./insights";

/** Daily and unknown time controls are grouped into "other". */
export type TcKey = "bullet" | "blitz" | "rapid" | "classical" | "other";
export type TcFilter = "all" | TcKey;

export const TC_KEYS: readonly TcKey[] = ["bullet", "blitz", "rapid", "classical", "other"];
export const TC_FILTERS: readonly TcFilter[] = ["all", ...TC_KEYS];
export const TC_LABELS: Record<TcFilter, string> = {
  all: "All", bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", classical: "Classical", other: "Other",
};

export function tcKeyOf(timeClass: TimeClass): TcKey {
  return timeClass === "bullet" || timeClass === "blitz" || timeClass === "rapid" || timeClass === "classical" ? timeClass : "other";
}

export function filterByTimeControl(games: GameRecord[], tc: TcFilter): GameRecord[] {
  // Games vs the engine appear only under "All": their clock says nothing about online time controls.
  return tc === "all" ? games : games.filter((g) => g.platform !== "local" && tcKeyOf(g.timeClass) === tc);
}

export interface TcOption {
  key: TcFilter;
  label: string;
  /** Games stored for this time control. */
  games: number;
  /** Of those, analyzed games (what the stats are based on). */
  analyzed: number;
}

/** "All" plus every time control the user has games in (in the fixed order bullet..other). */
export function timeControlOptions(games: GameRecord[]): TcOption[] {
  const total = new Map<TcKey, number>();
  const analyzed = new Map<TcKey, number>();
  for (const g of games) {
    if (g.platform === "local") continue;
    const k = tcKeyOf(g.timeClass);
    total.set(k, (total.get(k) ?? 0) + 1);
    if (g.analysis) analyzed.set(k, (analyzed.get(k) ?? 0) + 1);
  }
  const opts: TcOption[] = [{ key: "all", label: TC_LABELS.all, games: games.length, analyzed: games.filter((g) => g.analysis).length }];
  for (const k of TC_KEYS) {
    if (total.get(k)) opts.push({ key: k, label: TC_LABELS[k], games: total.get(k)!, analyzed: analyzed.get(k) ?? 0 });
  }
  return opts;
}

/** A saved selection that no longer has any games falls back to All. */
export function resolveTimeControl(saved: TcFilter, options: readonly TcOption[]): TcFilter {
  return options.some((o) => o.key === saved) ? saved : "all";
}

/** Insights for each time control that has analyzed games, each over its own window. */
export function computeInsightsByTimeControl(games: GameRecord[], window = 100): Partial<Record<TcKey, Insights>> {
  const out: Partial<Record<TcKey, Insights>> = {};
  for (const k of TC_KEYS) {
    const subset = filterByTimeControl(games, k);
    if (subset.some((g) => g.analysis)) out[k] = computeInsights(subset, window);
  }
  return out;
}

/** Screen-reader name for a time-control button, e.g. "Bullet, 34 games (34 analyzed)". */
export function tcAriaLabel(o: Pick<TcOption, "label" | "games" | "analyzed">): string {
  return `${o.label}, ${o.games} ${o.games === 1 ? "game" : "games"} (${o.analyzed} analyzed)`;
}

/** Tab badge counts: the Plan tab always covers all games, so its badges ignore the time-control selector. */
export function pickBadgeSource<T>(tab: string, all: T, selected: T): T {
  return tab === "plan" || tab === "repertoire" ? all : selected;
}
