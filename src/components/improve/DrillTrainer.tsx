import { useEffect, useMemo, useState } from "react";
import { coachBoards } from "../../services/coachContext";
import { Chess } from "chess.js";
import { Lightbulb, Eye, ChevronRight, ExternalLink, Loader2, CheckCircle2, XCircle } from "lucide-react";
import { Chessboard } from "../Chessboard";
import { MoveNoteControl } from "../MoveNoteControl";
import type { BoardTheme } from "../../types/chess";
import { MISTAKE_LABELS, type MistakeExample } from "../../services/insights";
import { recordDrillAttempt, recordDrillSolved, wasAhead, type DrillProgress } from "../../services/coachPlan";
import { stockfishService } from "../../engine/stockfishService";
import { winProbFor } from "../../engine/grading";
import { soundManager } from "../../audio/soundManager";
import { fmtDate } from "./hooks";
import { plural } from "../../services/plural";
import { formatNextReview, DRILL_ALT_TOLERANCE } from "../../services/drillFilter";
import { logPractice } from "../../services/practiceLog";
import { NOT_REALLY_A_MISTAKE, type ConfirmResult } from "../../services/confirmSearch";
import { MOTIF_LABELS } from "../../services/tacticMotifs";
import { PlayItOutButton } from "../PlayItOutButton";
import { hintHighlights, hintMoveFor, nextHintTier, hintText, type HintTier } from "../../services/puzzleHints";

type State =
  | { kind: "solving" }
  | { kind: "checking" }
  | { kind: "correct"; note: string }
  | { kind: "wrong"; note: string };

interface Props {
  drill: MistakeExample;
  /** Deeper re-search of this mistake, when one has finished. Absent = unchecked: the drill behaves as it always did. */
  confirm?: ConfirmResult;
  progress?: DrillProgress;
  theme: BoardTheme;
  onNext: () => void;
  onProgress: (all: Record<string, DrillProgress>) => void;
  onOpenGame: (gameId: string, ply: number) => void;
}

