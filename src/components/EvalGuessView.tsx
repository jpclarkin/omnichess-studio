import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Flame, Loader2, ChevronRight, Check, X, Target, AlertTriangle } from "lucide-react";
import { Chessboard } from "./Chessboard";
import { gameStore } from "../services/gameStore";
import { coachBoards } from "../services/coachContext";
import { logPractice } from "../services/practiceLog";
import { EngineCancelled } from "../engine/stockfishService";
import { analyzeEvalWithStockfish } from "../services/evalGuessLive";
import {
  addRecent, bandLabel, BANDS, biasSummary, clampGuessPawns, createTruthCache, describeTruth, findVettedPosition, formatPawns, formatTruth, loadRecent, loadStats, parsePawnInput,
  pickEvalPositions, PRECISE_MAX_PAWNS, PRECISE_STEP, recordEvalGuess, saveRecent, saveStats, scorePrecise, scoreQuick, teachingLine, totalGuesses, vetEvalPosition,
  type Band, type EvalPosition, type EvalGuessStats, type EvalTruth, type InputMode, type Streaks, type Outcome,
} from "../services/evalGuess";
import { buildEvalGuessRound, evalGuessRounds, type EvalGuessRound } from "../services/evalGuessCoach";
import { BAND_STYLE, bandForKey, RESULT_HEADLINE } from "../services/evalGuessDisplay";
import { engineBoardSize, flameLevel, formatPv, guessGoalText, sideToMoveLabel } from "../services/engineMatchDisplay";
import { clampGoal, MAX_GOAL, suggestedGoal, type PickGame, type PickPuzzle } from "../services/engineMatch";
import type { BoardTheme } from "../types/chess";

type Phase = "loading" | "asking" | "answered" | "unavailable";
type Result = EvalGuessRound["result"];

interface Answer {
  result: Result;
  score: number;
  guessedBand: Band;
  guessPawns?: number;
}
interface BankRow { i: string; f: string; t: string }

const SOURCE_TEXT = { game: "From your games", puzzle: "From the puzzle bank", opening: "Opening position" } as const;
const FLAME_COLOR = ["text-slate-500", "text-amber-400", "text-orange-400", "text-red-400"];
const BTN = "px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] text-slate-100 text-xs font-semibold rounded-lg border border-[#30384c] cursor-pointer";

