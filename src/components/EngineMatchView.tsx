import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Flame, Loader2, ChevronRight, Check, X, Target, AlertTriangle } from "lucide-react";
import { Chessboard } from "./Chessboard";
import { gameStore } from "../services/gameStore";
import { coachBoards } from "../services/coachContext";
import { logPractice } from "../services/practiceLog";
import { EngineCancelled } from "../engine/stockfishService";
import { soundManager } from "../audio/soundManager";
import { analyzeWithStockfish } from "../services/engineMatchLive";
import {
  addRecent, advanceLine, chainPosition, clampGoal, createLineCache, displayEvals, loadRecent, loadStats, MAX_GOAL, pickEngineMatchPositions, recordGuess,
  resolveGuess, saveRecent, saveStats, suggestedGoal, vetPosition, type EngineMatchPosition, type EngineMatchStats, type GuessResult, type PickGame, type PickPuzzle,
} from "../services/engineMatch";
import { ENGINE_MATCH_BOARD_SIZE, flameLevel, formatMoverEval, formatPv, matchPercent, progressText, resultHeadline, sideToMoveLabel } from "../services/engineMatchDisplay";
import { buildEngineMatchRound, engineMatchRounds } from "../services/engineMatchCoach";
import type { BoardTheme } from "../types/chess";

interface Props {
  theme: BoardTheme;
}

type Phase = "loading" | "asking" | "checking" | "answered" | "unavailable";

const SOURCE_TEXT: Record<EngineMatchPosition["source"], string> = {
  game: "From your games",
  puzzle: "From the puzzle bank",
  opening: "Opening position",
};
const FLAME_COLOR = ["text-slate-500", "text-amber-400", "text-orange-400", "text-red-400"];

const MAX_SKIPS = 20;

interface BankRow {
  i: string;
  f: string;
  t: string;
}

