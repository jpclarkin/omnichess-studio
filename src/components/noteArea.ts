/** Height of the saved-note callout with one line of text (the "Add a note" button alone is ~30px shorter). */
export const NOTE_AREA_FLOOR = 58;

/**
 * Min-height of the note area. The plain states ("Add a note" button, saved note, "Note deleted - Undo") all sit in a
 * box at least NOTE_AREA_FLOOR tall from the first render, so nothing moves between them or after the first edit.
 * Deleting from the editor swaps a tall textarea for a short button, so the editor's height (held at delete time)
 * raises that floor in every non-editing state.
 */
export function noteAreaMinHeight(editing: boolean, heldHeight: number | null): number | undefined {
  return editing ? undefined : Math.max(NOTE_AREA_FLOOR, heldHeight ?? 0);
}
