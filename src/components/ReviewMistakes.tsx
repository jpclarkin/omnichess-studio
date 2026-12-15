import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type MutableRefObject } from "react";
import { Chess } from "chess.js";
import { ChevronLeft, ChevronRight, Eye, ListChecks, Loader2, SkipForward, X } from "lucide-react";
import type { GameAnalysisReport } from "../types/chess";
import { coachBoards } from "../services/coachContext";
import { MISTAKE_LABELS } from "../services/insights";
import { recordDrillAttempt, recordDrillSolved } from "../services/coachPlan";
import { logPractice } from "../services/practiceLog";
import { confirmLog, NOT_REALLY_A_MISTAKE } from "../services/confirmSearch";
import { stockfishService } from "../engine/stockfishService";
import { winProbFor } from "../engine/grading";
import { explanationForDisplay } from "../engine/reviewDisplay";
import { soundManager } from "../audio/soundManager";
import { hintMoveFor } from "../services/puzzleHints";
import { plural } from "../services/plural";
import {
  entryLabel,
  evalText,
  dropText,
  GRADE_NAMES,
  mistakesInGame,
  reviewEntryReason,
  whyHint,
  type ReviewGame,
  type ReviewMistake,
} from "../services/reviewMistakes";
import {
  biggestSwingText,
  currentItem,
  effectsOf,
  flowReducer,
  initFlow,
  isAnswered,
  judgeCandidate,
  MAX_TRIES,
  type ItemState,
  type FlowAction,
  mistakeKey,
  missesText,
  stepHeader,
  summarize,
  summaryHeadline,
  type Verdict,
} from "../services/reviewMistakesFlow";

/** What the walkthrough asks the page's board to show. Null = back to normal review stepping. */
export interface MistakeBoard {
  fen: string;
  lastMove: { from: string; to: string } | null;
  interactive: boolean;
  /** Highlighted squares (the engine move once revealed). */
  styles: Record<string, string>;
}

export interface ReviewMistakesProps {
  /** The stored game under review; null for a pasted or live game (no drill ids to share). */
  game: ReviewGame | null;
  /** Engine help is locked (a live game is in progress). */
  locked: boolean;
  active: boolean;
  onActiveChange: (active: boolean) => void;
  onBoard: (board: MistakeBoard | null) => void;
  /** The page's board hands the user's moves to this function while the walkthrough runs. */
  moveRef: MutableRefObject<((mv: { from: string; to: string; promotion?: string }) => void) | null>;
  onOpenMyMistakes: () => void;
}

const BTN = "px-3 py-1.5 bg-[#212634] hover:bg-[#2a3042] text-slate-200 text-xs rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400";
const PRIMARY = "px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400";
const FROM_STYLE = "ring-4 ring-inset ring-amber-400 bg-amber-400/40";
const TO_STYLE = "ring-4 ring-inset ring-emerald-400 bg-emerald-400/40";

/** Entry button (always) and, once started, the walkthrough. Rendered right under the Review header. */
export function ReviewMistakes(props: ReviewMistakesProps) {
  const { game, locked, active, onActiveChange } = props;
  const mistakes = useMemo(() => (game ? mistakesInGame(game) : []), [game]);
  const reason = reviewEntryReason({ hasGame: !!game, analyzed: !!game?.analysis, count: mistakes.length, locked });
  if (active && !reason && game?.analysis) return <Walkthrough {...props} mistakes={mistakes} report={game.analysis} />;
  return <ReviewMistakesEntry count={mistakes.length} reason={reason} onStart={() => onActiveChange(true)} />;
}

export function ReviewMistakesEntry({ count, reason, onStart }: { count: number; reason: string | null; onStart: () => void }) {
  return (
    <div data-testid="review-mistakes-entry" className="flex flex-col gap-1">
      <button
        type="button"
        onClick={onStart}
        disabled={!!reason}
        aria-describedby="review-mistakes-reason"
        className={`${PRIMARY} self-start disabled:bg-[#212634] disabled:text-slate-400 disabled:cursor-default`}
      >
        <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{entryLabel(count)}</span>
      </button>
      {/* One reserved line, so the reason never shifts the layout. */}
      <p id="review-mistakes-reason" data-testid="review-mistakes-reason" className="text-[11px] text-slate-400 min-h-4 leading-4">
        {reason ?? ""}
      </p>
    </div>
  );
}

