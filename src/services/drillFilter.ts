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

/** Counts per grade option. `all` is the default mistake/blunder/missed-win set (no inaccuracies). */
export function gradeCounts(ins: Source): Record<GradeFilter, number> {
  const c: Record<GradeFilter, number> = { all: ins.mistakes.length, inaccuracy: ins.inaccuracies.length, mistake: 0, blunder: 0, missed_win: 0 };
  for (const m of ins.mistakes) {
    if (m.grade === "mistake" || m.grade === "blunder" || m.grade === "missed_win") c[m.grade]++;
  }
  return c;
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
