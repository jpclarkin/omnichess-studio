import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Library } from "lucide-react";
import type { GameRecord } from "../../services/gameTypes";
import { syncService } from "../../services/syncService";
import { parseRepertoire, type RepertoireColor } from "../../services/repertoire";
import { appendChapter } from "../../services/lineRecorder";
import { EXPLORER_RATINGS } from "../../services/cloudOpeningService";
import { loadOpeningSearchIndex } from "../../data/openingSearch";
import { useEcoTableReady } from "../../data/useEcoTableReady";
import { getConfirmContext } from "../../services/confirmSchedule";
import {
  buildFamilyTrie,
  detectOpeningFamilies,
  ratingBandFor,
  userRatingFromGames,
  type OpeningFamilyStat,
} from "../../services/openingFamilies";
import {
  applyDrops,
  buildTheoryRepertoire,
  checkSoundness,
  describeMove,
  nodeMarkers,
  nodeId,
  plyLabel,
  reviewSummary,
  toRepertoirePgn,
  type TheoryNode,
  type TheoryResult,
  type TheoryTree,
} from "../../services/theoryBuilder";
import { cancelSoundnessCheck, liveAnalyze, liveFetchBook } from "../../services/theoryBuilderLive";
import { useOpenRequest } from "./useOpenRequest";
import { clearOpenTheoryBuilder, peekOpenTheoryBuilder } from "../../services/theoryBuilderPrefs";
import { plural } from "../../services/plural";

const colourName = (c: RepertoireColor) => (c === "w" ? "White" : "Black");
const btn =
  "px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#222736] hover:bg-[#2c3245] disabled:opacity-30 text-slate-200 border border-[#333a4d] transition cursor-pointer";
const MAX_NODES = 400;

interface Props {
  colour: RepertoireColor;
  onColourChange?: (c: RepertoireColor) => void;
  /** Games, used only to find WHICH openings the user plays and their rating. */
  games: readonly GameRecord[];
  /** The repertoire text currently stored for `colour`. */
  saved: string;
  /** Store the new text for a colour (also triggers cloud sync in the host). Returns an error message or null. */
  onSave: (colour: RepertoireColor, newText: string) => string | null;
  onOpenAccounts?: () => void;
  /** Open My improvement > Repertoire (shown after a save, so the new lines can be practised). */
  onPractise?: () => void;
  /** Tells the host whether a built repertoire is waiting to be saved (preview only, nothing stored yet). */
  onUnsavedChange?: (unsaved: boolean) => void;
  /** Ask the builder to pick an opening (a suggestion's "Build it"); a new `nonce` is a new request. */
  request?: BuilderRequest | null;
}

export interface BuilderRequest {
  nonce: number;
  colour: RepertoireColor;
  family: string;
}

type Phase = "idle" | "building" | "checking" | "review";

interface Review {
  result: TheoryResult;
  tree: TheoryTree;
  note: string | null;
}

