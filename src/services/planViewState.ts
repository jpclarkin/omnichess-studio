/** Remembers which Plan sections are expanded for the browser session. */
export interface PlanViewState {
  calendarOpen: boolean;
  /** FocusIds of expanded priority rows. */
  openFocus: string[];
}

export const PLAN_VIEW_KEY = "omnichess_plan_view_v1";
export const DEFAULT_PLAN_VIEW: PlanViewState = { calendarOpen: false, openFocus: [] };

export function parsePlanViewState(raw: string | null | undefined): PlanViewState {
  if (!raw) return { ...DEFAULT_PLAN_VIEW, openFocus: [] };
  try {
    const o = JSON.parse(raw) as { calendarOpen?: unknown; openFocus?: unknown } | null;
    const openFocus = Array.isArray(o?.openFocus) ? [...new Set(o.openFocus.filter((x): x is string => typeof x === "string"))] : [];
    return { calendarOpen: o?.calendarOpen === true, openFocus };
  } catch {
    return { ...DEFAULT_PLAN_VIEW, openFocus: [] };
  }
}

export function readPlanViewState(): PlanViewState {
  try {
    return parsePlanViewState(sessionStorage.getItem(PLAN_VIEW_KEY));
  } catch {
    return { ...DEFAULT_PLAN_VIEW, openFocus: [] };
  }
}

export function savePlanViewState(s: PlanViewState): void {
  try {
    sessionStorage.setItem(PLAN_VIEW_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: state just isn't remembered */
  }
}