export const EngineMatchView: React.FC<Props> = ({ theme }) => {
  const [stats, setStats] = useState<EngineMatchStats>(() => loadStats());
  const [streak, setStreak] = useState(0);
  const [phase, setPhase] = useState<Phase>("loading");
  const [pos, setPos] = useState<EngineMatchPosition | null>(null);
  const [game, setGame] = useState<Chess>(() => new Chess());
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [playedSan, setPlayedSan] = useState("");
  const [result, setResult] = useState<GuessResult | null>(null);
  const [chain, setChain] = useState<{ replySan: string; next: EngineMatchPosition } | null>(null);
  const [goalPrompt, setGoalPrompt] = useState(false);

  const queue = useRef<EngineMatchPosition[]>([]);
  const sources = useRef<{ games: PickGame[]; bank: PickPuzzle[] } | null>(null);
  const recent = useRef<string[]>(loadRecent());
  const cache = useRef(createLineCache());
  const token = useRef(0);
  const shownAt = useRef(0);
  const depth = useRef(0);
  const nextRef = useRef<HTMLButtonElement>(null);
  const statsRef = useRef(stats);
  const streakRef = useRef(streak);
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
    const g = new Chess(p.fen);
    shownAt.current = Date.now();
    setPos(p);
    setGame(g);
    setLastMove(null);
    setResult(null);
    setChain(null);
    setPlayedSan("");
    setPhase("asking");
  }, []);

  const refill = useCallback(() => {
    const src = sources.current ?? { games: [], bank: [] };
    queue.current = pickEngineMatchPositions(src.games, src.bank, { seed: (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0, recent: recent.current });
  }, []);

  /**
   * Show `p` once a live MultiPV 3 search confirms it has a clear best move; otherwise move silently to the next
   * queued position (nothing is counted). Up to MAX_SKIPS positions are tried; when the engine cannot run the
   * position is shown as is (the guess then reports "Stockfish is not available").
   */
  const present = useCallback(async (first: EngineMatchPosition, fromQueue: boolean) => {
    const my = ++token.current;
    setPhase("loading");
    let p: EngineMatchPosition | undefined = first;
    for (let tries = 0; p; tries++) {
      let status: "clear" | "unclear" | "unavailable" = "unavailable";
      try {
        status = (await vetPosition(p.fen, analyzeWithStockfish, cache.current)).status;
      } catch (e) {
        if (e instanceof EngineCancelled) return;
      }
      if (my !== token.current) return;
      if (status !== "unclear" || tries >= MAX_SKIPS) break;
      if (!queue.current.length) refill();
      p = queue.current.shift();
      fromQueue = true;
    }
    if (!p) return;
    if (fromQueue) {
      recent.current = addRecent(recent.current, p.id);
      saveRecent(recent.current);
      depth.current = 0;
    }
    show(p);
  }, [refill, show]);

  const nextPosition = useCallback(() => {
    if (!queue.current.length) refill();
    const p = queue.current.shift();
    if (!p) return;
    setGoalPrompt(false);
    void present(p, true);
  }, [refill, present]);

  // Load the user's analysed games and the offline puzzle bank once.
  useEffect(() => {
    let dead = false;
    void (async () => {
      let games: PickGame[] = [];
      try {
        games = (await gameStore.all()).filter((g) => g.analysis).map((g) => ({ id: g.id, playerColor: g.playerColor, analysis: g.analysis }));
      } catch {
        /* no archive: puzzle and opening positions only */
      }
      let bank: PickPuzzle[] = [];
      try {
        bank = ((await import("../data/puzzleBank.json")).default as BankRow[]).map((b) => ({ id: b.i, fen: b.f, theme: b.t }));
      } catch {
        /* bank unavailable: own games and openings only */
      }
      if (dead) return;
      sources.current = { games, bank };
      nextPosition();
    })();
    return () => {
      dead = true;
    };
  }, [nextPosition]);

  // The coach may see the board and the round only once the guess is in (it must not see the engine's answer first).
  const answered = phase === "answered";
  const coachFen = pos?.fen ?? "";
  const coachColor = pos ? (new Chess(pos.fen).turn() === "b" ? "b" : "w") : "w";
  useEffect(() => {
    if (!answered || !pos || !result) return undefined;
    const clearBoard = coachBoards.publish("engine-match", { fen: coachFen, movesSan: [], orientation: coachColor, label: "Engine match", threadId: pos.id });
    const clearRound = engineMatchRounds.publish(buildEngineMatchRound({ fen: coachFen, playedSan, result, strict: stats.strict, streak, goal: stats.goal }));
    return () => {
      clearBoard();
      clearRound();
    };
  }, [answered, pos, result, playedSan, stats.strict, stats.goal, streak, coachFen, coachColor]);

  const color = pos ? new Chess(pos.fen).turn() : "w";

  const handleMove = ({ from, to, promotion }: { from: string; to: string; promotion?: string }) => {
    if (!pos || phase !== "asking") return;
    const base = new Chess(pos.fen);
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
    const my = ++token.current;
    setGame(new Chess(base.fen()));
    setLastMove({ from: m.from, to: m.to });
    setPlayedSan(m.san);
    setPhase("checking");
    const ms = Date.now() - shownAt.current;
    resolveGuess({ fen: pos.fen, played: { uci, san: m.san }, stored: pos.lines, strict: stats.strict, analyze: analyzeWithStockfish, cache: cache.current })
      .then((r) => {
        if (my !== token.current) return;
        setResult(r);
        if (r.status === "engine_unavailable") {
          setPhase("unavailable");
          return;
        }
        const rec = recordGuess(statsRef.current, streakRef.current, r.matched, pos.phase);
        update(rec.stats);
        setStreak(rec.streak);
        setGoalPrompt(rec.goalReached);
        logPractice("engine_match", { matched: r.matched, strict: stats.strict, goal: stats.goal, streak: rec.streak, source: pos.source, phase: pos.phase, ms });
        const step = r.matched ? advanceLine(pos.fen, uci, r.replyUci) : null;
        setChain(step ? { replySan: step.replySan, next: chainPosition(pos, step, ++depth.current) } : null);
        setPhase("answered");
        if (r.matched) soundManager.playMove();
      })
      .catch((e) => {
        if (my !== token.current || e instanceof EngineCancelled) return;
        setPhase("unavailable");
      });
  };

  const tryAgain = () => {
    if (pos) show(pos);
  };

  const goOn = useCallback(() => {
    setGoalPrompt(false);
    if (chain) void present(chain.next, false);
    else nextPosition();
  }, [chain, present, nextPosition]);

  // Keyboard: Enter or N moves on once answered (unless typing in a field).
  useEffect(() => {
    if (!answered) return;
    nextRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        goOn();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [answered, goOn]);

  const skip = () => {
    if (phase === "asking") nextPosition();
  };

  const raiseTo = suggestedGoal(stats.goal);
  const level = flameLevel(streak);
  const matchSet = useMemo(() => new Set(result?.matchIndexes ?? []), [result]);
  const shown = result ? displayEvals(result.bestCp, result.playedCp) : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full max-w-6xl mx-auto items-start overflow-x-clip" style={{ "--board-size": ENGINE_MATCH_BOARD_SIZE } as React.CSSProperties}>
      <div className="lg:col-span-7 flex flex-col items-center gap-2">
        <div className="w-full flex items-center justify-between text-xs text-slate-400 px-1">
          <span data-testid="side-to-move">{sideToMoveLabel(pos ? game.fen() : null)}</span>
          {pos && <span>{SOURCE_TEXT[pos.source]}{pos.id.includes("+") ? " · continuing the line" : ""}</span>}
        </div>
        <Chessboard game={game} onMove={handleMove} isFlipped={color === "b"} theme={theme} lastMove={lastMove} interactive={phase === "asking"} />
        {phase === "asking" && (
          <p className="text-xs text-slate-400 text-center">Play the move you think Stockfish would choose.</p>
        )}
      </div>

      <div className="lg:col-span-5 flex flex-col gap-3.5 w-full min-w-0">
        <div className="bg-[#151822] p-3 rounded-xl border border-[#2b3142] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2" aria-live="polite">
              <Flame className={`w-7 h-7 ${FLAME_COLOR[level]} ${level >= 2 ? "drop-shadow-[0_0_6px_rgba(251,146,60,0.7)]" : ""}`} aria-hidden="true" />
              <div>
                <div className="text-lg font-bold text-slate-100 leading-none">{streak}<span className="sr-only"> matches in a row</span></div>
                <div className="text-[11px] text-slate-400">current streak</div>
              </div>
            </div>
            <div className="text-right text-xs text-slate-300">
              <div className="font-semibold" data-testid="goal-progress">{progressText(streak, stats.goal)}</div>
              <div className="text-slate-400">Best {stats.best} · Today {stats.todayMatches}</div>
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
            </div>
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input type="checkbox" className="accent-emerald-500 w-4 h-4" checked={stats.strict} onChange={(e) => update({ ...stats, strict: e.target.checked })} />
              Strict: top move only
            </label>
          </div>
          <p className="text-[11px] text-slate-500">
            {stats.strict ? "Only the engine's first choice counts." : "Any move within 0.15 pawns of the engine's best counts."}{" "}
            All time: {stats.totalMatches} / {stats.totalGuesses} ({matchPercent(stats.totalMatches, stats.totalGuesses)}).
          </p>
        </div>

        {phase === "loading" && <div className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Picking a position…</div>}

        {phase === "checking" && (
          <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 text-sm text-slate-300 flex items-center gap-2" role="status">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" /> Asking Stockfish about {playedSan}…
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

        {phase === "answered" && result && (
          <div className={`rounded-xl border p-4 flex flex-col gap-3 ${result.matched ? "bg-emerald-950/30 border-emerald-700/50" : "bg-[#151822] border-[#2b3142]"}`}>
            <div role="status" aria-live="polite" className="flex items-center gap-2">
              {result.matched ? <Check className="w-5 h-5 text-emerald-400" aria-hidden="true" /> : <X className="w-5 h-5 text-rose-400" aria-hidden="true" />}
              <div>
                <div className="font-bold text-slate-100">{resultHeadline(result.matched, result.playedIndex === 0)}</div>
                <div className="text-xs text-slate-400">You played {playedSan}.{result.searched ? " Checked live with Stockfish." : ""}</div>
              </div>
            </div>
            <ol className="flex flex-col gap-1.5" aria-label="Engine's top moves">
              {result.lines.map((l, i) => (
                <li key={l.uci} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm border ${i === result.playedIndex ? "border-emerald-500/60 bg-emerald-900/20" : "border-[#2b3142] bg-[#1a1e2b]"}`}>
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="text-slate-500 text-xs w-4">{i + 1}.</span>
                    <span className="font-semibold text-slate-100 truncate">{l.san}</span>
                  </span>
                  <span className="flex items-center gap-1.5 flex-wrap justify-end">
                    {i === result.playedIndex && <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-900/60 text-sky-200 border border-sky-700/50">You</span>}
                    {matchSet.has(i) && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/60 text-emerald-200 border border-emerald-700/50">{i === 0 ? "Top" : "Match"}</span>}
                    <span className="font-mono text-xs text-slate-300">{formatMoverEval(l, color)}</span>
                  </span>
                </li>
              ))}
            </ol>
            {shown && shown.playedCp !== null && (
              <div className="text-xs text-slate-300" data-testid="your-move-eval">
                Your move: <span className="font-semibold">{playedSan}</span> ({formatMoverEval({ cp: color === "w" ? shown.playedCp : -shown.playedCp, mate: null }, color)}
                {shown.alsoBest ? (result.playedIndex === 0 ? ", the top move" : ", also best") : `, best ${formatMoverEval({ cp: color === "w" ? shown.bestCp : -shown.bestCp, mate: null }, color)}`}).
              </div>
            )}
            {result.lines[0] && pos && formatPv(pos.fen, result.lines[0].pvSan) && (
              <div className="text-xs text-slate-400" data-testid="engine-line">
                Engine line: <span className="font-mono text-slate-300">{formatPv(pos.fen, result.lines[0].pvSan)}</span>
              </div>
            )}
            {result.matched && chain && <div className="text-xs text-emerald-300">The engine's line continues: it replies {chain.replySan}. Keep the streak going.</div>}
            {result.matched && !chain && <div className="text-xs text-slate-400">That line ends here. Next, a fresh position.</div>}

            {goalPrompt && (
              <div className="rounded-lg border border-amber-600/50 bg-amber-950/30 p-3 text-sm text-amber-100 flex flex-col gap-2">
                <div className="font-semibold flex items-center gap-1.5"><Target className="w-4 h-4" aria-hidden="true" /> Goal reached! {raiseTo ? `Raise it to ${raiseTo}?` : "That is the top goal."}</div>
                {raiseTo && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => { update({ ...stats, goal: raiseTo }); setGoalPrompt(false); }} className="px-3 py-1.5 bg-amber-700 hover:bg-amber-600 text-white text-xs font-semibold rounded-lg cursor-pointer">Raise to {raiseTo}</button>
                    <button type="button" onClick={() => setGoalPrompt(false)} className="px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] text-slate-200 text-xs font-semibold rounded-lg border border-[#30384c] cursor-pointer">Keep {stats.goal}</button>
                  </div>
                )}
              </div>
            )}

            <button ref={nextRef} type="button" onClick={goOn} className="self-start px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold rounded-lg border border-emerald-500/50 flex items-center gap-1.5 cursor-pointer">
              {chain ? "Continue the line" : "Next position"} <ChevronRight className="w-4 h-4" aria-hidden="true" />
              <kbd className="ml-1 text-[10px] opacity-70 border border-white/30 rounded px-1">N</kbd>
            </button>
          </div>
        )}

        {phase === "asking" && (
          <button type="button" onClick={skip} className="self-start text-xs text-slate-400 hover:text-slate-200 underline cursor-pointer">Skip this position</button>
        )}
      </div>
    </div>
  );
};
