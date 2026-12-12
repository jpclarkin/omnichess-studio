/** Remembers the Plan tab's view choices for the browser session. */
export interface PlanViewState {
  calendarOpen: boolean;
  /** Selected weekday index (0 = Monday); null = default to today. */
  selectedDay: number | null;
  /** FocusId of the open lesson panel, if any. */
  openLesson: string | null;
}

export const PLAN_VIEW_KEY = "omnichess_plan_view_v2";
export const DEFAULT_PLAN_VIEW: PlanViewState = { calendarOpen: true, selectedDay: null, openLesson: null };

export function parsePlanViewState(raw: string | null | undefined): PlanViewState {
  if (!raw) return { ...DEFAULT_PLAN_VIEW };
  try {
    const o = JSON.parse(raw) as { calendarOpen?: unknown; selectedDay?: unknown; openLesson?: unknown } | null;
    const d = o?.selectedDay;
    return {
      calendarOpen: o?.calendarOpen === false ? false : true,
      selectedDay: typeof d === "number" && Number.isInteger(d) && d >= 0 && d <= 6 ? d : null,
      openLesson: typeof o?.openLesson === "string" && o.openLesson ? o.openLesson : null,
    };
  } catch {
    return { ...DEFAULT_PLAN_VIEW };
  }
}

export function readPlanViewState(): PlanViewState {
  try {
    return parsePlanViewState(sessionStorage.getItem(PLAN_VIEW_KEY));
  } catch {
    return { ...DEFAULT_PLAN_VIEW };
  }
}

export function savePlanViewState(s: PlanViewState): void {
  try {
    sessionStorage.setItem(PLAN_VIEW_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: state just isn't remembered */
  }
}
