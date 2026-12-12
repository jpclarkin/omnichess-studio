import { useEffect, useRef, useState } from "react";
import { NotebookPen, Pencil, Trash2 } from "lucide-react";
import { useNoteUndo } from "./useNoteUndo";
import { MAX_NOTE_CHARS, moveNotes, noteKey, type MoveNote, type NoteTarget } from "../services/moveNotes";

/**
 * Min-height of the note area. Deleting from the editor swaps a tall textarea for a short "Add a note" button, and Undo
 * swaps it for the saved note, so the area keeps the editor's height (held at delete time) in every non-editing state:
 * "Add a note", the saved note and the "Note deleted - Undo" moment are all inside one box of the same height.
 */
export function noteAreaMinHeight(editing: boolean, heldHeight: number | null): number | undefined {
  return !editing && heldHeight ? heldHeight : undefined;
}

interface Props {
  target: NoteTarget;
  /** Callout heading shown above a saved note (drills: "Your note from the review"). */
  heading?: string;
  /** Make the "Add a note" button stand out (the user's own mistakes). */
  prominent?: boolean;
}

/**
 * A short note attached to one position. Saved text with an Edit button, or an "Add a note" button that
 * opens an inline textarea. Saves on blur and on Save; "Saved" has reserved space so nothing shifts.
 * Render it with `key={noteKey(target)}` so state resets when the position changes.
 */
export function MoveNoteControl({ target, heading, prominent }: Props) {
  const id = noteKey(target);
  const [note, setNote] = useState<MoveNote | undefined>(() => moveNotes.peek(id));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saved, setSaved] = useState(false);
  const { deleted, remove, undo } = useNoteUndo();
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sync = () => setNote(moveNotes.peek(id));
    sync();
    const off = moveNotes.subscribe(sync);
    return () => {
      off();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [id]);

  const flash = () => {
    setSaved(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), 1800);
  };

  const save = async (close: boolean) => {
    const text = draft.trim();
    if (text === (note?.text ?? "")) {
      if (close) setEditing(false);
      return;
    }
    await moveNotes.put(target, text);
    flash();
    if (close) setEditing(false);
  };

  const btn =
    "px-2.5 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400";
  const quiet = `${btn} bg-[#1f2432] hover:bg-slate-700 text-slate-300 hover:text-white border-[#2f3647]`;
  const strong = `${btn} bg-amber-950/40 hover:bg-amber-900/50 text-amber-200 border-amber-700/50`;

  return (
    <div ref={box} className="text-xs" data-testid="move-note">
      <div ref={area} style={{ minHeight: noteAreaMinHeight(editing, held) }}>
      {editing ? (
        <div className="flex flex-col gap-1.5">
          <label className="sr-only" htmlFor={`note-${id}`}>
            Note on this move
          </label>
          <textarea
            id={`note-${id}`}
            autoFocus
            value={draft}
            maxLength={MAX_NOTE_CHARS}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => {
              if (box.current?.contains(e.relatedTarget as Node | null)) return; // moving to Save/Delete
              void save(false);
            }}
            placeholder="What would you play differently, and why?"
            className="w-full bg-[#0f1118] border border-[#2b3142] rounded-lg px-2.5 py-2 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
          />
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void save(true)} className={`${btn} bg-emerald-700 hover:bg-emerald-600 text-white border-emerald-600`}>
              Save
            </button>
            {note && (
              <button
                type="button"
                onClick={() => {
                  setHeld(area.current?.offsetHeight ?? null);
                  void remove(id);
                  setEditing(false);
                }}
                className={quiet}
              >
                <Trash2 className="w-3 h-3" /> Delete
              </button>
            )}
            <button type="button" onClick={() => setEditing(false)} className={quiet}>
              Cancel
            </button>
            <span className="ml-auto text-[10px] text-slate-500">
              {draft.length}/{MAX_NOTE_CHARS}
            </span>
          </div>
        </div>
      ) : note ? (
        <div className="rounded-lg border border-amber-700/40 bg-amber-950/20 p-2.5 flex flex-col gap-1">
          {heading && <div className="text-[11px] uppercase tracking-wider text-amber-300 font-semibold">{heading}</div>}
          <p className="text-slate-200 whitespace-pre-wrap break-words">{note.text}</p>
          <div>
            <button
              type="button"
              onClick={() => {
                setDraft(note.text);
                setEditing(true);
              }}
              className={quiet}
            >
              <Pencil className="w-3 h-3" /> Edit note
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft("");
            setEditing(true);
          }}
          className={prominent ? strong : quiet}
        >
          <NotebookPen className="w-3.5 h-3.5" /> Add a note
        </button>
      )}
      </div>
      <div className="h-4 text-[10px] text-slate-500 mt-0.5" aria-live="polite">
        {deleted ? (
          <>
            Note deleted ·{" "}
            <button type="button" onClick={() => void undo()} className="text-sky-300 hover:text-sky-200 underline cursor-pointer">
              Undo
            </button>
          </>
        ) : saved ? "Saved" : ""}
      </div>
    </div>
  );
}
