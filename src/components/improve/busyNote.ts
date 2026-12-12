const IDLE_SUBTITLE = "delete the games saved for an account you no longer use";
const BUSY_SUBTITLE = "sync or analysis running: deleting waits until it finishes";
export const BUSY_TOOLTIP = "Sync or analysis is running. Deleting is available when it finishes, so a game being analyzed isn't saved back.";

/**
 * The busy state lives in the always-present header subtitle (one truncated line), never in a separate element, so
 * nothing can be inserted above the account rows when a sync starts. Pure so a test can compare both states.
 */
export function manageSubtitle(busy: boolean): { text: string; title: string } {
  return busy ? { text: BUSY_SUBTITLE, title: BUSY_TOOLTIP } : { text: IDLE_SUBTITLE, title: IDLE_SUBTITLE };
}

/** Tooltip for a disabled Delete button; undefined when it is enabled. */
export function deleteTooltip(busy: boolean): string | undefined {
  return busy ? BUSY_TOOLTIP : undefined;
}
