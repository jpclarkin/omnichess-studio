import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Flame, Loader2, ChevronRight, Check, X, Target, AlertTriangle, Undo2, Send, Minus } from "lucide-react";
import { Chessboard } from "./Chessboard";
import { coachBoards } from "../services/coachContext";
import { logPractice } from "../services/practiceLog";
import { EngineCancelled } from "../engine/stockfishService";
import { soundManager } from "../audio/soundManager";
import { analyzeWithStockfish } from "../services/engineMatchLive";
import { addRecent, createLineCache, loadRecent, saveRecent, vetPosition, type EngineMatchPosition } from "../services/engineMatch";
import { buildSourceQueue, effectiveSource, findStartPosition, type MatchData, type MatchSource } from "../services/engineMatchSource";
import { ENGINE_MATCH_BOARD_SIZE, formatMoverEval, formatPv, matchPercent, plyText, sideRatesText } from "../services/engineMatchDisplay";
import { buildCalcLineRound, engineMatchRounds } from "../services/engineMatchCoach";
import {
  CALC_LENGTHS, CALC_MAX_GOAL, calcGoalText, calcHeadline, calcMissNote, calcStatusText, clampCalcGoal, divergenceEvals, gradeCalcLine, isCalcComplete, loadCalcLen, loadCalcStats,
  playCalcMove, plyLabels, recordCalcLine, saveCalcLen, saveCalcStats, startCalc, suggestedCalcGoal, takeBackCalc, type CalcGrade, type CalcLen, type CalcState, type CalcStats,
} from "../services/calcLine";
import { flameLevel } from "../services/engineMatchDisplay";
import { useMatchData } from "./useMatchData";
import type { BoardTheme } from "../types/chess";

interface Props {
  theme: BoardTheme;
  source?: MatchSource;
  data?: MatchData | null;
}

type Phase = "loading" | "calculating" | "checking" | "result" | "unavailable";

const SOURCE_TEXT: Record<EngineMatchPosition["source"], string> = { game: "From your games", puzzle: "From the puzzle bank", opening: "Opening position" };
const FLAME_COLOR = ["text-slate-500", "text-amber-400", "text-orange-400", "text-red-400"];
const MAX_SKIPS = 20;
const CHIP: Record<"match" | "miss" | "skip" | "shared" | "engine", string> = {
  match: "border-emerald-700/50 bg-emerald-900/30 text-emerald-100",
  miss: "border-rose-700/50 bg-rose-900/30 text-rose-100",
  engine: "border-sky-700/50 bg-sky-900/20 text-sky-100",
  shared: "border-emerald-700/40 bg-emerald-900/20 text-emerald-100",
  skip: "border-[#2b3142] bg-[#1a1e2b] text-slate-500",
};
const BTN = "px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] disabled:opacity-40 disabled:cursor-default text-slate-100 text-xs font-semibold rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer";

