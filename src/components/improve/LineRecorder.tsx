import React, { useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { CircleDot, ChevronDown, ChevronRight, Pencil, Trash2, X } from "lucide-react";
import { Chessboard } from "../Chessboard";
import { RECORDER_LAYOUT, RECORDER_BOARD } from "../reviewLayout";
import type { BoardTheme } from "../../types/chess";
import { parseRepertoire, type RepertoireColor } from "../../services/repertoire";
import {
  appendChapter,
  chapterText,
  countMoves,
  createTree,
  deleteFromHere,
  endOfLine,
  fenAt,
  fromPgn,
  isValidFen,
  lastMoveAt,
  listChapters,
  defaultLineName,
  nodeAt,
  sansAlong,
  pathNext,
  pathPrev,
  playMove,
  promoteVariation,
  removeChapter,
  replaceChapter,
  samePath,
  setComment,
  toPgn,
  undoLast,
  type Path,
  type RecTree,
} from "../../services/lineRecorder";
import { detectOpening } from "../../data/openings";
import { useEcoTableReady } from "../../data/useEcoTableReady";
import { useOpenRequest } from "./useOpenRequest";
import { displayBlocks } from "../../services/lineRecorderView";
import { clearOpenRecorder, loadCourse, peekOpenRecorder, saveCourse } from "../../services/lineRecorderPrefs";

const colourName = (c: RepertoireColor) => (c === "w" ? "White" : "Black");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const btn =
  "px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#222736] hover:bg-[#2c3245] disabled:opacity-30 text-slate-200 border border-[#333a4d] transition cursor-pointer";
const field =
  "w-full bg-[#0d0f17] text-slate-200 text-xs p-2 rounded-lg border border-[#2e3444] focus:outline-none focus:border-violet-500";

interface Props {
  colour: RepertoireColor;
  onColourChange?: (c: RepertoireColor) => void;
  /** The repertoire text currently stored for `colour`. */
  saved: string;
  /** Store the new text for a colour (also triggers cloud sync in the host). Returns an error message or null. */
  onSave: (colour: RepertoireColor, newText: string) => string | null;
  theme?: BoardTheme;
}

export const LineRecorder: React.FC<Props> = ({ colour, onColourChange, saved, onSave, theme = "emerald" }) => {
  const [tree, setTree] = useState<RecTree>(() => createTree());
  const [path, setPath] = useState<Path>([]);
  const [course, setCourse] = useState(() => loadCourse());
  const [lineName, setLineName] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);
  const [dupOf, setDupOf] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [fenDraft, setFenDraft] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  const game = useMemo(() => new Chess(fenAt(tree, path)), [tree, path]);
  const lastMove = useMemo(() => lastMoveAt(tree, path), [tree, path]);
  const blocks = useMemo(() => displayBlocks(tree), [tree]);
  const plies = countMoves(tree);
  const chapters = useMemo(() => listChapters(saved), [saved]);
  const node = nodeAt(tree, path);
  const ecoReady = useEcoTableReady();
  const openingName = useMemo(() => (ecoReady ? (detectOpening(sansAlong(tree, endOfLine(tree, []))) ?? null)?.name ?? null : null), [tree, ecoReady]);
  const defaultName = useMemo(() => defaultLineName(tree, openingName), [tree, openingName]);

  const setCourseAndRemember = (v: string) => {
    setCourse(v);
    saveCourse(v);
  };
  const reset = () => {
    setTree(createTree());
    setPath([]);
    setEditing(null);
    setDupOf(null);
    setLineName("");
  };

  const handleMove = (m: { from: string; to: string; promotion?: string }) => {
    const r = playMove(tree, path, m);
    if (r.error) return;
    setTree(r.tree);
    setPath(r.path);
    setMessage(null);
    setDupOf(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowLeft") setPath(pathPrev(path));
    else if (e.key === "ArrowRight") setPath(pathNext(tree, path));
    else if (e.key === "Home") setPath([]);
    else if (e.key === "End") setPath(endOfLine(tree, path));
    else return;
    e.preventDefault();
  };

  const save = (opts: { next: boolean; allowDuplicate?: boolean }) => {
    const pgn = toPgn(tree, { event: lineName.trim() || defaultName || "Recorded line", colour, course });
    const before = parseRepertoire(saved, colour);
    const r = editing !== null && chapters[editing] ? replaceChapter(saved, editing, pgn) : appendChapter(saved, pgn, { allowDuplicate: opts.allowDuplicate });
    if (r.error) return setMessage({ kind: "error", text: r.error });
    if (r.duplicate !== null && r.text === saved) {
      setDupOf(r.duplicate);
      return setMessage({ kind: "warn", text: `This line is already saved as "${chapters[r.duplicate]?.event ?? "a chapter"}".` });
    }
    const err = onSave(colour, r.text);
    if (err) return setMessage({ kind: "error", text: err });
    const after = parseRepertoire(r.text, colour);
    setMessage({ kind: "ok", text: `Saved: ${plural(plies, "move")} added, ${plural(Math.max(0, after.positions - before.positions), "new position")}.` });
    setDupOf(null);
    if (opts.next) {
      const keepName = lineName;
      reset();
      setLineName(keepName);
    } else if (editing === null) {
      // Keep recording into the chapter just saved: the next save updates it instead of adding a copy.
      setEditing(listChapters(r.text).length - 1);
    }
  };

  const edit = (index: number) => {
    const text = chapterText(saved, index);
    if (text === null) return;
    const g = fromPgn(text);
    setTree(g.tree);
    setPath([]);
    setEditing(index);
    setLineName(g.event);
    if (g.course) setCourseAndRemember(g.course);
    setDupOf(null);
    setMessage(g.errors.length ? { kind: "warn", text: `Some moves could not be read and were left out: ${g.errors[0]}` } : null);
    rootRef.current?.scrollIntoView?.({ block: "nearest" });
  };

  const del = (index: number) => {
    const r = removeChapter(saved, index);
    setConfirmDelete(null);
    if (r.error) return setMessage({ kind: "error", text: r.error });
    const err = onSave(colour, r.text);
    if (err) return setMessage({ kind: "error", text: err });
    if (editing === index) reset();
    else if (editing !== null && editing > index) setEditing(editing - 1);
    setMessage({ kind: "ok", text: "Chapter deleted." });
  };

  const applyFen = () => {
    const f = fenDraft.trim();
    if (!isValidFen(f)) return setMessage({ kind: "error", text: "That FEN could not be read." });
    setTree(createTree(f));
    setPath([]);
    setMessage(null);
  };

  const canSave = plies >= 2;
  return (
    <div ref={rootRef} onKeyDown={onKeyDown} className="@container flex flex-col gap-3" aria-label="Record a line">
      <p className="text-[10px] text-slate-500 leading-relaxed">
        Play the line from your course on the board. Only these moves are saved to your {colourName(colour)} repertoire, never your own games.
      </p>
      <div className="flex gap-1" role="group" aria-label="Repertoire colour">
        {(["w", "b"] as const).map((c) => (
          <button
            key={c}
            onClick={() => onColourChange?.(c)}
            aria-pressed={colour === c}
            disabled={!onColourChange && colour !== c}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition cursor-pointer ${
              colour === c ? "bg-[#202534] text-white border-[#2f3648]" : "text-slate-400 border-transparent hover:text-white"
            }`}
          >
            {colourName(c)} repertoire
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[10px] text-slate-400">
          Course / source
          <span className="relative">
            <input value={course} onChange={(e) => setCourseAndRemember(e.target.value)} maxLength={120} placeholder="e.g. Chessable: Caro-Kann in 2 hours" className={`${field} w-full pr-7`} />
            {course && (
              <button
                type="button"
                onClick={() => setCourseAndRemember("")}
                aria-label="Clear course"
                title="Clear course"
                className="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </span>
        </label>
        <label className="flex flex-col gap-1 text-[10px] text-slate-400">
          Line name
          <input value={lineName} onChange={(e) => setLineName(e.target.value)} maxLength={120} placeholder={defaultName || "e.g. Caro-Kann Advance: 3...c5 line"} className={field} />
        </label>
      </div>

      <div className={RECORDER_LAYOUT}>
        <div className={RECORDER_BOARD}>
          <Chessboard game={game} onMove={handleMove} isFlipped={colour === "b"} theme={theme} lastMove={lastMove} />
        </div>

        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex flex-wrap gap-1.5">
            <button className={btn} disabled={plies === 0} onClick={() => { const r = undoLast(tree, path); setTree(r.tree); setPath(r.path); }}>
              Undo last move
            </button>
            <button className={btn} disabled={!path.length} onClick={() => { const r = deleteFromHere(tree, path); setTree(r.tree); setPath(r.path); }}>
              Delete from here
            </button>
            <button className={btn} disabled={!path.length || path[path.length - 1] === 0} onClick={() => { const r = promoteVariation(tree, path); setTree(r.tree); setPath(r.path); }}>
              Make main line
            </button>
            <button className={btn} disabled={plies === 0 && editing === null} onClick={reset}>
              Start again
            </button>
          </div>

          <div
            className="h-40 overflow-y-auto bg-[#0d0f17] border border-[#232733] rounded-lg p-2 text-xs font-mono"
            role="group"
            aria-label="Recorded moves. Use left and right arrow keys to move through them."
            tabIndex={0}
          >
            {blocks.length === 0 && <p className="text-slate-500 font-sans">Make the first move on the board.</p>}
            {blocks.map((b, bi) => (
              <div key={bi} style={{ paddingLeft: b.depth * 14 }} className={`flex flex-wrap gap-x-1 ${b.depth ? "text-slate-400 border-l border-[#2e3444] ml-1" : "text-slate-200"}`}>
                {b.moves.map((m) => (
                  <span key={m.path.join(".")} className="inline-flex items-baseline gap-0.5">
                    {m.label && <span className="text-slate-500">{m.label}</span>}
                    <button
                      onClick={() => setPath(m.path)}
                      aria-current={samePath(m.path, path) ? "true" : undefined}
                      className={`px-1 rounded cursor-pointer ${samePath(m.path, path) ? "bg-violet-700 text-white" : "hover:bg-[#222736]"}`}
                    >
                      {m.san}
                    </button>
                    {m.comment && <span className="text-slate-500 italic font-sans" title={m.comment}>*</span>}
                  </span>
                ))}
              </div>
            ))}
          </div>

          <label className="flex flex-col gap-1 text-[10px] text-slate-400">
            Add a comment (optional, for the selected move)
            <input
              value={node?.comment ?? ""}
              disabled={!node}
              onChange={(e) => setTree(setComment(tree, path, e.target.value))}
              maxLength={300}
              className={`${field} disabled:opacity-40`}
            />
          </label>
        </div>
      </div>

      <details className="text-[11px] text-slate-400">
        <summary className="cursor-pointer select-none">Start from FEN (optional)</summary>
        <div className="flex gap-2 mt-1.5">
          <input value={fenDraft} onChange={(e) => setFenDraft(e.target.value)} aria-label="FEN" placeholder="Paste a FEN" className={`${field} font-mono`} />
          <button className={btn} disabled={plies > 0 || !fenDraft.trim()} onClick={applyFen} title={plies > 0 ? "Start again first" : undefined}>
            Use
          </button>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => save({ next: false })}
          disabled={!canSave}
          className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-30 text-white transition cursor-pointer"
        >
          {editing !== null ? "Update saved line" : "Save line to my repertoire"}
        </button>
        <button className={btn} disabled={!canSave} onClick={() => save({ next: true })}>
          Save and start next line
        </button>
        {dupOf !== null && (
          <button className={btn} onClick={() => save({ next: false, allowDuplicate: true })}>
            Save anyway
          </button>
        )}
      </div>
      {/* Reserved line so status text never shifts the layout. */}
      <div role="status" aria-live="polite" className="min-h-8">
        {message && (
          <p className={`text-[11px] ${message.kind === "ok" ? "text-emerald-300" : message.kind === "warn" ? "text-amber-300" : "text-rose-400"}`}>{message.text}</p>
        )}
      </div>

      <div>
        <h4 className="text-[11px] font-semibold text-slate-300 mb-1">Saved chapters ({chapters.length})</h4>
        {chapters.length === 0 ? (
          <p className="text-[10px] text-slate-500">Nothing saved for {colourName(colour)} yet.</p>
        ) : (
          <ul className="flex flex-col gap-1 max-h-48 overflow-y-auto">
            {chapters.map((c) => (
              <li key={c.index} className={`flex items-center gap-2 text-[11px] bg-[#0d0f17] border rounded-lg px-2 py-1 ${editing === c.index ? "border-violet-500" : "border-[#232733]"}`}>
                <span className="min-w-0 flex-1 truncate text-slate-200" title={c.event}>
                  {c.event}
                  {c.course && <span className="text-slate-500"> · {c.course}</span>}
                </span>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">
                  {plural(c.moves, "move")} · {plural(c.lines, "line")}
                </span>
                {confirmDelete === c.index ? (
                  <span className="flex items-center gap-1 shrink-0">
                    <button className="text-rose-300 underline cursor-pointer" onClick={() => del(c.index)}>Delete</button>
                    <button className="text-slate-400 underline cursor-pointer" onClick={() => setConfirmDelete(null)}>Keep</button>
                  </span>
                ) : (
                  <span className="flex items-center gap-1 shrink-0">
                    <button aria-label={`Edit ${c.event}`} title="Edit" className="p-1 text-slate-400 hover:text-white cursor-pointer" onClick={() => edit(c.index)}>
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button aria-label={`Delete ${c.event}`} title="Delete" className="p-1 text-slate-400 hover:text-rose-300 cursor-pointer" onClick={() => setConfirmDelete(c.index)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

/** Collapsed-by-default section: a "Record a line" button that expands the recorder inline. */
export const RecordLineSection: React.FC<Props> = (props) => {
  const { open, setOpen, sectionRef, headingRef } = useOpenRequest(() => peekOpenRecorder(), () => clearOpenRecorder());
  return (
    <div ref={sectionRef} className="bg-[#11131a] rounded-lg border border-[#232733] scroll-mt-2">
      <button
        ref={headingRef}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 p-3 text-left cursor-pointer"
      >
        <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
          <CircleDot className="w-3.5 h-3.5 text-rose-400" />
          Record a line
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5 text-slate-500" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-500" />}
      </button>
      {open && (
        <div className="px-3 pb-3">
          <LineRecorder {...props} />
        </div>
      )}
    </div>
  );
};
