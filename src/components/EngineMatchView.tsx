import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Flame, Loader2, ChevronRight, Check, X, Target, AlertTriangle, Square } from "lucide-react";
import { Chessboard } from "./Chessboard";
import { coachBoards } from "../services/coachContext";
import { logPractice } from "../services/practiceLog";
import { EngineCancelled } from "../engine/stockfishService";
import { soundManager } from "../audio/soundManager";
import { analyzeWithStockfish } from "../services/engineMatchLive";
import {
  addRecent, clampGoal, createLineCache, displayEvals, loadRecent, loadStats, MAX_GOAL, moverCp, recordGuess,
  resolveGuess, saveRecent, saveStats, suggestedGoal, vetPosition, type EngineMatchPosition, type EngineMatchStats, type GuessResult, type MatchLine,
} from "../services/engineMatch";
import { buildSourceQueue, effectiveSource, findStartPosition, type MatchData, type MatchSource } from "../services/engineMatchSource";
import { useMatchData } from "./useMatchData";
import { ENGINE_MATCH_BOARD_SIZE, flameLevel, formatMoverEval, formatPv, matchConfirmation, matchPercent, plyText, progressText, sideRatesText, sideToMoveLabel } from "../services/engineMatchDisplay";
import {
  applyGuessToSequence, endHeadline, matchedLine, MIN_START_PLIES, missNote, nextGuessInfo, promptText, sequencePlies, sequenceRecord, startSequence, stopSequence, type SequenceEndReason, type SequenceState,
} from "../services/engineMatchSequence";
import { buildEngineMatchRound, engineMatchRounds } from "../services/engineMatchCoach";
import type { BoardTheme } from "../types/chess";

interface Props {
  theme: BoardTheme;
  /** Position source (default Mixed). */
  source?: MatchSource;
  /** Shared loaded data; when omitted the view loads its own. */
  data?: MatchData | null;
}

type Phase = "loading" | "asking" | "checking" | "answered" | "unavailable";

const SOURCE_TEXT: Record<EngineMatchPosition["source"], string> = {
  game: "From your games",
  puzzle: "From the puzzle bank",
  opening: "Opening position",
};
const FLAME_COLOR = ["text-slate-500", "text-amber-400", "text-orange-400", "text-red-400"];

const MAX_SKIPS = 20;

/** What is shown once a sequence is over. */
interface Reveal {
  reason: SequenceEndReason;
  state: SequenceState;
  /** The position the lines belong to (the missed position, or the position after the last match). */
  fen: string;
  lines: MatchLine[];
  /** The judged guess, for a miss. */
  result: GuessResult | null;
}

const STOP_HINT = "Match a move first";

