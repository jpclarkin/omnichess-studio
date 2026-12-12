import { drillsFor, type DrillProgress, type FocusArea } from "./coachPlan";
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
  /** When set, keep only drills that are due at `now` (see isDue). */
  due?: DueSpec;
}

export interface DueSpec {
  progress: Record<string, DrillProgress>;
  now: number;
}

/** A drill is due when it has never been attempted or its review time has arrived (exactly now counts). */
export function isDue(id: string, progress: Record<string, DrillProgress>, now: number): boolean {
  const p = progress[id];
  return !p || !(p.dueAt > now);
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
export function typeCounts(ins: Source, grade: GradeFilter, due?: DueSpec): Record<MistakeType, number> {
  const c = {} as Record<MistakeType, number>;
  for (const m of filterDrills(ins, { grade, due })) c[m.type] = (c[m.type] ?? 0) + 1;
  return c;
}

/** Number of drills in a focus area for the current grade selection. */
export function focusCount(ins: Source, grade: GradeFilter, area: FocusArea, due?: DueSpec): number {
  return filterDrills(ins, { grade, area, due }).length;
}

/** Pure drill filtering: grade first, then the existing type / focus filter. Order is preserved. */
export function filterDrills(ins: Source, spec: DrillFilterSpec): MistakeExample[] {
  let list: MistakeExample[];
  if (spec.grade === "all") list = ins.mistakes;
  else if (spec.grade === "inaccuracy") list = ins.inaccuracies;
  else list = ins.mistakes.filter((m) => m.grade === spec.grade);
  if (spec.type) list = list.filter((m) => m.type === spec.type);
  if (spec.area) list = drillsFor(spec.area, list);
  if (spec.due) list = list.filter((m) => isDue(m.id, spec.due!.progress, spec.due!.now));
  return list;
}

/**
 * The drills to show. In "all" view this is the list as is. In "due" view it is the due drills plus
 * the pinned one (the drill on screen), so a drill solved a moment ago does not vanish until Next.
 */
export function visibleDrills(drills: MistakeExample[], progress: Record<string, DrillProgress>, showAll: boolean, pinnedId: string | null, now: number): MistakeExample[] {
  if (showAll) return drills;
  return drills.filter((d) => d.id === pinnedId || isDue(d.id, progress, now));
}

/**
 * Id to move to when the user presses Next: the next DUE drill after `currentId` in order (wrapping).
 * The current drill is only chosen again if it is the only due one left. Null when nothing is due
 * (the caller shows the "All caught up" state). In "all" view it is a plain wrap-around advance.
 */
export function nextVisibleDrillId(drills: MistakeExample[], progress: Record<string, DrillProgress>, showAll: boolean, currentId: string | null, now: number): string | null {
  if (!drills.length) return null;
  const i = drills.findIndex((d) => d.id === currentId);
  if (showAll) return drills[(i + 1) % drills.length].id;
  for (let k = 1; k <= drills.length; k++) {
    const d = drills[(i + k + drills.length) % drills.length];
    if (isDue(d.id, progress, now)) return d.id;
  }
  return null;
}

/** Earliest future review time among the drills, or null if none has a scheduled review ahead. */
export function nextReviewAt(drills: MistakeExample[], progress: Record<string, DrillProgress>, now: number): number | null {
  let best: number | null = null;
  for (const d of drills) {
    const at = progress[d.id]?.dueAt;
    if (at !== undefined && at > now && (best === null || at < best)) best = at;
  }
  return best;
}

/** "tomorrow (Dec 12)", "in 3 days (Dec 14)", "later today". */
export function formatNextReview(dueAt: number, now: number): string {
  const ms = dueAt - now;
  const date = new Date(dueAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (ms < 3_600_000) return "within the hour";
  if (ms < 86_400_000) return `in ${Math.round(ms / 3_600_000)} h`;
  const days = Math.round(ms / 86_400_000);
  return days <= 1 ? `tomorrow (${date})` : `in ${days} days (${date})`;
}
