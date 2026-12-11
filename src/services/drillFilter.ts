import { drillsFor, type FocusArea } from "./coachPlan";
import type { Insights, MistakeExample, MistakeType } from "./insights";

export type GradeFilter = "all" | "inaccuracy" | "mistake" | "blunder" | "missed_win";

export const GRADE_FILTER_LABELS: Record<Exclude<GradeFilter, "all">, string> = {
  inaccuracy: "Inaccuracies",
  mistake: "Mistakes",
  blunder: "Blunders",
  missed_win: "Missed wins",
};

export interface DrillFilterSpec {
  grade: GradeFilter;
  /** Optional mistake-type filter. */
  type?: MistakeType;
  /** Optional focus area filter. */
  area?: FocusArea;
}

type Source = Pick<Insights, "mistakes" | "inaccuracies">;

/**
 * Counts per grade option, narrowed by the current Show selection (type / focus area).
 * `all` is the default mistake/blunder/missed-win set (no inaccuracies). With no scope these
 * are the unfiltered totals (All = the tab badge).
 */
export function gradeCounts(ins: Source, scope: Omit<DrillFilterSpec, "grade"> = {}): Record<GradeFilter, number> {
  const c: Record<GradeFilter, number> = { all: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 };
  const base = filterDrills(ins, { ...scope, grade: "all" });
  c.all = base.length;
  c.inaccuracy = filterDrills(ins, { ...scope, grade: "inaccuracy" }).length;
  for (const m of base) {
    if (m.grade === "mistake" || m.grade === "blunder" || m.grade === "missed_win") c[m.grade]++;
  }
  return c;
}

/** Counts per mistake type for the current grade selection. */
export function typeCounts(ins: Source, grade: GradeFilter): Record<MistakeType, number> {
  const c = {} as Record<MistakeType, number>;
  for (const m of filterDrills(ins, { grade })) c[m.type] = (c[m.type] ?? 0) + 1;
  return c;
}

/** Number of drills in a focus area for the current grade selection. */
export function focusCount(ins: Source, grade: GradeFilter, area: FocusArea): number {
  return filterDrills(ins, { grade, area }).length;
}

/** Pure drill filtering: grade first, then the existing type / focus filter. Order is preserved. */
export function filterDrills(ins: Source, spec: DrillFilterSpec): MistakeExample[] {
  let list: MistakeExample[];
  if (spec.grade === "all") list = ins.mistakes;
  else if (spec.grade === "inaccuracy") list = ins.inaccuracies;
  else list = ins.mistakes.filter((m) => m.grade === spec.grade);
  if (spec.type) list = list.filter((m) => m.type === spec.type);
  if (spec.area) list = drillsFor(spec.area, list);
  return list;
}