export const EngineMatchView: React.FC<Props> = ({ theme, source = "mixed", data }) => {
  const own = useMatchData(data === undefined);
  const md = data === undefined ? own : data;
  const [stats, setStats] = useState<EngineMatchStats>(() => loadStats());
  /** Matched run in the CURRENT line (one sequence); it restarts with every new starting position. */
  const [streak, setStreak] = useState(0);
  const [phase, setPhase] = useState<Phase>("loading");
  const [pos, setPos] = useState<EngineMatchPosition | null>(null);
  const [seq, setSeq] = useState<SequenceState | null>(null);
  const [game, setGame] = useState<Chess>(() => new Chess());
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [playedSan, setPlayedSan] = useState("");
  const [checkLabel, setCheckLabel] = useState("");
  const [confirm, setConfirm] = useState("");
  const [announce, setAnnounce] = useState("");
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [goalPrompt, setGoalPrompt] = useState(false);
  const [sourceNote, setSourceNote] = useState("");

  const queue = useRef<EngineMatchPosition[]>([]);
  const dataRef = useRef<MatchData | null>(null);
  const sourceRef = useRef<MatchSource>(source);
  const recent = useRef<string[]>(loadRecent());
  const cache = useRef(createLineCache());
  const token = useRef(0);
  const shownAt = useRef(0);
  const nextRef = useRef<HTMLButtonElement>(null);
  const statsRef = useRef(stats);
  const streakRef = useRef(streak);
  const seqRef = useRef<SequenceState | null>(null);
  useEffect(() => {
    statsRef.current = stats;
    streakRef.current = streak;
  });

  const update = (s: EngineMatchStats) => {
    setStats(s);
    saveStats(s);
  };

  const show = useCallback((p: EngineMatchPosition) => {
    token.current++;
    const st = startSequence(p.fen);
    seqRef.current = st;
    shownAt.current = Date.now();
    setSeq(st);
    setPos(p);
    setGame(new Chess(p.fen));
    setLastMove(null);
    setReveal(null);
    setPlayedSan("");
    setConfirm("");
    setAnnounce("");
    setStreak(0);
    streakRef.current = 0;
    setGoalPrompt(false);
    setPhase("asking");
  }, []);

  const refill = useCallback(() => {
    const d = dataRef.current ?? { games: [], bank: [], missed: [] };
    queue.current = buildSourceQueue(sourceRef.current, d, (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0, recent.current);
  }, []);

  /**
   * Show a position once a live MultiPV 3 search confirms it has a clear best move and an engine line long enough to
   * play out (for "Forcing lines" also a forcing one); otherwise move silently to the next queued position (nothing
   * is counted). Only the STARTING position of a sequence is vetted: follow-up positions are never skipped. Up to
   * MAX_SKIPS positions are tried; when the engine cannot run the position is shown as is (the guess then reports
   * "Stockfish is not available").
   */
  const present = useCallback(async (first: EngineMatchPosition) => {
    const my = ++token.current;
    setPhase("loading");
    let pending: EngineMatchPosition | undefined = first;
    const next = () => {
      const p = pending;
      pending = undefined;
      return p;
    };
    const found = await findStartPosition({
      source: sourceRef.current,
      next: () => {
        const p = next();
        if (p) return p;
        if (!queue.current.length) refill();
        return queue.current.shift();
      },
      vet: (p) => vetPosition(p.fen, analyzeWithStockfish, cache.current, { minPlies: MIN_START_PLIES }),
      maxTries: sourceRef.current === "forcing" ? MAX_SKIPS * 2 : MAX_SKIPS,
      cancelled: () => my !== token.current,
    });
    if (!found || my !== token.current) return;
    setSourceNote(found.note ?? effectiveSource(sourceRef.current, dataRef.current?.missed.length ?? 0).note ?? "");
    recent.current = addRecent(recent.current, found.position.id);
    saveRecent(recent.current);
    show(found.position);
  }, [refill, show]);

  const nextPosition = useCallback(() => {
    if (!queue.current.length) refill();
    const p = queue.current.shift();
    if (!p) return;
    void present(p);
  }, [refill, present]);

  // (Re)start whenever the data has loaded or the position source changes.
  useEffect(() => {
    if (!md) return;
    dataRef.current = md;
    sourceRef.current = source;
    queue.current = [];
    nextPosition();
  }, [md, source, nextPosition]);

  // The coach may see the board and the round only once the sequence is revealed (it must not see the engine's answer first).
  const answered = phase === "answered" && reveal !== null;
  const coachFen = reveal?.fen ?? "";
  const coachColor = reveal ? (new Chess(reveal.fen).turn() === "b" ? "b" : "w") : "w";
  useEffect(() => {
    if (!answered || !pos || !reveal) return undefined;
    const clearBoard = coachBoards.publish("engine-match", { fen: coachFen, movesSan: [], orientation: coachColor, label: "Engine match", threadId: pos.id });
    let clearRound = () => {};
    const st = reveal.state;
    if (reveal.lines.length) {
      const result: GuessResult = reveal.result ?? {
        status: "ok", matched: true, lines: reveal.lines, matchIndexes: [], playedIndex: -1, bestCp: moverCp(reveal.lines[0], coachColor), playedCp: null, replyUci: null, searched: true,
      };
      const san = reveal.reason === "miss" ? (st.missSan ?? "") : (st.steps[st.steps.length - 1]?.san ?? "");
      clearRound = engineMatchRounds.publish(buildEngineMatchRound({
        fen: coachFen, playedSan: san, result, strict: stats.strict, streak, goal: stats.goal,
        sequence: { startFen: st.startFen, matchedLine: matchedLine(st), matchedPlies: st.steps.length, outcome: reveal.reason },
      }));
    }
    return () => {
      clearBoard();
      clearRound();
    };
  }, [answered, pos, reveal, stats.strict, stats.goal, streak, coachFen, coachColor]);

  /** Reveal everything: the miss with its lines, or (stop, cap, terminal) the engine's line from the last position. */
  const finish = useCallback(async (st: SequenceState, r: GuessResult | null, my: number) => {
    let lines: MatchLine[] = r?.lines ?? [];
    if (st.end !== "miss" && st.end !== "unavailable" && !new Chess(st.fen).isGameOver()) {
      setCheckLabel("Asking Stockfish for the engine's line…");
      setPhase("checking");
      try {
        lines = (await vetPosition(st.fen, analyzeWithStockfish, cache.current)).lines;
      } catch (e) {
        if (e instanceof EngineCancelled) return;
        lines = [];
      }
      if (my !== token.current) return;
    }
    setReveal({ reason: st.end ?? "stop", state: st, fen: st.fen, lines, result: st.end === "miss" ? r : null });
    setPhase("answered");
  }, []);

  const handleMove = ({ from, to, promotion }: { from: string; to: string; promotion?: string }) => {
    const cur = seqRef.current;
    if (!pos || !cur || phase !== "asking") return;
    const base = new Chess(cur.fen);
    let m;
    try {
      m = base.move({ from, to, promotion: promotion || "q" });
    } catch {
      return;
    }
    if (!m) return;
    const uci = m.from + m.to + (m.promotion ?? "");
    if (m.captured) soundManager.playCapture();
    else soundManager.playMove();
    const info = nextGuessInfo(cur);
    const my = ++token.current;
    setGame(new Chess(base.fen()));
    setLastMove({ from: m.from, to: m.to });
    setPlayedSan(m.san);
    setCheckLabel(`Asking Stockfish about ${m.san}…`);
    setPhase("checking");
    const ms = Date.now() - shownAt.current;
    const san = m.san;
    resolveGuess({ fen: cur.fen, played: { uci, san }, stored: cur.steps.length === 0 ? pos.lines : undefined, strict: stats.strict, analyze: analyzeWithStockfish, cache: cache.current })
      .then((r) => {
        if (my !== token.current) return;
        if (r.status === "engine_unavailable" && cur.steps.length === 0) {
          setPhase("unavailable");
          return;
        }
        const out = applyGuessToSequence(cur, { uci, san }, r);
        seqRef.current = out.state;
        setSeq(out.state);
        if (r.status === "engine_unavailable") {
          void finish(out.state, null, my);
          return;
        }
        const rec = recordGuess(statsRef.current, streakRef.current, r.matched, pos.phase, new Date(), info.own);
        update(rec.stats);
        setStreak(rec.streak);
        streakRef.current = rec.streak;
        if (rec.goalReached) setGoalPrompt(true);
        logPractice("engine_match", { matched: r.matched, strict: stats.strict, goal: stats.goal, streak: rec.streak, source: pos.source, phase: pos.phase, ms, seqIndex: info.seqIndex, side: info.side });
        if (r.matched) {
          soundManager.playMove();
          const top = r.playedIndex === 0;
          setConfirm(matchConfirmation(san, top, r.lines[0]?.san ?? san));
          setAnnounce(`Match. ${san}. ${plyText(out.state.steps.length)} in this line.`);
        } else {
          setAnnounce(`Not a match. ${san}.`);
        }
        if (out.ended) void finish(out.state, r, my);
        else {
          setPhase("asking");
          shownAt.current = Date.now();
        }
      })
      .catch((e) => {
        if (my !== token.current || e instanceof EngineCancelled) return;
        setPhase("unavailable");
      });
  };

  const tryAgain = () => {
    if (pos) show(pos);
  };

  const stop = useCallback(() => {
    const cur = seqRef.current;
    if (phase !== "asking" || !cur) return;
    if (!cur.steps.length) {
      setAnnounce((a) => (a === STOP_HINT ? `${STOP_HINT}.` : STOP_HINT));
      return;
    }
    const st = stopSequence(cur);
    seqRef.current = st;
    setSeq(st);
    void finish(st, null, ++token.current);
  }, [phase, finish]);

  const canStop = phase === "asking" && !!seq;

  // Keyboard: N = next position once revealed, S = stop and reveal (unless typing in a field).
  useEffect(() => {
    if (!answered && !canStop) return;
    if (answered) nextRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (answered && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        nextPosition();
      } else if (canStop && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        stop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [answered, canStop, nextPosition, stop]);

  const skip = () => {
    if (phase === "asking" && seq && !seq.steps.length) nextPosition();
  };

  const raiseTo = suggestedGoal(stats.goal);
  const level = flameLevel(streak);
  const startColor = pos ? new Chess(pos.fen).turn() : "w";
  const revealColor = reveal ? new Chess(reveal.fen).turn() : "w";
  const result = reveal?.result ?? null;
  const matchSet = useMemo(() => new Set(result?.matchIndexes ?? []), [result]);
  const shown = result ? displayEvals(result.bestCp, result.playedCp) : null;
  const rates = sideRatesText(stats);
  const goalPromptBox = goalPrompt && (
    <div className="rounded-lg border border-amber-600/50 bg-amber-950/30 px-3 py-2 text-sm text-amber-100 flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span className="font-semibold flex items-center gap-1.5"><Target className="w-4 h-4" aria-hidden="true" /> Goal reached! {raiseTo ? `Raise it to ${raiseTo}?` : "That is the top goal."}</span>
      {raiseTo && (
        <span className="flex gap-2">
          <button type="button" onClick={() => { update({ ...stats, goal: raiseTo }); setGoalPrompt(false); }} className="px-2.5 py-1 bg-amber-700 hover:bg-amber-600 text-white text-xs font-semibold rounded-lg cursor-pointer">Raise to {raiseTo}</button>
          <button type="button" onClick={() => setGoalPrompt(false)} className="px-2.5 py-1 bg-[#212634] hover:bg-[#2b3245] text-slate-200 text-xs font-semibold rounded-lg border border-[#30384c] cursor-pointer">Keep {stats.goal}</button>
        </span>
      )}
    </div>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full max-w-6xl mx-auto items-start overflow-x-clip" style={{ "--board-size": ENGINE_MATCH_BOARD_SIZE } as React.CSSProperties}>
      <div className="lg:col-span-7 flex flex-col items-center gap-2">
        <div className="w-full flex items-center justify-between text-xs text-slate-400 px-1">
          <span data-testid="side-to-move" className="text-sm font-semibold text-slate-100">{sideToMoveLabel(pos ? game.fen() : null)}</span>
          {pos && <span>{SOURCE_TEXT[pos.source]}</span>}
        </div>
        <Chessboard game={game} onMove={handleMove} isFlipped={startColor === "b"} theme={theme} lastMove={lastMove} interactive={phase === "asking"} />
        <p className="text-xs text-slate-400 text-center min-h-4" data-testid="prompt">
          {phase === "asking" && seq ? `${promptText(seq)} ${seq.steps.length === 0 ? "Play the move you think Stockfish would choose." : "Play the engine's best move for this side."}` : ""}
        </p>
        <p className="text-[11px] text-slate-500 text-center min-h-4" data-testid="source-note">{sourceNote}</p>
        <div className="sr-only" role="status" aria-live="polite">{announce}</div>
      </div>

      <div className="lg:col-span-5 flex flex-col gap-3.5 w-full min-w-0">
        <div className="bg-[#151822] p-3 rounded-xl border border-[#2b3142] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2" aria-live="polite">
              <Flame className={`w-7 h-7 ${FLAME_COLOR[level]} ${level >= 2 ? "drop-shadow-[0_0_6px_rgba(251,146,60,0.7)]" : ""}`} aria-hidden="true" />
              <div>
                <div className="text-lg font-bold text-slate-100 leading-none">{streak}<span className="sr-only"> plies calculated in this line</span></div>
                <div className="text-[11px] text-slate-400">plies in this line</div>
              </div>
            </div>
            <div className="text-right text-xs text-slate-300">
              <div className="font-semibold" data-testid="goal-progress">{progressText(streak, stats.goal)}</div>
              <div className="text-slate-400">Longest line: {plyText(stats.best)} · Today {stats.todayMatches}</div>
            </div>
          </div>
          <div className="h-1.5 w-full bg-[#202534] rounded-full overflow-hidden" role="progressbar" aria-label="Goal progress" aria-valuemin={0} aria-valuemax={stats.goal} aria-valuenow={Math.min(streak, stats.goal)}>
            <div className="h-full bg-gradient-to-r from-emerald-600 to-teal-400 transition-all" style={{ width: `${(Math.min(streak, stats.goal) / stats.goal) * 100}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span id="em-goal-label" className="text-slate-300">Goal</span>
              <div role="group" aria-labelledby="em-goal-label" className="flex items-center rounded-lg border border-[#30384c] overflow-hidden">
                <button type="button" aria-label="Lower goal" disabled={stats.goal <= 1} onClick={() => update({ ...stats, goal: clampGoal(stats.goal - 1) })} className="px-2.5 py-1 bg-[#212634] hover:bg-[#2b3245] disabled:opacity-40 cursor-pointer">-</button>
                <span className="px-2.5 py-1 font-mono text-slate-100 min-w-8 text-center" aria-live="polite">{stats.goal}</span>
                <button type="button" aria-label="Raise goal" disabled={stats.goal >= MAX_GOAL} onClick={() => update({ ...stats, goal: clampGoal(stats.goal + 1) })} className="px-2.5 py-1 bg-[#212634] hover:bg-[#2b3245] disabled:opacity-40 cursor-pointer">+</button>
              </div>
              <span className="text-slate-400">{stats.goal === 1 ? "ply" : "plies"} in a row</span>
            </div>
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input type="checkbox" className="accent-emerald-500 w-4 h-4" checked={stats.strict} onChange={(e) => update({ ...stats, strict: e.target.checked })} />
              Strict: top move only
            </label>
          </div>
          <p className="text-[11px] text-slate-500 min-h-[2.5rem]">
            {stats.strict ? "Only the engine's first choice counts." : "Any move within 0.15 pawns of the engine's best counts."}{" "}
            All time: {stats.totalMatches} / {stats.totalGuesses} ({matchPercent(stats.totalMatches, stats.totalGuesses)}). Goals today: {stats.todayGoals}.
            {rates ? ` ${rates}.` : ""}
          </p>
        </div>

        {(phase === "loading" || phase === "asking" || phase === "checking") && (
          <div className="min-h-[168px] flex flex-col gap-2.5">
            {phase === "loading" && <div className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Picking a position…</div>}
            {phase === "checking" && (
              <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 text-sm text-slate-300 flex items-center gap-2" role="status">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" /> {checkLabel || `Asking Stockfish about ${playedSan}…`}
              </div>
            )}
            {phase === "asking" && seq && seq.steps.length > 0 && (
              <div className="rounded-xl border border-emerald-700/50 bg-emerald-950/30 p-3 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sm text-slate-100" data-testid="match-confirmation"><Check className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" /> {confirm}</div>
                <div className="text-xs text-slate-300" data-testid="running-count">Matched {seq.steps.length} in a row · {sideToMoveLabel(game.fen())}</div>
                {goalPromptBox}
                <button type="button" onClick={stop} className="self-start px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] text-slate-100 text-xs font-semibold rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer">
                  <Square className="w-3 h-3" aria-hidden="true" /> Stop here and reveal <kbd className="ml-1 text-[10px] opacity-70 border border-white/30 rounded px-1">S</kbd>
                </button>
              </div>
            )}
            {phase === "asking" && seq && seq.steps.length === 0 && (
              <div className="flex flex-col gap-2 items-start">
                <button type="button" disabled aria-describedby="em-stop-hint" className="px-3 py-1.5 bg-[#212634] text-slate-100 text-xs font-semibold rounded-lg border border-[#30384c] flex items-center gap-1.5 opacity-40 cursor-default">
                  <Square className="w-3 h-3" aria-hidden="true" /> Stop here and reveal <kbd className="ml-1 text-[10px] opacity-70 border border-white/30 rounded px-1">S</kbd>
                </button>
                <span id="em-stop-hint" className="text-[11px] text-slate-500">{STOP_HINT}</span>
                <button type="button" onClick={skip} className="text-xs text-slate-400 hover:text-slate-200 underline cursor-pointer">Skip this position</button>
              </div>
            )}
          </div>
        )}

        {phase === "unavailable" && (
          <div className="bg-amber-950/40 border border-amber-700/50 rounded-xl p-4 text-sm text-amber-200 flex flex-col gap-2" role="alert">
            <div className="flex items-center gap-2 font-semibold"><AlertTriangle className="w-4 h-4" /> Stockfish is not available</div>
            <p className="text-xs">This position needs a live engine search to judge your move, and the engine could not run. Nothing was counted.</p>
            <div className="flex gap-2">
              <button type="button" onClick={tryAgain} className="px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] text-slate-100 text-xs font-semibold rounded-lg border border-[#30384c] cursor-pointer">Try this position again</button>
              <button type="button" onClick={nextPosition} className="px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] text-slate-100 text-xs font-semibold rounded-lg border border-[#30384c] cursor-pointer">Skip</button>
            </div>
          </div>
        )}

        {phase === "answered" && reveal && (
          <div className={`rounded-xl border p-4 flex flex-col gap-3 ${reveal.reason === "miss" ? "bg-[#151822] border-[#2b3142]" : "bg-emerald-950/30 border-emerald-700/50"}`}>
            <div role="status" aria-live="polite" className="flex items-center gap-2">
              {reveal.reason === "miss" ? <X className="w-5 h-5 text-rose-400" aria-hidden="true" /> : reveal.reason === "unavailable" ? <AlertTriangle className="w-5 h-5 text-amber-400" aria-hidden="true" /> : <Check className="w-5 h-5 text-emerald-400" aria-hidden="true" />}
              <div>
                <div className="font-bold text-slate-100">{endHeadline(reveal.reason, reveal.state.steps.length)}</div>
                {reveal.reason === "miss" && <div className="text-xs text-slate-400">You played {reveal.state.missSan}.{result?.searched ? " Checked live with Stockfish." : ""}</div>}
                {reveal.reason === "unavailable" && <div className="text-xs text-slate-400">The engine could not judge your last move; it was not counted.</div>}
              </div>
            </div>
            <div className="text-xs text-slate-300" data-testid="sequence-record">{sequenceRecord(reveal.state)}</div>
            <ol className="flex flex-wrap gap-1.5" aria-label="Your sequence, ply by ply">
              {sequencePlies(reveal.state).map((p, i) => (
                <li key={i} className={`text-xs font-mono rounded px-1.5 py-0.5 border ${p.matched ? "border-emerald-700/50 bg-emerald-900/30 text-emerald-100" : "border-rose-700/50 bg-rose-900/30 text-rose-100"}`}>
                  {p.label} <span className="sr-only">{p.matched ? "match" : "miss"}</span><span aria-hidden="true">{p.matched ? "✓" : "✗"}</span>
                </li>
              ))}
            </ol>
            {missNote(reveal.state) && <div className="text-xs text-slate-300" data-testid="miss-note">{missNote(reveal.state)}</div>}
            {reveal.lines.length > 0 && (
              <>
                <div className="text-[11px] uppercase tracking-wide text-slate-500">{reveal.reason === "miss" ? "Engine's top moves at the miss" : "Engine's top moves from here"}</div>
                <ol className="flex flex-col gap-1.5" aria-label="Engine's top moves">
                  {reveal.lines.map((l, i) => (
                    <li key={l.uci} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm border ${result && i === result.playedIndex ? "border-emerald-500/60 bg-emerald-900/20" : "border-[#2b3142] bg-[#1a1e2b]"}`}>
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="text-slate-500 text-xs w-4">{i + 1}.</span>
                        <span className="font-semibold text-slate-100 truncate">{l.san}</span>
                      </span>
                      <span className="flex items-center gap-1.5 flex-wrap justify-end">
                        {result && i === result.playedIndex && <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-900/60 text-sky-200 border border-sky-700/50">You</span>}
                        {result && matchSet.has(i) && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/60 text-emerald-200 border border-emerald-700/50">{i === 0 ? "Top" : "Match"}</span>}
                        <span className="font-mono text-xs text-slate-300">{formatMoverEval(l, revealColor)}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {result && shown && shown.playedCp !== null && (
              <div className="text-xs text-slate-300" data-testid="your-move-eval">
                Your move: <span className="font-semibold">{reveal.state.missSan}</span> ({formatMoverEval({ cp: revealColor === "w" ? shown.playedCp : -shown.playedCp, mate: null }, revealColor)}
                {shown.alsoBest ? (result.playedIndex === 0 ? ", the top move" : ", also best") : `, best ${formatMoverEval({ cp: revealColor === "w" ? shown.bestCp : -shown.bestCp, mate: null }, revealColor)}`}).
              </div>
            )}
            {reveal.lines[0] && formatPv(reveal.fen, reveal.lines[0].pvSan) && (
              <div className="text-xs text-slate-400" data-testid="engine-line">
                {reveal.reason === "miss" ? "Engine line from the miss" : "Engine line from here"}: <span className="font-mono text-slate-300">{formatPv(reveal.fen, reveal.lines[0].pvSan)}</span>
              </div>
            )}
            {goalPromptBox}
            <button ref={nextRef} type="button" onClick={nextPosition} className="self-start px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold rounded-lg border border-emerald-500/50 flex items-center gap-1.5 cursor-pointer">
              Next position <ChevronRight className="w-4 h-4" aria-hidden="true" />
              <kbd className="ml-1 text-[10px] opacity-70 border border-white/30 rounded px-1">N</kbd>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
