// Shared layout classes for the docked AI Coach panel. Kept as full literal strings so Tailwind can see them.
// Wide (>= lg, 1024px): panel docked on the right, 24rem wide, full height; the app root reserves the same width.
// Narrow: bottom sheet of 42vh; the app root reserves the same height so the board stays visible above it.
export const COACH_PANEL_POSITION =
  "fixed z-50 inset-x-0 bottom-0 h-[42vh] border-t lg:inset-x-auto lg:right-0 lg:top-0 lg:h-auto lg:w-[24rem] lg:border-t-0 lg:border-l";
export const COACH_ROOT_RESERVE = "pb-[42vh] lg:pb-0 lg:pr-[24rem]";
