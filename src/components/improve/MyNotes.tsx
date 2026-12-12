import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import type { GameRecord } from "../../services/gameStore";
import { moveNotes, noteLabel, type MoveNote } from "../../services/moveNotes";
import { useNoteUndo } from "../useNoteUndo";
import { fmtDate } from "./hooks";

/** Your notes from Game Review: click one to open the game at that move. */
export function MyNotes({ games, onOpenGame }: { games: GameRecord[]; onOpenGame: (gameId: string, ply?: number) => void }) {
  const [notes, setNotes] = useState<MoveNote[]>(() => moveNotes.list());
  useEffect(() => {
    const sync = () => setNotes(moveNotes.list());
    sync();
    return moveNotes.subscribe(sync);
  }, []);
  const { deleted, remove, undo } = useNoteUndo();
  // Where the deleted row was and how tall: a placeholder of that height holds its place (and carries the Undo
  // message) so the page doesn't move on delete or undo.
  const [hole, setHole] = useState<{ index: number; height: number } | null>(null);
  if (!notes.length && !deleted) return null;
  const rows: (MoveNote | "hole")[] = [...notes];
  if (deleted && hole) rows.splice(Math.min(hole.index, rows.length), 0, "hole");
  const byId = new Map(games.map((g) => [g.id, g]));
  return (
    <section className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 mb-4" aria-label="My notes">
      <h3 className="text-sm font-bold text-white mb-2">My notes</h3>
      <ul className="divide-y divide-[#232733]">
        {rows.map((n) => {
          if (n === "hole")
            return (
              <li key="deleted-note" className="py-2 flex items-center text-xs text-slate-400" style={{ minHeight: hole!.height }} aria-live="polite">
                <span>
                  Note deleted ·{" "}
                  <button type="button" onClick={() => void undo()} className="text-sky-300 hover:text-sky-200 underline cursor-pointer">
                    Undo
                  </button>
                </span>
              </li>
            );
          const game = n.gameId ? byId.get(n.gameId) : undefined;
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
                onClick={(e) => {
                  const li = e.currentTarget.closest("li");
                  setHole({ index: notes.findIndex((x) => x.id === n.id), height: li?.offsetHeight ?? 0 });
                  void remove(n.id);
                }}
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
