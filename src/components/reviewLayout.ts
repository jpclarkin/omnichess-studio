// Review layout classes kept as constants so tests can pin them (no label wraps inside a button; whole buttons wrap).

/** Action row under the selected move: wraps by whole buttons. */
export const ACTION_ROW = "flex flex-wrap items-start justify-between pt-1 gap-2 border-t border-[#232733]";
export const ACTION_GROUP = "flex flex-wrap items-start gap-1.5";
/** Added to every button in the row: the label never breaks across lines. */
export const ACTION_BTN = "whitespace-nowrap shrink-0";

/**
 * Review board column at lg and up: stays under the sticky header while the analysis panel scrolls, but only on windows
 * at least 760px tall (a taller column would be cut off; shorter windows scroll it normally). No overflow-hidden
 * ancestor may sit between it and the page scroll.
 */
export const REVIEW_BOARD_STICKY =
  "lg:[@media(min-height:760px)]:sticky lg:[@media(min-height:760px)]:top-[calc(var(--app-header-h,3.5rem)+0.75rem)] lg:self-start";

/**
 * Sized from the recorder's own width (container query), not the window's: it lives in a narrow side panel, where a
 * window breakpoint put the board in a half-width column (about 170px). Stacked, the board takes the full panel width
 * (up to 420px); board-left with the move list and controls to its right only when the panel is at least 40rem wide.
 */
export const RECORDER_LAYOUT = "grid grid-cols-1 @[40rem]:grid-cols-[minmax(320px,420px)_minmax(0,1fr)] gap-3";
export const RECORDER_BOARD = "w-full min-w-[min(100%,320px)] max-w-[420px] mx-auto @[40rem]:mx-0 [--board-size:420px]";
