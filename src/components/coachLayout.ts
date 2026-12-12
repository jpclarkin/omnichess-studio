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
export const COACH_ROOT_RESERVE = "min-[1400px]:pr-[24rem]";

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
