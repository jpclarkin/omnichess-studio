/** The part of an element focus return needs; lets tests pass a plain object. */
export interface FocusTarget {
  focus(): void;
  isConnected?: boolean;
}

/**
 * Gives focus back to the element that opened a dialog. Browsers may drop focus to the page start when the focused
 * dialog unmounts, so if the target did not take focus the first time, try once more after the current task.
 * Returns false when there is nothing to focus (no opener, or it left the page).
 */
export function restoreFocus(
  target: FocusTarget | null | undefined,
  activeElement: () => unknown,
  defer: (fn: () => void) => void = (fn) => void setTimeout(fn, 0),
): boolean {
  if (!target || target.isConnected === false) return false;
  target.focus();
  if (activeElement() !== target) {
    defer(() => {
      if (target.isConnected !== false && activeElement() !== target) target.focus();
    });
  }
  return true;
}
