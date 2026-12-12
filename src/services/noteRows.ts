import type { MoveNote } from "./moveNotes";

/** A note that was just deleted: kept in component state, independent of the (reloading) notes list. */
export interface PendingDelete {
  note: MoveNote;
  /** Where its row was. */
  index: number;
  /** Its row's height in px, so the placeholder holds the same space. */
  height: number;
}

export type NoteRow = { kind: "note"; note: MoveNote } | { kind: "hole"; pending: PendingDelete };

/** The list rows: live notes, with the placeholder standing where the deleted note was. Pure. */
export function buildNoteRows(notes: MoveNote[], pending: PendingDelete | null): NoteRow[] {
  const rows: NoteRow[] = [];
  let placed = false;
  for (const note of notes) {
    if (pending && note.id === pending.note.id) {
      rows.push({ kind: "hole", pending });
      placed = true;
    } else rows.push({ kind: "note", note });
  }
  if (pending && !placed) rows.splice(Math.min(pending.index, rows.length), 0, { kind: "hole", pending });
  return rows;
}

/** The section is shown while there are notes or a deleted one can still be undone. */
export const showNotesSection = (notes: MoveNote[], pending: PendingDelete | null): boolean => notes.length > 0 || !!pending;