export const EvalGuessView: React.FC<{ theme: BoardTheme }> = ({ theme }) => {
  const [stats, setStats] = useState<EvalGuessStats>(() => loadStats());
  const [streaks, setStreaks] = useState<Streaks>({ exact: 0, within: 0 });
  const [phase, setPhase] = useState<Phase>("loading");
  const [pos, setPos] = useState<EvalPosition | null>(null);
  const [truth, setTruth] = useState<EvalTruth | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [pawns, setPawns] = useState(0);
  const [rawPawns, setRawPawns] = useState("0");
  const [goalPrompt, setGoalPrompt] = useState(false);

  const queue = useRef<EvalPosition[]>([]);
  const sources = useRef<{ games: PickGame[]; bank: PickPuzzle[] } | null>(null);
  const recent = useRef<string[]>(loadRecent());
  const cache = useRef(createTruthCache());
  const token = useRef(0);
  const shownAt = useRef(0);
  const nextRef = useRef<HTMLButtonElement>(null);
  const statsRef = useRef(stats);
  const streaksRef = useRef(streaks);
  useEffect(() => {
    statsRef.current = stats;
    streaksRef.current = streaks;
  });

  const update = (s: EvalGuessStats) => {
    setStats(s);
    saveStats(s);
  };

  const refill = useCallback(() => {
    const src = sources.current ?? { games: [], bank: [] };
    queue.current = pickEvalPositions(src.games, src.bank, { seed: (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0, recent: recent.current });
  }, []);

  /** Show the next position that passes live vetting; unstable ones are skipped silently, nothing is counted for them. */
  const nextPosition = useCallback(async () => {
    const my = ++token.current;
    setGoalPrompt(false);
    setPhase("loading");
    let refilled = false;
    const next = () => {
      if (!queue.current.length && !refilled) {
        refilled = true;
        refill();
      }
      return queue.current.shift();
    };
    try {
      const r = await findVettedPosition(next, (p) => vetEvalPosition(p.fen, analyzeEvalWithStockfish, { knownCp: p.knownCp, cache: cache.current }), () => my !== token.current);
      if (my !== token.current || r.status === "cancelled") return;
      if (r.status !== "ok") {
        setPhase("unavailable");
        return;
      }
      recent.current = addRecent(recent.current, r.position.id);
      saveRecent(recent.current);
      shownAt.current = Date.now();
      setPos(r.position);
      setTruth(r.truth);
      setAnswer(null);
      setPawns(0);
      setRawPawns("0");
      setPhase("asking");
    } catch (e) {
      if (my !== token.current || e instanceof EngineCancelled) return;
      setPhase("unavailable");
    }
  }, [refill]);

  useEffect(() => {
    let dead = false;
    void (async () => {
      let games: PickGame[] = [];
      try {
        games = (await gameStore.all()).filter((g) => g.analysis).map((g) => ({ id: g.id, playerColor: g.playerColor, analysis: g.analysis }));
      } catch {
        /* no archive */
      }
      let bank: PickPuzzle[] = [];
      try {
        bank = ((await import("../data/puzzleBank.json")).default as BankRow[]).map((b) => ({ id: b.i, fen: b.f, theme: b.t }));
      } catch {
        /* bank unavailable */
      }
      if (dead) return;
      sources.current = { games, bank };
      void nextPosition();
    })();
    const tok = token;
    return () => {
      dead = true;
      tok.current++;
    };
  }, [nextPosition]);

  const game = useMemo(() => new Chess(pos?.fen ?? undefined), [pos]);

  const submit = useCallback((mode: InputMode, guessBand: Band, guessPawns?: number) => {
    if (phase !== "asking" || !pos || !truth) return;
    let outcome: Outcome;
    let ans: Answer;
    let signed: number | undefined;
    if (mode === "quick") {
      const q = scoreQuick(guessBand, truth.cp);
      outcome = q.result === "correct" ? "exact" : q.result === "close" ? "near" : "off";
      ans = { result: q.result, score: q.score, guessedBand: guessBand };
    } else {
      const pr = scorePrecise(guessPawns ?? 0, truth.cp);
      outcome = pr.result === "hit" ? "exact" : pr.near ? "near" : "off";
      ans = { result: pr.result, score: pr.score, guessedBand: pr.guessedBand, guessPawns };
      signed = (guessPawns ?? 0) - pr.truth;
    }
    const rec = recordEvalGuess(statsRef.current, streaksRef.current, { mode, outcome, guessedBand: ans.guessedBand, actualBand: truth.band, signedErrorPawns: signed, phase: pos.phase, source: pos.source });
    update(rec.stats);
    setStreaks(rec.streaks);
    setGoalPrompt(rec.goalReached);
    setAnswer(ans);
    setPhase("answered");
    logPractice("eval_guess", {
      mode, band: truth.band, guessedBand: ans.guessedBand, ...(ans.guessPawns !== undefined ? { guessPawns: ans.guessPawns } : {}), truthPawns: truth.cp / 100,
      result: ans.result, streak: rec.streaks.exact, source: pos.source, phase: pos.phase, ms: Date.now() - shownAt.current,
    });
  }, [phase, pos, truth]);

  // The coach may see the board and the round only once the answer is in.
  const answered = phase === "answered";
  const round = useMemo(
    () => (answered && pos && truth && answer
      ? buildEvalGuessRound({ fen: pos.fen, mode: stats.inputMode, guessedBand: answer.guessedBand, guessPawns: answer.guessPawns, truth, result: answer.result })
      : null),
    [answered, pos, truth, answer, stats.inputMode],
  );
  useEffect(() => {
    if (!round || !pos) return undefined;
    const clearBoard = coachBoards.publish("engine-match", { fen: pos.fen, movesSan: [], orientation: "w", label: "Eval guess", threadId: pos.id });
    const clearRound = evalGuessRounds.publish(round);
    return () => {
      clearBoard();
      clearRound();
    };
  }, [round, pos]);

  // Keyboard: 1-7 answer (Quick), N next once answered; never while typing in a field.
  useEffect(() => {
    if (answered) nextRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (answered && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        void nextPosition();
      } else if (phase === "asking" && stats.inputMode === "quick") {
        const b = bandForKey(e.key);
        if (b !== null) {
          e.preventDefault();
          submit("quick", b);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [answered, phase, stats.inputMode, submit, nextPosition]);

  const raiseTo = suggestedGoal(stats.goal);
  const level = flameLevel(streaks.exact);
  const total = totalGuesses(stats);
  const ok = answer?.result === "correct" || answer?.result === "hit";
  const head = answer ? RESULT_HEADLINE[answer.result] : "";
  const guessText = answer ? (stats.inputMode === "precise" && answer.guessPawns !== undefined ? `${formatPawns(answer.guessPawns)} pawns` : bandLabel(answer.guessedBand)) : "";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full max-w-6xl mx-auto items-start overflow-x-clip" style={{ "--board-size": engineBoardSize("eval") } as React.CSSProperties}>
      <div className="lg:col-span-7 flex flex-col items-center gap-2">
        <div className="w-full flex items-center justify-between text-xs text-slate-400 px-1">
          <span data-testid="side-to-move">{sideToMoveLabel(pos ? pos.fen : null)}</span>
          {pos && <span>{SOURCE_TEXT[pos.source]}</span>}
        </div>
        <Chessboard game={game} onMove={() => undefined} isFlipped={false} theme={theme} interactive={false} />
        <p className="text-xs text-slate-400 text-center min-h-4">{phase === "asking" ? "Who is better, and by how much? White is at the bottom." : ""}</p>
      </div>

      <div className="lg:col-span-5 flex flex-col gap-3.5 w-full min-w-0">
        <div className="bg-[#151822] p-3 rounded-xl border border-[#2b3142] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Flame className={`w-7 h-7 ${FLAME_COLOR[level]}`} aria-hidden="true" />
              <div>
                <div className="text-lg font-bold text-slate-100 leading-none">{streaks.exact}<span className="sr-only"> exact answers in a row</span></div>
                <div className="text-[11px] text-slate-400">exact streak · within one: {streaks.within}</div>
              </div>
            </div>
            <div className="text-right text-xs text-slate-300">
              <div className="font-semibold" data-testid="goal-progress">{guessGoalText(streaks.exact, stats.goal)}</div>
              <div className="text-slate-400">Best {stats.best} · Today {stats.today}</div>
            </div>
          </div>
          <div className="h-1.5 w-full bg-[#202534] rounded-full overflow-hidden" role="progressbar" aria-label="Goal progress" aria-valuemin={0} aria-valuemax={stats.goal} aria-valuenow={Math.min(streaks.exact, stats.goal)}>
            <div className="h-full bg-gradient-to-r from-emerald-600 to-teal-400 transition-all" style={{ width: `${(Math.min(streaks.exact, stats.goal) / stats.goal) * 100}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span id="eg-goal-label" className="text-slate-300">Goal</span>
              <div role="group" aria-labelledby="eg-goal-label" className="flex items-center rounded-lg border border-[#30384c] overflow-hidden">
                <button type="button" aria-label="Lower goal" disabled={stats.goal <= 1} onClick={() => update({ ...stats, goal: clampGoal(stats.goal - 1) })} className="px-2.5 py-1 bg-[#212634] hover:bg-[#2b3245] disabled:opacity-40 cursor-pointer">-</button>
                <span className="px-2.5 py-1 font-mono text-slate-100 min-w-8 text-center" aria-live="polite">{stats.goal}</span>
                <button type="button" aria-label="Raise goal" disabled={stats.goal >= MAX_GOAL} onClick={() => update({ ...stats, goal: clampGoal(stats.goal + 1) })} className="px-2.5 py-1 bg-[#212634] hover:bg-[#2b3245] disabled:opacity-40 cursor-pointer">+</button>
              </div>
            </div>
            <div role="radiogroup" aria-label="Answer style" className="flex rounded-lg border border-[#30384c] overflow-hidden">
              {(["quick", "precise"] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={stats.inputMode === m} disabled={phase === "answered"} onClick={() => update({ ...stats, inputMode: m })}
                  className={`px-3 py-1 font-semibold cursor-pointer disabled:opacity-60 ${stats.inputMode === m ? "bg-emerald-700 text-white" : "bg-[#212634] text-slate-300 hover:bg-[#2b3245]"}`}>
                  {m === "quick" ? "Quick" : "Precise"}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-slate-500" data-testid="bias-summary">{biasSummary(stats)}. All time: {stats.exact} exact, {stats.close} close, {stats.off} off ({total}).</p>
        </div>

        <div className="min-h-[220px] flex flex-col gap-3">
          {phase === "loading" && <div className="text-sm text-slate-400 flex items-center gap-2" role="status"><Loader2 className="w-4 h-4 animate-spin" /> Picking a position…</div>}

          {phase === "unavailable" && (
            <div className="bg-amber-950/40 border border-amber-700/50 rounded-xl p-4 text-sm text-amber-200 flex flex-col gap-2" role="alert">
              <div className="flex items-center gap-2 font-semibold"><AlertTriangle className="w-4 h-4" aria-hidden="true" /> Stockfish is not available</div>
              <p className="text-xs">A position needs a live engine search to know its true evaluation, and the engine could not run. Nothing was counted.</p>
              <div><button type="button" onClick={() => void nextPosition()} className={BTN}>Try again</button></div>
            </div>
          )}

          {phase === "asking" && stats.inputMode === "quick" && (
            <div>
              <div id="eg-q-label" className="text-xs text-slate-300 mb-1.5">Your estimate (keys 1-7)</div>
              <div role="radiogroup" aria-labelledby="eg-q-label" className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {BANDS.map((b, i) => (
                  <button key={b} type="button" role="radio" aria-checked={false} onClick={() => submit("quick", b)}
                    className={`rounded-lg border px-1 py-2 text-[11px] leading-tight font-semibold cursor-pointer flex flex-col items-center gap-1 min-h-14 ${BAND_STYLE[b]}`}>
                    <kbd className="text-[10px] opacity-70">{i + 1}</kbd>
                    <span>{bandLabel(b)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {phase === "asking" && stats.inputMode === "precise" && (
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); const v = parsePawnInput(rawPawns).value ?? pawns; setPawns(v); setRawPawns(String(v)); submit("precise", 0, v); }}>
              <label htmlFor="eg-slider" className="text-xs text-slate-300">Your estimate in pawns, from White's view (negative = Black is better)</label>
              <input id="eg-slider" type="range" min={-PRECISE_MAX_PAWNS} max={PRECISE_MAX_PAWNS} step={PRECISE_STEP} value={pawns} onChange={(e) => { const v = clampGuessPawns(Number(e.target.value)); setPawns(v); setRawPawns(String(v)); }} className="w-full accent-emerald-500" />
              <div className="flex items-center gap-2">
                <input aria-label="Estimate in pawns" type="text" inputMode="decimal" autoComplete="off" value={rawPawns}
                  onChange={(e) => { const p = parsePawnInput(e.target.value); if (!p.valid) return; setRawPawns(e.target.value); if (p.value !== null) setPawns(p.value); }}
                  onBlur={() => setRawPawns(String(pawns))} className="w-24 bg-[#1a1e2b] border border-[#30384c] rounded-lg px-2 py-1.5 text-sm text-slate-100 font-mono" />
                <button type="submit" className="px-4 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold rounded-lg border border-emerald-500/50 cursor-pointer">Submit</button>
              </div>
            </form>
          )}

          {answered && answer && truth && pos && (
            <div className={`rounded-xl border p-4 flex flex-col gap-2.5 ${ok ? "bg-emerald-950/30 border-emerald-700/50" : "bg-[#151822] border-[#2b3142]"}`}>
              <div role="status" aria-live="polite" className="flex items-center gap-2">
                {ok ? <Check className="w-5 h-5 text-emerald-400" aria-hidden="true" /> : answer.result === "close" ? <Target className="w-5 h-5 text-amber-400" aria-hidden="true" /> : <X className="w-5 h-5 text-rose-400" aria-hidden="true" />}
                <div>
                  <div className="font-bold text-slate-100">{head}</div>
                  <div className="text-xs text-slate-400">You guessed {guessText}. Score {answer.score}.</div>
                </div>
              </div>
              <div className="text-sm text-slate-200" data-testid="truth">
                Engine: <span className="font-mono font-semibold">{formatTruth(truth)}</span> ({bandLabel(truth.band)}). {describeTruth(truth)}.
              </div>
              <div className="text-xs text-slate-300" data-testid="teaching">{teachingLine(pos.fen, truth)}</div>
              <div className="text-xs text-slate-400" data-testid="engine-line">
                Best move <span className="font-semibold text-slate-200">{truth.bestSan}</span>
                {formatPv(pos.fen, truth.pvSan, 4) && <> · line <span className="font-mono text-slate-300">{formatPv(pos.fen, truth.pvSan, 4)}</span></>}
              </div>
              <div className="text-[11px] text-slate-500">Checked at depth {truth.depth}{truth.checkCp !== null ? ` and against a second reading (${formatPawns(truth.checkCp / 100)})` : ""}.</div>

              {goalPrompt && (
                <div className="rounded-lg border border-amber-600/50 bg-amber-950/30 p-3 text-sm text-amber-100 flex flex-col gap-2">
                  <div className="font-semibold flex items-center gap-1.5"><Target className="w-4 h-4" aria-hidden="true" /> Goal reached! {raiseTo ? `Raise it to ${raiseTo}?` : "That is the top goal."}</div>
                  {raiseTo && (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => { update({ ...stats, goal: raiseTo }); setGoalPrompt(false); }} className="px-3 py-1.5 bg-amber-700 hover:bg-amber-600 text-white text-xs font-semibold rounded-lg cursor-pointer">Raise to {raiseTo}</button>
                      <button type="button" onClick={() => setGoalPrompt(false)} className={BTN}>Keep {stats.goal}</button>
                    </div>
                  )}
                </div>
              )}

              <button ref={nextRef} type="button" onClick={() => void nextPosition()} className="self-start px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold rounded-lg border border-emerald-500/50 flex items-center gap-1.5 cursor-pointer">
                Next position <ChevronRight className="w-4 h-4" aria-hidden="true" />
                <kbd className="ml-1 text-[10px] opacity-70 border border-white/30 rounded px-1">N</kbd>
              </button>
            </div>
          )}
        </div>

        {phase === "asking" && <button type="button" onClick={() => void nextPosition()} className="self-start text-xs text-slate-400 hover:text-slate-200 underline cursor-pointer">Skip this position</button>}
      </div>
    </div>
  );
};
