/**
 * Min-height of the note area. Deleting from the editor swaps a tall textarea for a short "Add a note" button, and Undo
 * swaps it for the saved note, so the area keeps the editor's height (held at delete time) in every non-editing state:
 * "Add a note", the saved note and the "Note deleted - Undo" moment are all inside one box of the same height.
 */
export function noteAreaMinHeight(editing: boolean, heldHeight: number | null): number | undefined {
  return !editing && heldHeight ? heldHeight : undefined;
}
