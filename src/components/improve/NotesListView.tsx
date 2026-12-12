import { Trash2 } from "lucide-react";
import { noteLabel, type MoveNote } from "../../services/moveNotes";
import { fmtDate } from "./hooks";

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

type GameLite = { playerColor: "w" | "b"; white: { name: string }; black: { name: string } };

export interface NotesListViewProps {
  notes: MoveNote[];
  pending: PendingDelete | null;
  games: Map<string, GameLite>;
  onOpenGame: (gameId: string, ply?: number) => void;
  onDelete: (note: MoveNote, index: number, height: number) => void;
  onUndo: () => void;
}

/** Presentational: no IndexedDB, so tests can render it. */
export function NotesListView({ notes, pending, games, onOpenGame, onDelete, onUndo }: NotesListViewProps) {
  if (!showNotesSection(notes, pending)) return null;
  const rows = buildNoteRows(notes, pending);
  return (
    <section className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 mb-4" aria-label="My notes">
      <h3 className="text-sm font-bold text-white mb-2">My notes</h3>
      <ul className="divide-y divide-[#232733]">
        {rows.map((row, i) => {
          if (row.kind === "hole")
            return (
              <li key={`deleted-${row.pending.note.id}`} className="py-2 flex items-center text-xs text-slate-400" style={{ minHeight: row.pending.height }} aria-live="polite">
                <span>
                  Note deleted ·{" "}
                  <button type="button" onClick={onUndo} className="text-sky-300 hover:text-sky-200 underline cursor-pointer">
                    Undo
                  </button>
                </span>
              </li>
            );
          const n = row.note;
          const game = n.gameId ? games.get(n.gameId) : undefined;
          const open = n.gameId && game ? () => onOpenGame(n.gameId!, n.ply) : null;
          return (
            <li key={n.id} className="py-2 flex items-start gap-2 text-xs">
              <div className="min-w-0 flex-1">
                {open ? (
                  <button type="button" onClick={open} className="text-emerald-300 hover:underline cursor-pointer text-left">
                    {noteLabel(n, game)}
                  </button>
                ) : (
                  <span className="text-slate-300">{noteLabel(n, game)}</span>
                )}
                <span className="text-slate-500"> · {fmtDate(n.updatedAt)}</span>
                <p className="text-slate-300 whitespace-pre-wrap break-words line-clamp-3">{n.text}</p>
              </div>
              <button
                type="button"
                onClick={(e) => onDelete(n, i, e.currentTarget.closest("li")?.offsetHeight ?? 0)}
                aria-label={`Delete note on ${noteLabel(n, game)}`}
                className="p-1 text-slate-400 hover:text-rose-300 cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
