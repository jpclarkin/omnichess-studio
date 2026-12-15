import { drillsFor, type DrillProgress, type FocusArea } from "./coachPlan";
import type { Insights, MistakeExample, MistakeType } from "./insights";
import type { MotifId } from "./tacticMotifs";

/** A drill answer other than the engine's best move counts when its win chance is within this of the best (0..1). One definition for My mistakes drills and Review my mistakes. */
export const DRILL_ALT_TOLERANCE = 0.03;

export type GradeFilter = "all" | "inaccuracy" | "mistake" | "blunder" | "missed_win";

export const GRADE_FILTER_LABELS: Record<Exclude<GradeFilter, "all">, string> = {
  inaccuracy: "Inaccuracies only",
  mistake: "Mistakes",
  blunder: "Blunders",
  missed_win: "Missed wins",
};

export interface DrillFilterSpec {
  grade: GradeFilter;
  /** Optional mistake-type filter. */
  type?: MistakeType;
  /** Optional tactical motif filter (primary motif). */
  motif?: MotifId;
  /** Optional focus area filter. */
  area?: FocusArea;
  /** When set, keep only drills that are due at `now` (see isDue). */
  due?: DueSpec;
  /** "Include inaccuracies" box: the `all` grade then also holds the inaccuracy list. Other grades ignore it. */
  inaccuracies?: boolean;
  /** Keep only these drill ids (a mined pattern's mistakes). */
  ids?: ReadonlySet<string>;
  /**
   * Drill ids to leave out everywhere (badge, captions, Grade / Show counts, the list): mistakes a
   * deeper re-search showed were noise. Pass nothing in the All view, where they stay visible.
   */
  hidden?: ReadonlySet<string>;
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
 * Counts per grade option, narrowed by the current Show selection (type / focus area) and the
 * Due now / All toggle (`scope.due`). `all` is mistakes + blunders + missed wins, plus the
 * inaccuracies when `scope.inaccuracies` is set, so mistake + blunder + missed_win (+ inaccuracy
 * when the box is ticked) always sums to `all`. `inaccuracy` is always the count of the
 * inaccuracy list in this scope (the "Include inaccuracies (n)" label and the "only" option).
 */
export function gradeCounts(ins: Source, scope: Omit<DrillFilterSpec, "grade"> = {}): Record<GradeFilter, number> {
  const c: Record<GradeFilter, number> = { all: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0 };
  const base = filterDrills(ins, { ...scope, grade: "all", inaccuracies: false });
  c.inaccuracy = filterDrills(ins, { ...scope, grade: "inaccuracy" }).length;
  c.all = base.length + (scope.inaccuracies ? c.inaccuracy : 0);
  for (const m of base) {
    if (m.grade === "mistake" || m.grade === "blunder" || m.grade === "missed_win") c[m.grade]++;
  }
  return c;
}

/** Counts per mistake type for the current grade selection. */
export function typeCounts(ins: Source, grade: GradeFilter, due?: DueSpec, inaccuracies = false, hidden?: ReadonlySet<string>): Record<MistakeType, number> {
  const c = {} as Record<MistakeType, number>;
  for (const m of filterDrills(ins, { grade, due, inaccuracies, hidden })) c[m.type] = (c[m.type] ?? 0) + 1;
  return c;
}

/** Counts per primary tactical motif for the current grade selection (tagged drills only). */
export function motifCounts(ins: Source, grade: GradeFilter, due?: DueSpec, inaccuracies = false, hidden?: ReadonlySet<string>): Partial<Record<MotifId, number>> {
  const c: Partial<Record<MotifId, number>> = {};
  for (const m of filterDrills(ins, { grade, due, inaccuracies, hidden })) if (m.motif) c[m.motif] = (c[m.motif] ?? 0) + 1;
  return c;
}

/** Number of drills in a focus area for the current grade selection. */
export function focusCount(ins: Source, grade: GradeFilter, area: FocusArea, due?: DueSpec, inaccuracies = false, hidden?: ReadonlySet<string>): number {
  return filterDrills(ins, { grade, area, due, inaccuracies, hidden }).length;
}

/** Pure drill filtering: grade first, then the existing type / focus filter. Order is preserved. */
export function filterDrills(ins: Source, spec: DrillFilterSpec): MistakeExample[] {
  let list: MistakeExample[];
  if (spec.grade === "all") list = spec.inaccuracies ? [...ins.mistakes, ...ins.inaccuracies] : ins.mistakes;
  else if (spec.grade === "inaccuracy") list = ins.inaccuracies;
  else list = ins.mistakes.filter((m) => m.grade === spec.grade);
  if (spec.ids) list = list.filter((m) => spec.ids!.has(m.id));
  if (spec.hidden?.size) list = list.filter((m) => !spec.hidden!.has(m.id));
  if (spec.type) list = list.filter((m) => m.type === spec.type);
  if (spec.motif) list = list.filter((m) => m.motif === spec.motif);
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

const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** One format everywhere: "today at 5 PM", "tomorrow (Dec 12)", "in 3 days (Dec 14)". */
export function formatNextReview(dueAt: number, now: number, attempted = true): string {
  const date = new Date(dueAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const days = Math.round((startOfDay(dueAt) - startOfDay(now)) / 86_400_000);
  if (days <= 0) {
    if (attempted && dueAt - now >= 0 && dueAt - now < 3_600_000) return "within the hour";
    const time = new Date(dueAt).toLocaleTimeString("en-US", { hour: "numeric", minute: dueAt % 3_600_000 === 0 ? undefined : "2-digit" });
    return `today at ${time}`;
  }
  return days === 1 ? `tomorrow (${date})` : `in ${days} days (${date})`;
}

/**
 * Number for the "N positions" caption. In Due now view it counts due drills only, so it agrees
 * with the toggle and badge even while the just-attempted (pinned) drill stays on screen.
 * In All view it is the full list.
 */
export function captionCount(drills: MistakeExample[], progress: Record<string, DrillProgress>, showAll: boolean, now: number): number {
  return showAll ? drills.length : drills.filter((d) => isDue(d.id, progress, now)).length;
}

/** Drills due now under `spec` (any `due` in it is replaced). Hidden-aware when `spec.hidden` is set. One definition for badge, toggle and caption. */
export function dueNowCount(ins: Source, spec: Omit<DrillFilterSpec, "due">, progress: Record<string, DrillProgress>, now: number): number {
  return filterDrills(ins, { ...spec, due: { progress, now } }).length;
}

/**
 * Tab badge numbers: all mistakes (inaccuracies not included) minus those the deeper re-search cleared, and how many
 * of those are due. Same function as the Due now toggle, so with the default filters the two cannot disagree.
 */
export function badgeCounts(mistakes: MistakeExample[], hidden: ReadonlySet<string> | undefined, progress: Record<string, DrillProgress>, now: number): { due: number; total: number } {
  const src: Source = { mistakes, inaccuracies: [] };
  const spec = { grade: "all" as const, hidden };
  return { due: dueNowCount(src, spec, progress, now), total: filterDrills(src, spec).length };
}

/** "Practise these (23 due of 25)": the drills you will see (due, re-check-aware), then the total when it is larger. */
export function practiseLabel(due: number, total: number): string {
  return `Practise these (${due} due${due < total ? ` of ${total}` : ""})`;
}
