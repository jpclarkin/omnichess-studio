// Shared layout classes for the docked AI Coach panel. Kept as full literal strings so Tailwind can see them.
// Wide (>= lg, 1024px): panel docked on the right, 24rem wide, full height; the app root reserves the same width.
// Narrow: near-full-height bottom sheet (88dvh) that overlays the page; the root reserves nothing so the sheet is not squeezed.
export const COACH_PANEL_POSITION =
  "fixed z-50 inset-x-0 bottom-0 h-[88dvh] max-h-[88dvh] border-t lg:inset-x-auto lg:right-0 lg:top-0 lg:h-auto lg:max-h-none lg:w-[24rem] lg:border-t-0 lg:border-l";
export const COACH_ROOT_RESERVE = "lg:pr-[24rem]";