interface WalkProps extends ReviewMistakesProps {
  mistakes: ReviewMistake[];
  report: GameAnalysisReport;
}

function Walkthrough({ mistakes, report, onActiveChange, onBoard, moveRef, onOpenMyMistakes }: WalkProps) {
  const [state, dispatch] = useReducer(flowReducer, mistakes, (m) => initFlow(m.map((x) => x.id)));
  const onBoardRef = useRef(onBoard);
  useEffect(() => {
    onBoardRef.current = onBoard;
  });
  // A stable board callback, so children's effects do not re-run whenever the page re-renders.
  const board = useCallback((b: MistakeBoard | null) => onBoardRef.current(b), []);
  // Leaving the walkthrough hands the board back to normal review stepping.
  useEffect(
    () => () => {
      onBoardRef.current(null);
      moveRef.current = null;
    },
    [moveRef],
  );
  const exit = () => onActiveChange(false);

  const it = currentItem(state);
  const item = mistakes[state.index];
  const last = state.index === state.ids.length - 1;

  // Every answer (a checked move, Show answer, the Enter key) goes through here, so each is scored once, like a drill.
  const apply = (a: FlowAction, ms = 0) => {
    const id = state.ids[state.index];
    const fx = effectsOf(it, currentItem(flowReducer(state, a)));
    if (fx.attempt) {
      recordDrillAttempt(id, fx.attempt.correct);
      logPractice("drill_attempt", { drillId: id, correct: fx.attempt.correct, firstTry: fx.attempt.firstTry, hintsUsed: 0, ms, revealed: fx.attempt.revealed });
    }
    if (fx.solved) recordDrillSolved(id);
    dispatch(a);
  };
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = mistakeKey(e);
      if (!k) return;
      e.preventDefault();
      if (k === "exit") exit();
      else if (k === "next") dispatch({ type: "next" });
      else if (k === "prev") dispatch({ type: "prev" });
      else applyRef.current({ type: "reveal" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const summary = useMemo(() => summarize(state, mistakes), [state, mistakes]);

  if (state.done) {
    return (
      <div data-testid="review-mistakes-summary" className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 flex flex-col gap-2">
        <div aria-live="polite" className="flex flex-col gap-1">
          <h3 className="text-white font-bold text-sm">{summaryHeadline(summary)}</h3>
          {summary.misses.length > 0 && <p className="text-xs text-slate-300">{missesText(summary)}</p>}
          {summary.skipped > 0 && <p className="text-xs text-slate-400">{plural(summary.skipped, "mistake")} skipped.</p>}
          {summary.biggest && <p className="text-xs text-slate-300">{biggestSwingText(summary.biggest)}</p>}
        </div>
        <SummaryBoard onBoard={board} fen={mistakes[mistakes.length - 1].fen} />
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" className={PRIMARY} onClick={onOpenMyMistakes}>
            Open My mistakes
          </button>
          <button type="button" className={BTN} onClick={() => dispatch({ type: "prev" })}>
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" /> Previous mistake
          </button>
          <button type="button" className={BTN} onClick={exit} autoFocus>
            Back to review
          </button>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="review-mistakes-walk" className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 flex flex-col gap-3">
      <Step
        key={item.id}
        item={item}
        report={report}
        itemState={it!}
        header={stepHeader(state.index, state.ids.length, item, GRADE_NAMES[item.grade] ?? item.grade)}
        onBoard={board}
        moveRef={moveRef}
        onResult={apply}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BTN} onClick={() => dispatch({ type: "prev" })} disabled={state.index === 0}>
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" /> Previous mistake
        </button>
        <button type="button" className={BTN} onClick={() => dispatch({ type: "skip" })} disabled={isAnswered(it)}>
          <SkipForward className="w-3.5 h-3.5" aria-hidden="true" /> Skip
        </button>
        <button type="button" className={PRIMARY} onClick={() => dispatch({ type: "next" })}>
          {last ? "Finish" : "Next mistake"} <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button type="button" className={`${BTN} ml-auto`} onClick={exit} title="Exit review (Esc)">
          <X className="w-3.5 h-3.5" aria-hidden="true" /> Exit review
        </button>
      </div>
      <p className="text-[11px] text-slate-500">Keys: N next, P previous, Enter show answer, Esc exit.</p>
    </div>
  );
}

/** The summary freezes the board (not interactive, no answer squares) until the user goes back or exits. */
function SummaryBoard({ onBoard, fen }: { onBoard: (b: MistakeBoard | null) => void; fen: string }) {
  useEffect(() => onBoard({ fen, lastMove: null, interactive: false, styles: {} }), [onBoard, fen]);
  return null;
}

interface StepProps {
  item: ReviewMistake;
  report: GameAnalysisReport;
  itemState: ItemState;
  header: string;
  onBoard: (b: MistakeBoard | null) => void;
  moveRef: ReviewMistakesProps["moveRef"];
  onResult: (a: FlowAction, ms: number) => void;
}

function Step({ item, report, itemState, header, onBoard, moveRef, onResult }: StepProps) {
  const [confirmed, setConfirmed] = useState(() => confirmLog.snapshot().get(item.id));
  useEffect(() => {
    let alive = true;
    void confirmLog.ready().then(() => alive && setConfirmed(confirmLog.snapshot().get(item.id)));
    return () => {
      alive = false;
    };
  }, [item.id]);
  const deeper = confirmed?.status === "confirmed" && confirmed.bestLineSan.length > 0 ? confirmed : null;
  const targetSan = deeper?.bestSan ?? item.bestSan;
  const move = useMemo(() => report.moves.find((m) => m.ply === item.ply), [report, item.ply]);
  const answered = isAnswered(itemState);
  const [play, setPlay] = useState<{ fen: string; lastMove: { from: string; to: string } | null; verdict: Verdict | null; checking: boolean }>({ fen: item.fen, lastMove: null, verdict: null, checking: false });
  // An item answered earlier (Previous mistake) shows its answer again; a fresh one shows the position before the move.
  const showFen = answered && itemState.status === "revealed" ? item.fen : play.fen;
  const hint = useMemo(() => hintMoveFor(item.fen, targetSan), [item.fen, targetSan]);

  useEffect(() => {
    const styles: Record<string, string> = {};
    if (answered && hint) {
      styles[hint.from] = FROM_STYLE;
      styles[hint.to] = TO_STYLE;
    }
    onBoard({ fen: showFen, lastMove: play.lastMove, interactive: !answered && !play.checking, styles });
  }, [showFen, play.lastMove, play.checking, answered, hint, onBoard]);

  // The coach follows the drill rule: hint-only until the item is answered, never the engine's best move before.
  useEffect(
    () => coachBoards.publish("analysis", { fen: showFen, movesSan: [], orientation: item.color, answered, label: "Review my mistakes" }),
    [showFen, item.color, answered],
  );

  const [shownAt] = useState(() => Date.now()); // fixed per item (Step is keyed by item id)

  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    moveRef.current = async (mv) => {
      if (answered || busy.current) return;
      const g = new Chess(item.fen);
      let played;
      try {
        played = g.move({ from: mv.from, to: mv.to, promotion: mv.promotion ?? "q" });
      } catch {
        return;
      }
      busy.current = true;
      setPlay({ fen: g.fen(), lastMove: { from: played.from, to: played.to }, verdict: null, checking: true });
      const verdict = await judgeCandidate({
        item,
        targetSan,
        candidateSan: played.san,
        winChanceAfter: async () => {
          const res = await stockfishService.analyze(g.fen(), { depth: 14 }, { priority: "high", key: "drill-check" }).catch(() => null);
          return res && res.source === "stockfish" && res.lines[0] ? winProbFor(res.lines[0].score, item.color) : null;
        },
      });
      busy.current = false;
      if (!alive.current) return; // moved to another mistake while the engine was checking
      if (verdict.ok) soundManager.playSuccess();
      else soundManager.playBlunder();
      const out = itemState.tries + 1 >= MAX_TRIES && !verdict.ok;
      setPlay({ fen: verdict.ok ? g.fen() : item.fen, lastMove: verdict.ok ? { from: played.from, to: played.to } : null, verdict: out ? { ...verdict, note: `${verdict.note} Here is the answer.` } : { ...verdict, note: verdict.ok ? verdict.note : `${verdict.note} Try again.` }, checking: false });
      onResult({ type: "attempt", correct: verdict.ok }, Date.now() - shownAt);
    };
    return () => {
      moveRef.current = null;
    };
  });

  const message = play.checking
    ? null
    : answered && !play.verdict
      ? itemState.status === "found"
        ? "Solved."
        : "Answer shown."
      : play.verdict?.note ?? "";
  const side = item.color === "w" ? "White" : "Black";

  return (
    <div className="flex flex-col gap-2">
      <div aria-live="polite" aria-atomic="true">
        <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">{MISTAKE_LABELS[item.type]}</div>
        <h3 className="text-white font-bold text-sm mt-0.5">{header}</h3>
      </div>
      <p className="text-sm text-slate-200">
        {side} to move. Find a better move than <strong className="font-mono">{item.playedSan}</strong>.
      </p>
      {item.clockLeft != null && <p className="text-[11px] text-slate-400">{Math.round(item.clockLeft)}s left on your clock after this move.</p>}
      {confirmed && (confirmed.status === "softened" || confirmed.status === "reversed") && <p className="text-[11px] text-amber-300/80">{NOT_REALLY_A_MISTAKE}</p>}

      {/* Fixed-height feedback line: appears and disappears without moving anything. */}
      <div role="status" aria-live="polite" data-testid="review-mistakes-feedback" className={`min-h-[3rem] rounded-lg px-3 py-2 text-xs flex items-start gap-2 ${play.checking ? "text-slate-300" : play.verdict?.ok || itemState.status === "found" ? "bg-emerald-950/50 border border-emerald-700/50 text-emerald-200" : message ? "bg-rose-950/40 border border-rose-700/40 text-rose-200" : "border border-transparent"}`}>
        {play.checking && (
          <>
            <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" /> Checking your move with Stockfish...
          </>
        )}
        {message}
      </div>

      {/* Fixed-height answer area: reserved before the answer is out. */}
      <div data-testid="review-mistakes-answer" className="min-h-[9.5rem] text-xs bg-[#11131a] border border-[#232733] rounded-lg p-3 flex flex-col gap-1.5">
        {answered ? (
          <>
            <div>
              <span className="text-slate-400">Engine best: </span>
              <strong className="font-mono text-emerald-300">{targetSan}</strong>
              <span className="text-slate-500"> (you played </span>
              <span className="font-mono text-slate-300">{item.playedSan}</span>
              <span className="text-slate-500">)</span>
            </div>
            <div className="text-slate-300">
              Eval (White): {evalText(item.evalBefore)} to {evalText(item.evalAfter)}, {dropText(item.winDrop)}.
            </div>
            {move && <p className="text-slate-300 leading-relaxed">{explanationForDisplay(move)}</p>}
            <p className="text-slate-400">
              <span className="font-semibold text-slate-300">Why did this happen? </span>
              {whyHint(item.type)}
            </p>
          </>
        ) : (
          <>
            <p className="text-slate-500">Move a piece on the board. The engine's answer shows here after you find it or choose Show answer.</p>
            <div className="mt-auto">
              <button type="button" className={BTN} onClick={() => onResult({ type: "reveal" }, Date.now() - shownAt)} disabled={play.checking}>
                <Eye className="w-3.5 h-3.5" aria-hidden="true" /> Show answer
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