/** "Find the better move" from a position where you made a mistake. Keyed by drill id. */
export function DrillTrainer({ drill, confirm, progress, theme, onNext, onProgress, onOpenGame }: Props) {
  const [shownAt] = useState(() => Date.now()); // fixed per drill (component is keyed by drill id)
  const [game, setGame] = useState(() => new Chess(drill.fen));
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [state, setState] = useState<State>({ kind: "solving" });
  // Tiered like Tactics: 1 piece, 2 piece and square, 3 the move. Any hint makes the solve not first-try-correct.
  const [hintTier, setHintTier] = useState<HintTier>(0);
  const showHint = hintTier > 0;
  const [revealed, setRevealed] = useState(false);
  // Only the first result of a visit is scored (see `record`); this counts every move tried this visit.
  const [recorded, setRecorded] = useState(false);
  const [tries, setTries] = useState(0);
  const [feedback, setFeedback] = useState<"too_easy" | "too_hard" | null>(null);

  // Tell the AI Coach which position this drill is showing (cleared on unmount / next drill).
  const coachFen = game.fen();
  // `answered` keeps the coach to hints until the drill is solved or the answer shown.
  const answered = revealed || state.kind === "correct";
  useEffect(
    () => coachBoards.publish("training", { fen: coachFen, movesSan: [], orientation: drill.color === "b" ? "b" : "w", answered }),
    [coachFen, drill.color, answered]
  );

  // A confirmed mistake shows the deeper best move and line; otherwise the stored depth-12 ones.
  const deeper = confirm?.status === "confirmed" && confirm.bestLineSan.length > 0 ? confirm : null;
  const targetSan = deeper?.bestSan ?? drill.bestSan;
  const bestLine = useMemo(() => (deeper ? deeper.bestLineSan : drill.bestLineSan).slice(0, 6).join(" "), [drill, deeper]);
  const hintMove = useMemo(() => hintMoveFor(drill.fen, targetSan), [drill, targetSan]);
  const hintSquares = hintHighlights(hintMove, hintTier);
  const hintStyles: Record<string, string> = {};
  if (hintSquares.from) hintStyles[hintSquares.from] = "ring-4 ring-inset ring-amber-400 bg-amber-400/40";
  if (hintSquares.to) hintStyles[hintSquares.to] = "ring-4 ring-inset ring-sky-400 bg-sky-400/40";

  const record = (correct: boolean, wasRevealed = revealed) => {
    if (recorded) return;
    setRecorded(true);
    onProgress(recordDrillAttempt(drill.id, correct));
    // Practice log only (never affects scoring): time since the drill was shown, hints on screen at that moment.
    logPractice("drill_attempt", {
      drillId: drill.id,
      correct,
      firstTry: correct && tries === 0 && hintTier === 0 && !wasRevealed,
      hintsUsed: hintTier,
      ms: Date.now() - shownAt,
      revealed: wasRevealed,
    });
  };

  // Called once the drill is solved. The weekly plan counts it even if the first try was wrong or a hint was used.
  const markSolved = () => onProgress(recordDrillSolved(drill.id));

  const reset = () => {
    setGame(new Chess(drill.fen));
    setLastMove(null);
    setState({ kind: "solving" });
  };

  const onMove = async (mv: { from: string; to: string; promotion?: string }) => {
    if (state.kind !== "solving") return;
    const g = new Chess(drill.fen);
    let played;
    try {
      played = g.move({ from: mv.from, to: mv.to, promotion: mv.promotion ?? "q" });
    } catch {
      return;
    }
    setTries((n) => n + 1);
    setGame(g);
    setLastMove({ from: played.from, to: played.to });

    if (played.san === drill.bestSan || played.san === targetSan) {
      soundManager.playSuccess();
      setState({ kind: "correct", note: `${played.san} is the engine's top move.` });
      record(!showHint && !revealed);
      markSolved();
      return;
    }
    if (played.san === drill.playedSan) {
      soundManager.playBlunder();
      setState({ kind: "wrong", note: `${played.san} is the move you played in the game — it's the mistake. Try again.` });
      record(false);
      return;
    }
    // Some other move: ask Stockfish whether it's as good as the best move.
    setState({ kind: "checking" });
    const res = await stockfishService.analyze(g.fen(), { depth: 14 }, { priority: "high", key: "drill-check" }).catch(() => null);
    if (!res || res.source !== "stockfish" || !res.lines[0] || !drill.scoreBefore) {
      setState({ kind: "wrong", note: `Not the expected move (${targetSan}). The engine couldn't check alternatives right now.` });
      record(false);
      return;
    }
    const target = winProbFor(drill.scoreBefore, drill.color);
    const got = winProbFor(res.lines[0].score, drill.color);
    if (target - got <= DRILL_ALT_TOLERANCE) {
      soundManager.playSuccess();
      setState({ kind: "correct", note: `${played.san} also works — the engine rates it about as well as ${drill.bestSan}.` });
      record(!showHint && !revealed);
      markSolved();
    } else {
      soundManager.playBlunder();
      setState({ kind: "wrong", note: `${played.san} is better than the game move, but not good enough. Try again.` });
      record(false);
    }
  };

  const solved = state.kind === "correct";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-7 flex justify-center">
        <Chessboard
          game={game}
          onMove={(m) => void onMove(m)}
          isFlipped={drill.color === "b"}
          theme={theme}
          lastMove={lastMove}
          interactive={state.kind === "solving"}
          customSquareStyles={hintStyles}
        />
      </div>
      <div className="lg:col-span-5 flex flex-col gap-3">
        <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">{MISTAKE_LABELS[drill.type]}</div>
          <h3 className="text-white font-bold mt-1">
            {drill.color === "w" ? "White" : "Black"} to move — find a better move than {drill.playedSan}
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            From your game vs {drill.opponent} ({fmtDate(drill.endTime)}), move {drill.moveNumber}
            {drill.timeTrouble ? " · you were low on time" : ""}.
          </p>
          {confirm && (confirm.status === "softened" || confirm.status === "reversed") && (
            <p className="text-[11px] text-amber-300/80 mt-1">{NOT_REALLY_A_MISTAKE}</p>
          )}
          {progress && progress.attempts === 0 && (
            <p className="text-[11px] text-slate-500 mt-1">Not tried yet</p>
          )}
          {progress && progress.attempts > 0 && (
            <p
              className="text-[11px] text-slate-500 mt-1"
              title="Each visit to this position is scored once, on your first result. Retrying within the same visit doesn't add to these counts or change the review date."
            >
              First-try record: {plural(progress.attempts, "visit")}, {progress.solved} solved · Next review: {formatNextReview(progress.dueAt, shownAt, true)}
              {tries > 1 ? ` · This visit: ${tries} tries` : ""}
            </p>
          )}
        </div>

        {state.kind === "checking" && (
          <div className="text-xs text-slate-300 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Checking your move with Stockfish…
          </div>
        )}
        {(state.kind === "correct" || state.kind === "wrong") && (
          <div className={`rounded-xl p-3 text-sm flex gap-2 ${solved ? "bg-emerald-950/50 border border-emerald-700/50 text-emerald-200" : "bg-rose-950/40 border border-rose-700/40 text-rose-200"}`}>
            {solved ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <XCircle className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{state.note}</span>
          </div>
        )}

        {showHint && !solved && !revealed && <div className="text-xs text-amber-200 bg-amber-950/30 border border-amber-800/40 rounded-lg p-3">{hintText(hintMove, hintTier)}</div>}
        {(revealed || solved) && (
          <div className="text-xs text-slate-300 bg-[#11131a] border border-[#232733] rounded-lg p-3">
            {drill.motif && (
              <span data-testid="motif-chip" className="inline-block mr-2 px-2 py-0.5 rounded-full bg-emerald-900/40 border border-emerald-700/50 text-emerald-300 text-[11px] font-semibold" title="The tactic in the engine's better move">
                {MOTIF_LABELS[drill.motif]}
              </span>
            )}
            <span className="text-slate-500">Engine line: </span>
            <span className="font-mono text-emerald-300">{bestLine}</span>
            {deeper && <span className="ml-2 text-[10px] text-slate-500">depth {deeper.depth}</span>}
          </div>
        )}

        {/* Only after the answer is out: the note may contain it. */}
        {(revealed || solved) && <MoveNoteControl key={drill.id} heading="Your note from the review" target={{ gameId: drill.gameId, ply: drill.ply, fen: drill.fen, san: drill.playedSan }} />}

        {(revealed || solved) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400" role="group" aria-label="How was this drill?">
            {feedback ? (
              <span aria-live="polite">Thanks, noted: {feedback === "too_easy" ? "too easy" : "too hard"}.</span>
            ) : (
              <>
                <span>How was it?</span>
                {(["too_easy", "too_hard"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setFeedback(v);
                      logPractice("feedback", { target: "drill", id: drill.id, value: v });
                    }}
                    className="px-2 py-1 bg-[#212634] text-slate-200 rounded-lg border border-[#30384c] cursor-pointer hover:bg-[#2a3042] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                  >
                    {v === "too_easy" ? "Too easy" : "Too hard"}
                  </button>
                ))}
              </>
            )}
          </div>
        )}

        {(revealed || solved) && <PlayItOutButton fen={drill.fen} color={drill.color} source="drill" gameId={drill.gameId} drillId={drill.id} wasAhead={wasAhead(drill)} returnTo={{ kind: "improve", tab: "drills", drillId: drill.id }} />}

        <div className="flex flex-wrap gap-2">
          {state.kind === "wrong" && (
            <button onClick={reset} className="px-3 py-1.5 bg-[#212634] text-slate-200 text-xs rounded-lg border border-[#30384c] cursor-pointer">
              Try again
            </button>
          )}
          {!solved && !revealed && hintTier < 3 && (
            <button onClick={() => setHintTier((t) => nextHintTier(t))} className="px-3 py-1.5 bg-[#212634] text-slate-200 text-xs rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer">
              <Lightbulb className="w-3.5 h-3.5" /> {hintTier === 0 ? "Hint" : "Next hint"}
            </button>
          )}
          {!solved && !revealed && (
            <button
              onClick={() => {
                setRevealed(true);
                record(false, true);
              }}
              className="px-3 py-1.5 bg-[#212634] text-slate-200 text-xs rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" /> Show answer
            </button>
          )}
          <button onClick={() => onOpenGame(drill.gameId, drill.ply)} className="px-3 py-1.5 bg-[#212634] text-slate-200 text-xs rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer">
            <ExternalLink className="w-3.5 h-3.5" /> Open game
          </button>
          <button onClick={onNext} className="ml-auto px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer">
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
