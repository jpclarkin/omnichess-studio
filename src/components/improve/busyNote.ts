const BUSY_NOTE = "Sync or analysis is running. Deleting waits until it finishes.";
const BUSY_NOTE_FULL = "Sync or analysis is running. Deleting is available when it finishes, so a game being analyzed isn't saved back.";

/**
 * The busy note's slot. It is ALWAYS rendered with the same tag, classes and height (h-4 + the column's gap = 24px
 * either way); only the text and the tooltip change, so the account rows below never move when a sync starts or ends.
 * Pure so a test can compare both states.
 */
export function busyNoteSlot(busy: boolean): { className: string; ariaLive: "polite"; title: string | undefined; text: string } {
  return {
    className: "text-xs leading-4 text-amber-300 h-4 shrink-0 overflow-hidden whitespace-nowrap text-ellipsis",
    ariaLive: "polite",
    title: busy ? BUSY_NOTE_FULL : undefined,
    // A non-breaking space keeps a line box when idle.
    text: busy ? BUSY_NOTE : "\u00A0",
  };
}
