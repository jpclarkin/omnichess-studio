import { useEffect, useRef, useState } from "react";
import { moveNotes, type MoveNote } from "../services/moveNotes";

export const UNDO_MS = 6000;

/** Delete a note with a short Undo window: `deleted` is set for ~6 seconds after `remove`. */
export function useNoteUndo() {
  const [deleted, setDeleted] = useState<MoveNote | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const remove = async (id: string) => {
    const removed = await moveNotes.remove(id);
    if (!removed) return;
    setDeleted(removed);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setDeleted(null), UNDO_MS);
  };
  const undo = async () => {
    if (!deleted) return;
    if (timer.current) clearTimeout(timer.current);
    const note = deleted;
    setDeleted(null);
    await moveNotes.restore(note);
  };
  return { deleted, remove, undo };
}
