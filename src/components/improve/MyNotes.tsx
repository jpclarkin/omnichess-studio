import { useEffect, useRef, useState } from "react";
import type { GameRecord } from "../../services/gameStore";
import { moveNotes, type MoveNote } from "../../services/moveNotes";
import { UNDO_MS } from "../useNoteUndo";
import { NotesListView } from "./NotesListView";
import type { PendingDelete } from "../../services/noteRows";

/** Your notes from Game Review: click one to open the game at that move. */
export function MyNotes({ games, onOpenGame }: { games: GameRecord[]; onOpenGame: (gameId: string, ply?: number) => void }) {
  const [notes, setNotes] = useState<MoveNote[]>(() => moveNotes.list());
  // The deleted note lives here, set synchronously on press, so the Undo row never depends on the list reload
  // (which drops the row, and the whole section when it was the last note, before the delete finishes).
  const [pending, setPending] = useState<PendingDelete | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const sync = () => setNotes(moveNotes.list());
    sync();
    const off = moveNotes.subscribe(sync);
    return () => {
      off();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const onDelete = (note: MoveNote, index: number, height: number) => {
    setPending({ note, index, height });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setPending(null), UNDO_MS);
    void moveNotes.remove(note.id);
  };
  const onUndo = () => {
    if (!pending) return;
    if (timer.current) clearTimeout(timer.current);
    const note = pending.note;
    setPending(null);
    void moveNotes.restore(note);
  };

  return (
    <NotesListView
      notes={notes}
      pending={pending}
      games={new Map(games.map((g) => [g.id, g]))}
      onOpenGame={onOpenGame}
      onDelete={onDelete}
      onUndo={onUndo}
    />
  );
}