function Nodes({
  nodes,
  prefix,
  family,
  parentDropped,
  dropped,
  open,
  onDrop,
  onOpen,
}: {
  nodes: TheoryNode[];
  prefix: number[];
  family: string;
  parentDropped: boolean;
  dropped: ReadonlySet<string>;
  open: ReadonlySet<string>;
  onDrop: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  return (
    <ul className="flex flex-col">
      {nodes.map((n, i) => {
        const path = [...prefix, i];
        const id = nodeId(path);
        const isDropped = parentDropped || dropped.has(id);
        const markers = isDropped ? [] : nodeMarkers(n, family);
        const isOpen = open.has(id);
        return (
          <li key={id}>
            <div className={`flex items-center gap-1.5 py-0.5 ${isDropped ? "opacity-40" : ""}`}>
              {n.children.length ? (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? "Collapse" : "Expand"} ${plyLabel(n.ply, n.san)}`}
                  onClick={() => onOpen(id)}
                  className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              ) : (
                <span className="w-5 shrink-0" />
              )}
              <input
                type="checkbox"
                checked={!isDropped}
                onChange={() => onDrop(id)}
                aria-label={`Keep ${plyLabel(n.ply, n.san)}${n.by === "me" ? " (your move)" : " (reply)"}`}
                className="shrink-0 cursor-pointer"
              />
              <span className={`font-mono text-[11px] ${n.by === "me" ? "text-emerald-300 font-semibold" : "text-slate-300"} ${isDropped ? "line-through" : ""}`}>
                <span className="text-slate-500">{n.ply % 2 === 1 ? `${(n.ply + 1) / 2}. ` : `${n.ply / 2}... `}</span>
                {describeMove(n)}
              </span>
              {markers.map((m) => (
                <span
                  key={m.kind}
                  className={`flex items-center gap-1 text-[10px] px-1.5 rounded border ${
                    m.kind === "system" ? "text-sky-300 bg-sky-950/50 border-sky-500/30" : "text-amber-300 bg-amber-950/50 border-amber-500/30"
                  }`}
                  title={m.text}
                >
                  <AlertTriangle className="w-3 h-3" aria-hidden />
                  <span>{m.text}</span>
                </span>
              ))}
              {n.stop && <span className="text-[10px] text-slate-500 italic">{n.stop}</span>}
            </div>
            {n.children.length > 0 && isOpen && (
              <div className="ml-4 pl-2 border-l border-[#2e3444]">
                <Nodes nodes={n.children} prefix={path} family={family} parentDropped={isDropped} dropped={dropped} open={open} onDrop={onDrop} onOpen={onOpen} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const defaultOpen = (nodes: TheoryNode[], prefix: number[] = [], acc: string[] = []): string[] => {
  nodes.forEach((n, i) => {
    const path = [...prefix, i];
    if (n.ply <= 4) acc.push(nodeId(path));
    defaultOpen(n.children, path, acc);
  });
  return acc;
};

export const TheoryBuilder: React.FC<Props> = ({ colour, onColourChange, games, saved, onSave, onOpenAccounts, onPractise, onUnsavedChange, request }) => {
  const ecoReady = useEcoTableReady();
  const detection = useMemo(() => (ecoReady ? detectOpeningFamilies(games, colour) : null), [games, colour, ecoReady]);
  const detectionOther = useMemo(() => (ecoReady ? detectOpeningFamilies(games, colour === "w" ? "b" : "w") : null), [games, colour, ecoReady]);
  const [picked, setPicked] = useState<{ colour: RepertoireColor; family: string } | null>(null);
  const [seenRequest, setSeenRequest] = useState(0);
  if (request && request.nonce !== seenRequest) {
    setSeenRequest(request.nonce);
    setPicked({ colour: request.colour, family: request.family });
  }
  const family = picked && picked.colour === colour ? picked.family : (detection?.clear[0]?.family ?? null);

  const [depthMoves, setDepthMoves] = useState(12);
  const [replyDb, setReplyDb] = useState<"lichess" | "masters">("lichess");
  const rating = useMemo(() => userRatingFromGames(games), [games]);
  const [band, setBand] = useState<number[] | null>(null);
  const ratings = band ?? ratingBandFor(rating);
  const [soundness, setSoundness] = useState(true);

  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);
  /** The last successful save: shown until the next build, so it can't be missed or overwritten by a status line. */
  const [savedNote, setSavedNote] = useState<{ colour: RepertoireColor; text: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    abortRef.current?.abort();
    cancelSoundnessCheck();
  }, []);

  const unsaved = review !== null;
  useEffect(() => {
    onUnsavedChange?.(unsaved);
    return () => onUnsavedChange?.(false);
  }, [unsaved, onUnsavedChange]);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const hasToken = !!syncService.getSettings().lichessToken?.trim();
  const live = getConfirmContext().liveGame;
  const shown = review && review.tree.colour === colour ? review : null;
  const kept = useMemo(() => (shown ? applyDrops(shown.tree, dropped) : null), [shown, dropped]);
  const summary = useMemo(() => (kept ? reviewSummary(kept) : null), [kept]);

  const choose = (f: string) => setPicked({ colour, family: f });
  const toggle = (set: ReadonlySet<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };

  const build = async () => {
    if (!family) return;
    if (getConfirmContext().liveGame) return setMessage({ kind: "warn", text: "A game is in progress. Finish or resign it first; nothing was fetched." });
    const ctl = new AbortController();
    abortRef.current = ctl;
    setMessage(null);
    setSavedNote(null);
    setReview(null);
    setDropped(new Set());
    setPhase("building");
    setProgress("Reading the opening table...");
    try {
      const index = await loadOpeningSearchIndex();
      const trie = buildFamilyTrie(index, family);
      const token = syncService.getSettings().lichessToken?.trim() ?? "";
      const result = await buildTheoryRepertoire({
        colour,
        family,
        trie: trie.lines ? trie : null,
        fetchBook: liveFetchBook(token),
        depthPlies: depthMoves * 2,
        replyDatabase: replyDb,
        ratings,
        maxNodes: MAX_NODES,
        signal: ctl.signal,
        onProgress: (p) => setProgress(`Fetching positions... ${p.requests} / ~${MAX_NODES}`),
      });
      let tree = result.tree;
      let note: string | null = result.message;
      if (soundness && tree.children.length && !ctl.signal.aborted) {
        setPhase("checking");
        const checked = await checkSoundness(tree, liveAnalyze, {
          signal: ctl.signal,
          shouldPause: () => getConfirmContext().liveGame,
          onProgress: (done, total) => setProgress(`Checking moves with the engine... ${done} / ${total}`),
        });
        tree = checked.tree;
        if (checked.stoppedBecause === "engine-unavailable") note = [note, "The engine was not available, so only master results were checked."].filter(Boolean).join(" ");
        if (checked.stoppedBecause === "live-game") note = [note, "The engine check stopped because a game started."].filter(Boolean).join(" ");
      }
      if (!tree.children.length) {
        setMessage({ kind: "error", text: result.message ?? "The explorer had no games for this opening. Nothing was built." });
        setPhase("idle");
        return;
      }
      setReview({ result, tree, note });
      setOpen(new Set(defaultOpen(tree.children)));
      setPhase("review");
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "The build failed." });
      setPhase("idle");
    } finally {
      abortRef.current = null;
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    cancelSoundnessCheck();
  };

  const save = () => {
    if (!shown || !kept) return;
    const out = toRepertoirePgn(kept, {
      family: shown.tree.family,
      colour,
      sources: shown.result.sources,
      builtOn: shown.result.builtAt,
    });
    if (!out.pgn) return setMessage({ kind: "error", text: out.note ?? "Nothing to save." });
    const before = parseRepertoire(saved, colour);
    const r = appendChapter(saved, out.pgn); // append only: existing chapters are never changed
    if (r.error) return setMessage({ kind: "error", text: r.error });
    if (r.duplicate !== null && r.text === saved) return setMessage({ kind: "warn", text: "These exact lines are already saved as a chapter, so nothing was added." });
    const err = onSave(colour, r.text);
    if (err) return setMessage({ kind: "error", text: err });
    const after = parseRepertoire(r.text, colour);
    setMessage(null);
    setSavedNote({
      colour,
      text: `Saved to your ${colourName(colour)} repertoire: ${plural(out.moves, "move")}, ${plural(Math.max(0, after.positions - before.positions), "new position")}.${out.note ? ` ${out.note}` : ""}`,
    });
    setReview(null);
    setPhase("idle");
  };

  const discard = () => {
    setReview(null);
    setPhase("idle");
    setMessage(null);
  };

  const busy = phase === "building" || phase === "checking";
  const row = (f: OpeningFamilyStat) => (
    <label key={f.family} className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
      <input type="radio" name={`family-${colour}`} checked={family === f.family} onChange={() => choose(f.family)} disabled={busy} />
      <span>
        <strong>{f.family}</strong> as {colourName(colour)} ({f.games} of {detection?.totalGames} games, {Math.round(f.share * 100)}%)
        <span className="text-slate-500"> · you scored {Math.round(f.score * 100)}%{f.ecoRange ? ` · ${f.ecoRange}` : ""}</span>
      </span>
    </label>
  );
  const clearNames = new Set(detection?.clear.map((f) => f.family));
  const otherFamilies = detection?.families.filter((f) => !clearNames.has(f.family)).slice(0, 8) ?? [];

  return (
    <div className="flex flex-col gap-3" aria-label="Build from theory">
      <p className="text-[11px] text-slate-400 leading-relaxed">
        This is a sound, typical repertoire for the opening you play, from master and club data; it is not your course. Record your course lines with Record a line to refine it.
      </p>
      <div className="flex gap-1" role="group" aria-label="Repertoire colour">
        {(["w", "b"] as const).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => {
              if (c !== colour && unsaved && !window.confirm("You have a built repertoire that is not saved yet. Switch colour anyway? It stays here until you build again, but is not saved.")) return;
              onColourChange?.(c);
            }}
            aria-pressed={colour === c}
            disabled={busy || (!onColourChange && colour !== c)}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition cursor-pointer ${
              colour === c ? "bg-[#202534] text-white border-[#2f3648]" : "text-slate-400 border-transparent hover:text-white"
            }`}
          >
            {colourName(c)} repertoire
          </button>
        ))}
      </div>

      <fieldset className="flex flex-col gap-1.5 min-h-10">
        <legend className="text-[11px] font-semibold text-slate-300 mb-1">We found</legend>
        {!detection && <p className="text-[11px] text-slate-500">Reading the opening table...</p>}
        {detection && detection.families.length === 0 && (
          <p className="text-[11px] text-slate-500">
            No openings found in your {colourName(colour)} games yet{detectionOther?.families.length ? `, but there are some as ${colourName(colour === "w" ? "b" : "w")}` : ""}. Sync games in the Improve tab.
          </p>
        )}
        {detection?.clear.map(row)}
        {detection && detection.clear.length === 0 && detection.families.length > 0 && (
          <p className="text-[11px] text-slate-500">No single opening stands out in your {colourName(colour)} games. Pick one below.</p>
        )}
        {otherFamilies.length > 0 && (
          <details className="text-[11px] text-slate-400">
            <summary className="cursor-pointer select-none">Other openings you play</summary>
            <div className="flex flex-col gap-1 mt-1.5">{otherFamilies.map(row)}</div>
          </details>
        )}
      </fieldset>

      <div className="grid grid-cols-1 gap-2 text-[11px] text-slate-300">
        <label className="flex flex-col gap-1">
          Depth: {depthMoves} moves
          <input type="range" min={6} max={20} value={depthMoves} onChange={(e) => setDepthMoves(Number(e.target.value))} disabled={busy} aria-label="Depth in moves" />
        </label>
        <div className="flex flex-col gap-1 min-w-0">
          <span>Your moves: Masters games (fixed)</span>
          <label className="flex flex-col gap-1 min-w-0">
            Opponent replies:
            <select
              value={replyDb}
              onChange={(e) => setReplyDb(e.target.value as "lichess" | "masters")}
              disabled={busy}
              className="bg-[#0d0f17] border border-[#2e3444] rounded px-1 py-0.5 text-xs w-full min-w-0"
            >
              <option value="lichess">Lichess games at your rating</option>
              <option value="masters">Masters games</option>
            </select>
          </label>
        </div>
      </div>
      {replyDb === "lichess" && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300" role="group" aria-label="Rating band for replies">
          <span>Rating band:</span>
          {EXPLORER_RATINGS.map((r) => {
            const on = ratings.includes(r);
            return (
              <button
                key={r}
                type="button"
                aria-pressed={on}
                disabled={busy}
                onClick={() => {
                  const next = on ? ratings.filter((x) => x !== r) : [...ratings, r].sort((a, b) => a - b);
                  if (next.length) setBand(next);
                }}
                className={`px-1.5 py-0.5 rounded border text-[10px] font-mono cursor-pointer ${on ? "bg-violet-700 border-violet-500 text-white" : "border-[#333a4d] text-slate-400"}`}
              >
                {r === 0 ? "<1000" : r}
              </button>
            );
          })}
          <span className="text-slate-500">{rating ? `(your rating ~${rating})` : ""}</span>
        </div>
      )}
      {replyDb === "lichess" && !hasToken && (
        <p className="text-[11px] text-amber-300">
          Add a Lichess token in Accounts to use club-level replies; using masters for now.
          {onOpenAccounts && (
            <button type="button" onClick={onOpenAccounts} className="ml-1 underline cursor-pointer">
              Open Accounts
            </button>
          )}
        </p>
      )}
      <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
        <input type="checkbox" checked={soundness} onChange={(e) => setSoundness(e.target.checked)} disabled={busy} />
        Check each of your moves with the engine (slower, flags dubious moves)
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void build()}
          disabled={!family || busy || live}
          className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-30 text-white transition cursor-pointer"
        >
          Build
        </button>
        {busy && (
          <button type="button" className={btn} onClick={cancel}>
            Cancel
          </button>
        )}
        {live && <span className="text-[11px] text-amber-300">A game is in progress; building waits until it ends.</span>}
      </div>

      {/* Reserved line so status text never shifts the layout. */}
      <div role="status" aria-live="polite" className="min-h-8">
        {busy && <p className="text-[11px] text-slate-300 font-mono">{progress}</p>}
        {!busy && message && (
          <p className={`text-[11px] ${message.kind === "ok" ? "text-emerald-300" : message.kind === "warn" ? "text-amber-300" : "text-rose-400"}`}>{message.text}</p>
        )}
      </div>

      {!shown && savedNote && savedNote.colour === colour && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-200 bg-emerald-950/40 border border-emerald-500/30 rounded-lg px-3 py-2">
          <span>{savedNote.text}</span>
          {onPractise && (
            <button type="button" onClick={onPractise} className="px-2 py-0.5 rounded-md bg-emerald-700 hover:bg-emerald-600 text-white font-semibold cursor-pointer">
              Practise it in My improvement
            </button>
          )}
        </div>
      )}

      {shown && kept && summary && (
        <div className="flex flex-col gap-2 border-t border-[#232733] pt-3">
          <p role="alert" className="text-[11px] text-amber-200 bg-amber-950/40 border border-amber-500/40 rounded-lg px-3 py-2">
            <strong>Not saved yet.</strong> This is a preview: nothing is in your repertoire, and nothing can be practised, until you press &ldquo;Save as a new chapter&rdquo; below.
          </p>
          <h4 className="text-xs font-semibold text-slate-200">
            Review: {shown.tree.family} as {colourName(colour)}
          </h4>
          <p className="text-[11px] text-slate-400">
            {plural(summary.lines, "line")}, {plural(summary.positions, "position")}, {plural(summary.userMoves, "move")} for you
            {summary.flagged > 0 ? `, ${summary.flagged} flagged${summary.leftSystem > 0 ? ` (${summary.leftSystem} leave${summary.leftSystem === 1 ? "s" : ""} the system)` : ""}` : ""}. Source: Lichess explorer, built {new Date(shown.result.builtAt).toLocaleDateString()}.
          </p>
          {(shown.note || shown.result.partial) && <p className="text-[11px] text-amber-300">{shown.note ?? shown.result.message}</p>}
          <div className="max-h-96 overflow-y-auto bg-[#0d0f17] border border-[#232733] rounded-lg p-2" role="group" aria-label="Proposed repertoire. Untick a move to drop that branch.">
            <Nodes
              nodes={shown.tree.children}
              prefix={[]}
              family={shown.tree.family}
              parentDropped={false}
              dropped={dropped}
              open={open}
              onDrop={(id) => setDropped((d) => toggle(d, id))}
              onOpen={(id) => setOpen((o) => toggle(o, id))}
            />
          </div>
          <p className="text-[10px] text-slate-500">
            Percentages are your colour&apos;s score in that database. Untick a move to drop it and everything after it. Flagged moves are your call: keep or drop them.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={save}
              disabled={summary.userMoves === 0}
              className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-30 text-white transition cursor-pointer"
            >
              Save as a new chapter
            </button>
            <button type="button" className={btn} onClick={discard}>
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/** Collapsed-by-default section: a "Build from theory" button that expands the builder inline. */
export const TheoryBuilderSection: React.FC<Props> = (props) => {
  const { open, setOpen, sectionRef, headingRef } = useOpenRequest(() => peekOpenTheoryBuilder(), () => clearOpenTheoryBuilder());
  const [unsaved, setUnsaved] = useState(false);
  // Once opened it stays mounted (just hidden), so closing the section can't throw away an unsaved build.
  const [everOpen, setEverOpen] = useState(open);
  const [seenRequest, setSeenRequest] = useState(0);
  if (props.request && props.request.nonce !== seenRequest) {
    setSeenRequest(props.request.nonce);
    setOpen(true);
  }
  if (open && !everOpen) setEverOpen(true);
  return (
    <div ref={sectionRef} className="bg-[#11131a] rounded-lg border border-[#232733] scroll-mt-2">
      <button ref={headingRef} onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center justify-between gap-2 p-3 text-left cursor-pointer">
        <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
          <Library className="w-3.5 h-3.5 text-sky-400" />
          Build from theory
          {unsaved && <span className="text-[10px] font-semibold text-amber-300 bg-amber-950/60 border border-amber-500/40 rounded px-1.5">Not saved</span>}
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5 text-slate-500" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-500" />}
      </button>
      {(open || everOpen) && (
        <div className="px-3 pb-3" hidden={!open}>
          <TheoryBuilder {...props} onUnsavedChange={setUnsaved} />
        </div>
      )}
    </div>
  );
};
