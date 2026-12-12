// Shared layout + behaviour helpers for the docked AI Coach panel. Class strings are full literals so Tailwind sees them.
// The sticky header publishes its measured height as --app-header-h on <html> (see Navbar); the panel starts below it
// so it never covers the header's AI Coach toggle. 3.5rem is only the pre-measurement fallback.
// >= lg (1024px): 24rem right-side panel, fixed, from the header's bottom edge to the viewport bottom (overlays the page).
// >= 1400px: the content below the header also reserves the same width (docked), leaving >= ~1016px for the main content.
// Between lg and 1400px the panel only overlays, so Review/boards keep their full width instead of being squeezed.
// Narrow (< lg): bottom sheet (88dvh, never taller than the space under the header) that overlays the page.
export const COACH_HEADER_VAR = "--app-header-h";
export const COACH_DRAWER_ID = "ai-coach-drawer";
export const COACH_TOGGLE_ID = "ai-coach-toggle";
export const COACH_PANEL_POSITION =
  "fixed z-50 inset-x-0 bottom-0 h-[88dvh] max-h-[calc(100dvh-var(--app-header-h,3.5rem))] border-t lg:inset-x-auto lg:right-0 lg:top-[var(--app-header-h,3.5rem)] lg:h-auto lg:max-h-none lg:w-[24rem] lg:border-t-0 lg:border-l";
// The docked drawer takes 24rem of the page width; --page-w tells width-based sizing (the Review board) about it.
export const COACH_ROOT_RESERVE = "min-[1400px]:pr-[24rem] min-[1400px]:[--page-w:calc(100vw_-_24rem)]";

export interface CoachKeyInfo {
  key: string;
  defaultPrevented: boolean;
  /** IME composition in progress: Esc belongs to the IME. */
  isComposing?: boolean;
  /** A modal dialog is open somewhere on the page. */
  dialogOpen: boolean;
}

/** Esc inside the coach panel closes it, unless something else already handled it or a dialog is open. */
export function shouldCloseCoachOnKey(e: CoachKeyInfo): boolean {
  return e.key === "Escape" && !e.defaultPrevented && !e.isComposing && !e.dialogOpen;
}

export function isModalDialogOpen(doc: Document = document): boolean {
  return doc.querySelector('[aria-modal="true"]') !== null;
}

// Game Review at 1024-1399px: the overlay drawer would cover the whole Review panel, so the coach docks as a tab inside it.
export const COACH_TAB_MIN_WIDTH = 1024;
export const COACH_TAB_MAX_WIDTH = 1399;
export const REVIEW_TAB_ENGINE_ID = "review-tab-engine";
export const REVIEW_TAB_COACH_ID = "review-tab-coach";
export const REVIEW_PANEL_ENGINE_ID = "review-panel-engine";

export type CoachPlacement = "drawer" | "tab";

/** 'tab' only in Game Review ('analysis') at 1024-1399px; everywhere else the drawer (docked >= 1400, bottom sheet < 1024). */
export function coachPlacement(width: number, mode: string): CoachPlacement {
  return mode === "analysis" && width >= COACH_TAB_MIN_WIDTH && width <= COACH_TAB_MAX_WIDTH ? "tab" : "drawer";
}

export type ReviewTab = "engine" | "coach";

export interface CoachView {
  placement: CoachPlacement;
  /** The ONE "coach is open" flag, independent of placement. */
  open: boolean;
  /** Tab shown in the Review panel when placement is 'tab': Coach exactly when the coach is open. */
  tab: ReviewTab;
}

/** Everything the UI needs from the single open flag + viewport: crossing 1024/1400 changes placement, never `open`. */
export function resolveCoachView(width: number, mode: string, open: boolean): CoachView {
  return { placement: coachPlacement(width, mode), open, tab: open ? "coach" : "engine" };
}

/** Choosing a Review tab sets the open flag: Coach tab = open, Engine tab = closed. */
export function openAfterTabChange(tab: ReviewTab): boolean {
  return tab === "coach";
}
const REVIEW_TABS: ReviewTab[] = ["engine", "coach"];

/** Which tab an arrow/Home/End key moves to inside the tablist, or null to leave the key alone. */
export function reviewTabKeyTarget(key: string, current: ReviewTab): ReviewTab | null {
  const i = REVIEW_TABS.indexOf(current);
  if (key === "ArrowLeft" || key === "ArrowUp") return REVIEW_TABS[(i + REVIEW_TABS.length - 1) % REVIEW_TABS.length];
  if (key === "ArrowRight" || key === "ArrowDown") return REVIEW_TABS[(i + 1) % REVIEW_TABS.length];
  if (key === "Home") return REVIEW_TABS[0];
  if (key === "End") return REVIEW_TABS[REVIEW_TABS.length - 1];
  return null;
}

const REVIEW_TAB_STORAGE_KEY = "omnichess_review_tab";

/** Defensive parse of the remembered tab: anything unexpected means the Engine tab. */
export function parseReviewTab(raw: unknown): ReviewTab {
  return raw === "coach" ? "coach" : "engine";
}

export function loadReviewTab(): ReviewTab {
  try {
    return parseReviewTab(window.sessionStorage.getItem(REVIEW_TAB_STORAGE_KEY));
  } catch {
    return "engine";
  }
}

export function saveReviewTab(tab: ReviewTab): void {
  try {
    window.sessionStorage.setItem(REVIEW_TAB_STORAGE_KEY, tab);
  } catch {
    /* storage unavailable: the tab just isn't remembered */
  }
}
