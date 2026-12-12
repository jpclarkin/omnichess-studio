import { MISTAKE_LABELS, type MistakeType } from "./insights";
import type { FocusId } from "./coachPlan";
import type { GradeFilter } from "./drillFilter";
import { isMotifId, type MotifId } from "./tacticMotifs";
import { TC_FILTERS, type TcFilter } from "./timeControlFilter";

export type ImproveTab = "plan" | "drills" | "insights" | "games" | "repertoire";
export type ShowFilter = { kind: "focus"; id: FocusId } | { kind: "type"; id: MistakeType } | { kind: "pattern"; id: string } | { kind: "motif"; id: MotifId } | { kind: "all" };

export interface ImproveState {
  tab: ImproveTab;
  filter: ShowFilter;
  grade: GradeFilter;
  /** Time-control selector (My mistakes / Insights / Games). The Plan always covers all games. */
  timeControl: TcFilter;
  /** My mistakes: false = only drills that are due (default), true = every drill. */
  showAll: boolean;
  /** My mistakes: "Include inaccuracies" box (default off). */
  inaccuracies: boolean;
  /** My mistakes: the Filters disclosure is open (default closed; opened by a jump that set a filter). */
  filtersOpen: boolean;
}

export const IMPROVE_STATE_KEY = "omnichess_improve_state_v1";

const TABS: readonly ImproveTab[] = ["plan", "drills", "insights", "games", "repertoire"];
const GRADES: readonly GradeFilter[] = ["all", "inaccuracy", "mistake", "blunder", "missed_win"];

export const DEFAULT_IMPROVE_STATE: ImproveState = { tab: "plan", filter: { kind: "all" }, grade: "all", timeControl: "all", showAll: false, inaccuracies: false, filtersOpen: false };

/** Parse a saved value defensively; anything unrecognised falls back to defaults. */
export function parseImproveState(raw: string | null | undefined): ImproveState {
  if (!raw) return DEFAULT_IMPROVE_STATE;
  try {
    const o = JSON.parse(raw) as Partial<ImproveState> | null;
    const tab = TABS.includes(o?.tab as ImproveTab) ? (o!.tab as ImproveTab) : "plan";
    const grade = GRADES.includes(o?.grade as GradeFilter) ? (o!.grade as GradeFilter) : "all";
    const f = o?.filter as { kind?: string; id?: unknown } | undefined;
    let filter: ShowFilter = { kind: "all" };
    if (f && (f.kind === "focus" || f.kind === "type" || f.kind === "pattern") && typeof f.id === "string") filter = { kind: f.kind, id: f.id } as ShowFilter;
    if (f && f.kind === "motif" && isMotifId(f.id)) filter = { kind: "motif", id: f.id };
    const timeControl = TC_FILTERS.includes(o?.timeControl as TcFilter) ? (o!.timeControl as TcFilter) : "all";
    return { tab, filter, grade, timeControl, showAll: o?.showAll === true, inaccuracies: o?.inaccuracies === true, filtersOpen: o?.filtersOpen === true };
  } catch {
    return DEFAULT_IMPROVE_STATE;
  }
}

/**
 * The Show filter to actually apply: a saved focus id / mistake type that no longer exists
 * (plan rebuilt, no such mistakes any more) falls back to All.
 */
export function resolveShowFilter(
  filter: ShowFilter,
  focusIds: readonly string[],
  typeCounts: Partial<Record<MistakeType, number>>,
  patternIds: readonly string[] = [],
  motifCounts: Partial<Record<MotifId, number>> = {},
): ShowFilter {
  if (filter.kind === "pattern") return patternIds.includes(filter.id) ? filter : { kind: "all" };
  if (filter.kind === "motif") return isMotifId(filter.id) && motifCounts[filter.id] ? filter : { kind: "all" };
  if (filter.kind === "focus") return focusIds.includes(filter.id) ? filter : { kind: "all" };
  if (filter.kind === "type") return filter.id in MISTAKE_LABELS && typeCounts[filter.id] ? filter : { kind: "all" };
  return filter;
}

let current: ImproveState | null = null;

/** Last state this browser session (module memory, backed by sessionStorage). */
export function readImproveState(): ImproveState {
  if (current) return current;
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(IMPROVE_STATE_KEY);
  } catch {
    /* storage unavailable */
  }
  current = parseImproveState(raw);
  return current;
}

export function saveImproveState(s: ImproveState): void {
  current = s;
  try {
    sessionStorage.setItem(IMPROVE_STATE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

/** How many My mistakes filters differ from their defaults (Show, Grade, Include inaccuracies, All instead of Due now). */
export function activeFilterCount(s: Pick<ImproveState, "filter" | "grade" | "inaccuracies" | "showAll">): number {
  return (s.filter.kind !== "all" ? 1 : 0) + (s.grade !== "all" ? 1 : 0) + (s.inaccuracies ? 1 : 0) + (s.showAll ? 1 : 0);
}