/** Calculate the line: play N plies for both sides with no feedback, submit, and see how far the line matched the engine. */
export const CalcLineView: React.FC<Props> = ({ theme, source = "mixed", data }) => {
  const own = useMatchData(data === undefined);
  const md = data === undefined ? own : data;
  const [stats, setStats] = useState<CalcStats>(() => loadCalcStats());
  const [len, setLen] = useState<CalcLen>(() => loadCalcLen());
  const [phase, setPhase] = useState<Phase>("loading");
  const [pos, setPos] = useState<EngineMatchPosition | null>(null);
  const [calc, setCalc] = useState<CalcState | null>(null);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [checkLabel, setCheckLabel] = useState("");
  const [announce, setAnnounce] = useState("");
  const [grade, setGrade] = useState<CalcGrade | null>(null);
  const [goalPrompt, setGoalPrompt] = useState(false);
  const [sourceNote, setSourceNote] = useState("");

  const dataRef = useRef<MatchData | null>(null);
  const sourceRef = useRef<MatchSource>(source);
  const lenRef = useRef<CalcLen>(len);
  const queue = useRef<EngineMatchPosition[]>([]);
  const recent = useRef<string[]>(loadRecent());
  const cache = useRef(createLineCache());
  const token = useRef(0);
  const shownAt = useRef(0);
  const calcRef = useRef<CalcState | null>(null);
  const statsRef = useRef(stats);
  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    statsRef.current = stats;
  });

  const update = (s: CalcStats) => {
    setStats(s);
    saveCalcStats(s);
  };

  const show = useCallback((p: EngineMatchPosition) => {
    token.current++;
    const st = startCalc(p.fen, lenRef.current);
    calcRef.current = st;
    shownAt.current = Date.now();
    setCalc(st);
    setPos(p);
    setLastMove(null);
    setGrade(null);
    setAnnounce("");
    setGoalPrompt(false);
    setPhase("calculating");
  }, []);

  const refill = useCallback(() => {
    const d = dataRef.current ?? { games: [], bank: [], missed: [] };
    queue.current = buildSourceQueue(sourceRef.current, d, (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0, recent.current);
  }, []);

  /** Vet the next candidates (live search, before anything is shown) until one has a clear best move and an engine line of at least the chosen length. */
  const present = useCallback(async (first: EngineMatchPosition) => {
    const my = ++token.current;
    setPhase("loading");
    let pending: EngineMatchPosition | undefined = first;
    const found = await findStartPosition({
      source: sourceRef.current,
      next: () => {
        if (pending) {
          const p = pending;
          pending = undefined;
          return p;
        }
        if (!queue.current.length) refill();
        return queue.current.shift();
      },
      vet: (p) => vetPosition(p.fen, analyzeWithStockfish, cache.current, { minPlies: lenRef.current }),
      maxTries: sourceRef.current === "forcing" || lenRef.current === 7 ? MAX_SKIPS * 2 : MAX_SKIPS,
      cancelled: () => my !== token.current,
    }).catch((e) => {
      if (e instanceof EngineCancelled) return null;
      throw e;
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
    if (p) void present(p);
  }, [refill, present]);

  // (Re)start whenever the data has loaded or the position source changes.
  useEffect(() => {
    if (!md) return;
    dataRef.current = md;
    sourceRef.current = source;
    queue.current = [];
    nextPosition();
  }, [md, source, nextPosition]);

  const chooseLen = (n: CalcLen) => {
    if (n === lenRef.current) return;
    lenRef.current = n;
    setLen(n);
    saveCalcLen(n);
    queue.current = [];
    if (dataRef.current) nextPosition();
  };

  const handleMove = (m: { from: string; to: string; promotion?: string }) => {
    const cur = calcRef.current;
    if (!cur || phase !== "calculating") return;
    const next = playCalcMove(cur, m);
    if (!next) return;
    const played = next.plies[next.plies.length - 1];
    if (played.san.includes("x")) soundManager.playCapture();
    else soundManager.playMove();
    calcRef.current = next;
    setCalc(next);
    setLastMove({ from: played.uci.slice(0, 2), to: played.uci.slice(2, 4) });
    setAnnounce(`Ply ${next.plies.length} of ${next.len} entered: ${played.san}. ${isCalcComplete(next) ? "The line is complete; submit it when ready." : ""}`);
  };

  const takeBack = useCallback(() => {
    const cur = calcRef.current;
    if (phase !== "calculating" || !cur || !cur.plies.length) return;
    const next = takeBackCalc(cur);
    calcRef.current = next;
    setCalc(next);
    const prev = next.plies[next.plies.length - 1];
    setLastMove(prev ? { from: prev.uci.slice(0, 2), to: prev.uci.slice(2, 4) } : null);
    setAnnounce(`Took back. ${calcStatusText(next)}.`);
  }, [phase]);

  const submit = useCallback(async () => {
    const cur = calcRef.current;
    if ((phase !== "calculating" && phase !== "unavailable") || !cur || !pos || !isCalcComplete(cur)) return;
    const my = ++token.current;
    setPhase("checking");
    setCheckLabel(`Checking your line (ply 1 of ${cur.plies.length})…`);
    let g: CalcGrade;
    try {
      g = await gradeCalcLine({
        state: cur, strict: statsRef.current.strict, analyze: analyzeWithStockfish, cache: cache.current,
        onProgress: (k, total) => {
          if (my === token.current) setCheckLabel(`Checking your line (ply ${k} of ${total})…`);
        },
      });
    } catch (e) {
      if (my !== token.current || e instanceof EngineCancelled) return;
      setPhase("unavailable");
      return;
    }
    if (my !== token.current) return;
    if (g.status === "engine_unavailable") {
      setPhase("unavailable");
      return;
    }
    const rec = recordCalcLine(statsRef.current, g);
    update(rec.stats);
    if (rec.goalReached) setGoalPrompt(true);
    logPractice("engine_match", {
      matched: !g.divergence, strict: statsRef.current.strict, goal: statsRef.current.goal, streak: g.run, source: pos.source, phase: pos.phase, ms: Date.now() - shownAt.current,
      mode: "calc", len: g.len, run: g.run,
    });
    setGrade(g);
    setAnnounce(`${calcHeadline(g)}.`);
    setPhase("result");
  }, [phase, pos]);

  const complete = !!calc && isCalcComplete(calc);
  const result = phase === "result" && grade !== null;

  // Coach: the round is published only after Submit (never while the user is still calculating).
  const roundFen = grade?.divergence?.fen ?? calc?.startFen ?? "";
  useEffect(() => {
    if (!result || !grade || !calc || !pos) return undefined;
    const color = new Chess(roundFen).turn() === "b" ? "b" : "w";
    const clearBoard = coachBoards.publish("engine-match", { fen: roundFen, movesSan: [], orientation: color, label: "Engine match", threadId: pos.id });
    const round = buildCalcLineRound({ state: calc, grade, startLines: cache.current.get(calc.startFen) ?? [], strict: stats.strict, goal: stats.goal });
    const clearRound = round ? engineMatchRounds.publish(round) : () => {};
    return () => {
      clearBoard();
      clearRound();
    };
  }, [result, grade, calc, pos, roundFen, stats.strict, stats.goal]);

  // Keyboard: Enter = submit, N = next position (after the result), Backspace = take back.
  useEffect(() => {
    if (result) nextRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (result && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        nextPosition();
      } else if (phase === "calculating" && e.key === "Enter" && complete && t?.tagName !== "BUTTON") {
        e.preventDefault();
        void submit();
      } else if (phase === "calculating" && e.key === "Backspace") {
        e.preventDefault();
        takeBack();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, phase, complete, nextPosition, submit, takeBack]);

  const startColor = pos ? new Chess(pos.fen).turn() : "w";
  const raiseTo = suggestedCalcGoal(stats.goal);
  const rates = sideRatesText({ ownMatched: stats.ownMatched, ownTotal: stats.ownTotal, oppMatched: stats.oppMatched, oppTotal: stats.oppTotal });
  const lastRun = grade?.run ?? 0;
  const level = flameLevel(lastRun);
  const shown = grade ? divergenceEvals(grade) : null;
  const dv = grade?.divergence ?? null;
  const dvColor = dv ? (new Chess(dv.fen).turn() as "w" | "b") : "w";
  const matchSet = useMemo(() => new Set(dv?.result.matchIndexes ?? []), [dv]);
  const board = useMemo(() => new Chess(calc?.fen ?? undefined), [calc?.fen]);
  const yourSans = calc?.plies.map((p) => p.san) ?? [];
  const yourLine = calc ? formatPv(calc.startFen, yourSans, 7) : "";
  const engineLabels = grade && calc ? plyLabels(calc.startFen, grade.engineSans) : [];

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
          <span data-testid="calc-status" className="text-sm font-semibold text-slate-100">{calc ? calcStatusText(calc) : "Loading…"}</span>
          {pos && <span>{SOURCE_TEXT[pos.source]}</span>}
        </div>
        <Chessboard game={board} onMove={handleMove} isFlipped={startColor === "b"} theme={theme} lastMove={lastMove} interactive={phase === "calculating" && !complete} />
        <p className="w-full text-sm text-slate-200 text-center min-h-10 font-mono px-2" data-testid="your-line" aria-label="Your moves so far">
          {yourLine || (phase === "calculating" ? <span className="text-slate-500 font-sans text-xs">Play {len} plies for both sides: your move, your opponent's best reply, your response… No feedback until you submit.</span> : "")}
        </p>
        <div className="flex items-center gap-2 min-h-9">
          <button type="button" onClick={takeBack} disabled={phase !== "calculating" || !calc || calc.plies.length === 0} className={BTN}>
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" /> Take back <kbd className="ml-1 text-[10px] opacity-70 border border-white/30 rounded px-1">Backspace</kbd>
          </button>
          <button type="button" onClick={() => void submit()} disabled={phase !== "calculating" || !complete} className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-default text-white text-xs font-semibold rounded-lg border border-emerald-500/50 flex items-center gap-1.5 cursor-pointer">
            <Send className="w-3.5 h-3.5" aria-hidden="true" /> Submit line <kbd className="ml-1 text-[10px] opacity-70 border border-white/30 rounded px-1">Enter</kbd>
          </button>
        </div>
        <p className="text-[11px] text-slate-500 text-center min-h-4" data-testid="source-note">{sourceNote}</p>
        <div className="sr-only" role="status" aria-live="polite">{announce}</div>
      </div>

      <div className="lg:col-span-5 flex flex-col gap-3.5 w-full min-w-0">
        <div className="bg-[#151822] p-3 rounded-xl border border-[#2b3142] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2" aria-live="polite">
              <Flame className={`w-7 h-7 ${FLAME_COLOR[level]} ${level >= 2 ? "drop-shadow-[0_0_6px_rgba(251,146,60,0.7)]" : ""}`} aria-hidden="true" />
              <div>
                <div className="text-lg font-bold text-slate-100 leading-none">{result ? lastRun : 0}<span className="sr-only"> plies in a row in the last submitted line</span></div>
                <div className="text-[11px] text-slate-400">plies in a row, last line</div>
              </div>
            </div>
            <div className="text-right text-xs text-slate-300">
              <div className="font-semibold" data-testid="goal-progress">Goal: {calcGoalText(stats.goal)}</div>
              <div className="text-slate-400">Longest run: {plyText(stats.best)} · Today {stats.todayLines} {stats.todayLines === 1 ? "line" : "lines"}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span id="cl-len-label" className="text-slate-300">Length</span>
              <div role="radiogroup" aria-labelledby="cl-len-label" className="flex items-center rounded-lg border border-[#30384c] overflow-hidden">
                {CALC_LENGTHS.map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={len === n} onClick={() => chooseLen(n)} className={`px-2.5 py-1 font-semibold cursor-pointer ${len === n ? "bg-emerald-700 text-white" : "bg-[#212634] text-slate-300 hover:bg-[#2b3245]"}`}>{n}</button>
                ))}
              </div>
              <span className="text-slate-400">plies</span>
            </div>
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input type="checkbox" className="accent-emerald-500 w-4 h-4" checked={stats.strict} onChange={(e) => update({ ...stats, strict: e.target.checked })} />
              Strict: top move only
            </label>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span id="cl-goal-label" className="text-slate-300">Goal</span>
            <div role="group" aria-labelledby="cl-goal-label" className="flex items-center rounded-lg border border-[#30384c] overflow-hidden">
              <button type="button" aria-label="Lower goal" disabled={stats.goal <= 1} onClick={() => update({ ...stats, goal: clampCalcGoal(stats.goal - 1) })} className="px-2.5 py-1 bg-[#212634] hover:bg-[#2b3245] disabled:opacity-40 cursor-pointer">-</button>
              <span className="px-2.5 py-1 font-mono text-slate-100 min-w-8 text-center" aria-live="polite">{stats.goal}</span>
              <button type="button" aria-label="Raise goal" disabled={stats.goal >= CALC_MAX_GOAL} onClick={() => update({ ...stats, goal: clampCalcGoal(stats.goal + 1) })} className="px-2.5 py-1 bg-[#212634] hover:bg-[#2b3245] disabled:opacity-40 cursor-pointer">+</button>
            </div>
            <span className="text-slate-400">{stats.goal === 1 ? "ply" : "plies"} in a row</span>
          </div>
          <p className="text-[11px] text-slate-500 min-h-[3.75rem]" data-testid="calc-stats">
            {stats.strict ? "Only the engine's first choice counts." : "Any move within 0.15 pawns of the engine's best counts."}{" "}
            All time: {stats.totalLines} {stats.totalLines === 1 ? "line" : "lines"}, {matchPercent(stats.ownMatched + stats.oppMatched, stats.ownTotal + stats.oppTotal)} of judged plies matched. Goals today: {stats.todayGoals}.
            {rates ? ` ${rates}.` : ""}{" "}
            By length: {([3, 5, 7] as const).map((n) => `${n}: ${stats.byLen[String(n) as "3" | "5" | "7"].lines}`).join(" · ")}.
          </p>
        </div>

        <div className="min-h-[430px] flex flex-col gap-2.5">
          {phase === "loading" && <div className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Picking a position…</div>}
          {phase === "calculating" && (
            <div className="rounded-xl border border-[#2b3142] bg-[#151822] p-3 text-xs text-slate-300 flex flex-col gap-1.5" data-testid="calc-help">
              <div className="font-semibold text-slate-100">Calculate {len} plies</div>
              <div>Play the best moves you can find for both sides, alternately. Nothing is checked until you press Submit line, and you can take moves back.</div>
              <div>Your line is scored by the unbroken run of plies that match the engine from ply 1.</div>
            </div>
          )}
          {phase === "checking" && (
            <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 text-sm text-slate-300 flex items-center gap-2" role="status">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400" /> {checkLabel}
            </div>
          )}
          {phase === "unavailable" && (
            <div className="bg-amber-950/40 border border-amber-700/50 rounded-xl p-4 text-sm text-amber-200 flex flex-col gap-2" role="alert">
              <div className="flex items-center gap-2 font-semibold"><AlertTriangle className="w-4 h-4" /> Stockfish is not available</div>
              <p className="text-xs">Your line needs a live engine search to be judged, and the engine could not run. Nothing was counted.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => void submit()} className={BTN}>Check again</button>
                <button type="button" onClick={nextPosition} className={BTN}>Skip</button>
              </div>
            </div>
          )}
          {result && grade && calc && (
            <div className={`rounded-xl border p-4 flex flex-col gap-3 ${grade.divergence ? "bg-[#151822] border-[#2b3142]" : "bg-emerald-950/30 border-emerald-700/50"}`}>
              <div role="status" aria-live="polite" className="flex items-center gap-2">
                {grade.divergence ? <X className="w-5 h-5 text-rose-400 shrink-0" aria-hidden="true" /> : <Check className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />}
                <div className="font-bold text-slate-100" data-testid="calc-headline">{calcHeadline(grade)}</div>
              </div>
              <div className="flex flex-col gap-1.5" data-testid="line-compare">
                <div className="text-[11px] uppercase tracking-wide text-slate-500">Your line</div>
                <ol className="flex flex-wrap gap-1.5" aria-label="Your line, ply by ply">
                  {grade.plies.map((p) => (
                    <li key={p.ply} className={`text-xs font-mono rounded px-1.5 py-0.5 border flex items-center gap-1 ${CHIP[!p.graded ? "skip" : p.matched ? "match" : "miss"]} ${dv && p.ply === dv.ply ? "ring-1 ring-rose-400" : ""}`}>
                      {p.label}
                      {!p.graded ? <><Minus className="w-3 h-3" aria-hidden="true" /><span className="sr-only">not graded</span></> : p.matched ? <><span aria-hidden="true">✓</span><span className="sr-only">match</span></> : <><span aria-hidden="true">✗</span><span className="sr-only">divergence</span></>}
                    </li>
                  ))}
                </ol>
                <div className="text-[11px] uppercase tracking-wide text-slate-500 mt-1">Engine's best line</div>
                <ol className="flex flex-wrap gap-1.5" aria-label="Engine's best line, ply by ply">
                  {engineLabels.map((p, i) => (
                    <li key={i} className={`text-xs font-mono rounded px-1.5 py-0.5 border ${CHIP[i < grade.sharedPlies ? "shared" : "engine"]} ${dv && i + 1 === dv.ply ? "ring-1 ring-sky-400" : ""}`}>
                      {p.label}{i < grade.sharedPlies && <span className="sr-only"> (same as yours)</span>}
                    </li>
                  ))}
                </ol>
                {dv && <div className="text-[11px] text-slate-400">Plies after ply {dv.ply} are not graded: the position differs from the engine's line.</div>}
              </div>
              {calcMissNote(grade) && <div className="text-xs text-slate-300" data-testid="miss-note">{calcMissNote(grade)}</div>}
              {dv && dv.result.lines.length > 0 && (
                <>
                  <div className="text-[11px] uppercase tracking-wide text-slate-500">Engine's top moves at ply {dv.ply}</div>
                  <ol className="flex flex-col gap-1.5" aria-label="Engine's top moves at the divergence">
                    {dv.result.lines.map((l, i) => (
                      <li key={l.uci} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm border ${i === dv.result.playedIndex ? "border-emerald-500/60 bg-emerald-900/20" : "border-[#2b3142] bg-[#1a1e2b]"}`}>
                        <span className="flex items-center gap-2 min-w-0"><span className="text-slate-500 text-xs w-4">{i + 1}.</span><span className="font-semibold text-slate-100 truncate">{l.san}</span></span>
                        <span className="flex items-center gap-1.5 flex-wrap justify-end">
                          {i === dv.result.playedIndex && <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-900/60 text-sky-200 border border-sky-700/50">You</span>}
                          {matchSet.has(i) && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/60 text-emerald-200 border border-emerald-700/50">{i === 0 ? "Top" : "Match"}</span>}
                          <span className="font-mono text-xs text-slate-300">{formatMoverEval(l, dvColor)}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                  {shown && shown.playedCp !== null && (
                    <div className="text-xs text-slate-300" data-testid="your-move-eval">
                      Your move: <span className="font-semibold">{dv.san}</span> ({formatMoverEval({ cp: dvColor === "w" ? shown.playedCp : -shown.playedCp, mate: null }, dvColor)}
                      {shown.alsoBest ? ", also best" : `, best ${formatMoverEval({ cp: dvColor === "w" ? shown.bestCp : -shown.bestCp, mate: null }, dvColor)}`}).
                    </div>
                  )}
                </>
              )}
              <div className="text-xs text-slate-300" data-testid="side-counters">
                This line: your moves {grade.own.matched} of {grade.own.total} · opponent's replies {grade.opp.matched} of {grade.opp.total}
              </div>
              {goalPromptBox}
              <button ref={nextRef} type="button" onClick={nextPosition} className="self-start px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold rounded-lg border border-emerald-500/50 flex items-center gap-1.5 cursor-pointer">
                Next position <ChevronRight className="w-4 h-4" aria-hidden="true" />
                <kbd className="ml-1 text-[10px] opacity-70 border border-white/30 rounded px-1">N</kbd>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
