// Shared layout classes for the docked AI Coach panel. Kept as full literal strings so Tailwind can see them.
// >= lg (1024px): panel is a 24rem full-height right-side panel (fixed, shadowed, overlays the page).
// >= 1400px: the app root also reserves the same width (docked), leaving >= ~1016px for the main content.
// Between lg and 1400px the panel only overlays, so Review/boards keep their full width instead of being squeezed.
// Narrow (< lg): near-full-height bottom sheet (88dvh) that overlays the page; the root reserves nothing.
export const COACH_PANEL_POSITION =
  "fixed z-50 inset-x-0 bottom-0 h-[88dvh] max-h-[88dvh] border-t lg:inset-x-auto lg:right-0 lg:top-0 lg:h-auto lg:max-h-none lg:w-[24rem] lg:border-t-0 lg:border-l";
export const COACH_ROOT_RESERVE = "min-[1400px]:pr-[24rem]";
