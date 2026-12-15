import { requestOpenRecorder } from "../../services/lineRecorderPrefs";
import { requestOpenTheoryBuilder } from "../../services/theoryBuilderPrefs";
import { useEffect, useMemo, useState } from "react";
import { Chess } from "chess.js";
import { CheckCircle2, ChevronRight, Eye, XCircle } from "lucide-react";
import { Chessboard } from "../Chessboard";
import type { BoardTheme } from "../../types/chess";
import { coachBoards } from "../../services/coachContext";
import { soundManager } from "../../audio/soundManager";
import type { DrillProgress } from "../../services/coachPlan";
import type { RepertoireColor } from "../../services/repertoire";
import { dueRepertoireDrills, drillPositionLabel, repertoireTabLabel, isRepertoireAnswer, LOW_REPERTOIRE_POSITIONS, recordRepertoireAttempt, type RepertoireDrill } from "../../services/repertoireDrills";
import { formatLine } from "../../services/openingTree";
import { formatNextReview } from "../../services/drillFilter";
import { logPractice } from "../../services/practiceLog";
import { plural } from "../../services/plural";
import type { RepertoireData } from "./hooks";

interface Props {
  data: RepertoireData;
  progress: Record<string, DrillProgress>;
  theme: BoardTheme;
  onProgress: (all: Record<string, DrillProgress>) => void;
  /** Takes the user to Opening Explorer (My games) to import a repertoire. */
  onOpenOpenings?: () => void;
  /** Today's session: only these drill ids are shown, and each first result is reported. */
  sessionIds?: readonly string[];
  onSessionResult?: (id: string, r: { correct: boolean; solved: boolean }) => void;
}

type Result = null | { kind: "correct" | "wrong"; san: string };

const BTN = "px-3 py-1.5 bg-[#212634] text-slate-200 text-xs rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer hover:bg-[#2a3042]";

/** "Play your move from memory": one repertoire position at a time, spaced-repetition scheduled like mistake drills. */
export function RepertoireDrills({ data, progress, theme, onProgress, onOpenOpenings, sessionIds, onSessionResult }: Props) {
  const [color, setColor] = useState<RepertoireColor>(() => (data.drills.w.length || !data.drills.b.length ? "w" : "b"));
  const [showAll, setShowAll] = useState(false);
  const [pinned, setPinned] = useState<string | null>(null);
  // "Now" is taken when progress or the view changes (an attempt moves a drill's due date).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => Date.now(), [progress, color, showAll, pinned]);
  const pool = useMemo(() => {
    let all = data.drills[color];
    if (sessionIds) {
      // Session ids are the ones still to do; the one on screen stays until Next.
      const set = new Set(sessionIds);
      all = [...data.drills.w, ...data.drills.b].filter((d) => set.has(d.id) || d.id === pinned);
    }
    return all;
  }, [data, color, sessionIds, pinned]);
  const dueCount = useMemo(() => dueRepertoireDrills(pool, progress, now).length, [pool, progress, now]);
  const list = useMemo(() => (showAll || sessionIds ? pool : pool.filter((d) => d.id === pinned || dueRepertoireDrills([d], progress, now).length)), [pool, showAll, sessionIds, pinned, progress, now]);
  const current = list.find((d) => d.id === pinned) ?? list[0] ?? null;

  const total = data.drills.w.length + data.drills.b.length;
  if (total === 0) {
    return (
      <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-6 text-sm text-slate-300 flex flex-col gap-3 items-start">
        <span>No repertoire yet. Import your repertoire in Opening Explorer &gt; My games, then come back to practise it from memory.</span>
        {onOpenOpenings && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onOpenOpenings} className="px-4 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg cursor-pointer">
              Open Opening Explorer
            </button>
            <button
              type="button"
              onClick={() => {
                requestOpenRecorder();
                onOpenOpenings();
              }}
              className="px-4 py-1.5 bg-[#212634] hover:bg-[#2a3042] text-slate-200 border border-[#30384c] text-xs font-semibold rounded-lg cursor-pointer"
            >
              Record lines from your course
            </button>
            <button
              type="button"
              onClick={() => {
                requestOpenTheoryBuilder();
                onOpenOpenings();
              }}
              className="px-4 py-1.5 bg-[#212634] hover:bg-[#2a3042] text-slate-200 border border-[#30384c] text-xs font-semibold rounded-lg cursor-pointer"
            >
              Build from the openings you play
            </button>
          </div>
        )}
      </div>
    );
  }

  const nextIdAfter = (id: string | null) => {
    const i = list.findIndex((d) => d.id === id);
    const rest = [...list.slice(i + 1), ...list.slice(0, Math.max(i, 0))];
    return (showAll || sessionIds ? rest : rest.filter((d) => dueRepertoireDrills([d], progress, now).length))[0]?.id ?? null;
  };
  const positions = data.positions[color];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {!sessionIds && (
          <div role="group" aria-label="Repertoire color" className="flex gap-1 bg-[#11131a] border border-[#232733] rounded-xl p-1">
            {(["w", "b"] as const).map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={color === c}
                onClick={() => { setColor(c); setPinned(null); }}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${color === c ? "bg-[#222736] text-white" : "text-slate-400 hover:text-slate-200"}`}
              >
                {repertoireTabLabel(c, data.drills[c].length, dueRepertoireDrills(data.drills[c], progress, now).length)}
              </button>
            ))}
          </div>
        )}
        <span className="text-sm font-semibold text-white" aria-live="polite">{dueCount} due</span>
        {!sessionIds && (
          <button type="button" onClick={() => { setShowAll((v) => !v); setPinned(null); }} className="text-xs text-sky-300 hover:text-sky-200 cursor-pointer">
            {showAll ? "Show due only" : "Practise ahead (all)"}
          </button>
        )}
      </div>
      {!sessionIds && data.suggestions > 0 && onOpenOpenings && (
        <p className="text-xs text-amber-200 flex flex-wrap items-center gap-2">
          <span>{plural(data.suggestions, "suggestion")} for your repertoire, based on the games you play.</span>
          <button type="button" onClick={onOpenOpenings} className="text-sky-300 hover:text-sky-200 cursor-pointer">See them in Opening Explorer</button>
        </p>
      )}
      {!sessionIds && positions !== null && positions < LOW_REPERTOIRE_POSITIONS && (
        <p className="text-xs text-amber-300/80">
          Your {color === "w" ? "White" : "Black"} repertoire has only {plural(positions, "position")}. Import your full repertoire in Opening Explorer &gt; My games for useful drills.
        </p>
      )}
      {!sessionIds && positions === null && (
        <p className="text-xs text-slate-400">No {color === "w" ? "White" : "Black"} repertoire imported yet (Opening Explorer &gt; My games).</p>
      )}
      {current ? (
        <DrillCard
          key={current.id}
          drill={current}
          progress={progress[current.id]}
          theme={theme}
          onAttempt={(correct, ms, extra) => {
            setPinned(current.id);
            onProgress(recordRepertoireAttempt(current.id, correct));
            logPractice("drill_attempt", { drillId: current.id, correct, firstTry: correct && extra.firstTry, hintsUsed: 0, ms, revealed: extra.revealed, source: "repertoire" });
            onSessionResult?.(current.id, { correct, solved: correct });
          }}
          onNext={() => setPinned(nextIdAfter(current.id))}
        />
      ) : (
        <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-6 text-sm text-slate-300 flex flex-col gap-3 items-start">
          <span>{sessionIds ? "All repertoire drills for today are done." : `All caught up in ${color === "w" ? "White" : "Black"}.`}</span>
          {!sessionIds && !showAll && pool.length > 0 && (
            <button type="button" onClick={() => setShowAll(true)} className={BTN}>Practise ahead anyway</button>
          )}
        </div>
      )}
    </div>
  );
}

function DrillCard({ drill, progress, theme, onAttempt, onNext }: {
  drill: RepertoireDrill;
  progress?: DrillProgress;
  theme: BoardTheme;
  onAttempt: (correct: boolean, ms: number, extra: { firstTry: boolean; revealed: boolean }) => void;
  onNext: () => void;
}) {
  const [shownAt] = useState(() => Date.now());
  const [game, setGame] = useState(() => new Chess(drill.fen));
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [result, setResult] = useState<Result>(null);
  const [revealed, setRevealed] = useState(false);
  const answered = result !== null || revealed;

  const coachFen = drill.fen;
  useEffect(() => coachBoards.publish("training", { fen: coachFen, movesSan: drill.lineSan, orientation: drill.color, answered }), [coachFen, drill.lineSan, drill.color, answered]);

  const onMove = (mv: { from: string; to: string; promotion?: string }) => {
    if (answered) return;
    const g = new Chess(drill.fen);
    let played;
    try {
      played = g.move({ from: mv.from, to: mv.to, promotion: mv.promotion ?? "q" });
    } catch {
      return;
    }
    setGame(g);
    setLastMove({ from: played.from, to: played.to });
    const ok = isRepertoireAnswer(drill, played.san);
    if (ok) soundManager.playSuccess();
    else soundManager.playBlunder();
    setResult({ kind: ok ? "correct" : "wrong", san: played.san });
    onAttempt(ok, Date.now() - shownAt, { firstTry: ok, revealed: false });
  };

  const answers = drill.answers.join(" or ");
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-7 flex justify-center">
        <Chessboard game={game} onMove={onMove} isFlipped={drill.color === "b"} theme={theme} lastMove={lastMove} interactive={!answered} />
      </div>
      <div className="lg:col-span-5 flex flex-col gap-3">
        <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">Repertoire · {drill.color === "w" ? "White" : "Black"}</div>
          <h3 className="text-white font-bold mt-1">What is your repertoire move here?</h3>
          <p className="text-xs text-slate-400 mt-1 font-mono">{drill.lineSan.length ? formatLine(drill.lineSan) : drillPositionLabel(drill)}</p>
          {drill.leftGames > 0 && (
            <p className="text-[11px] text-amber-300/80 mt-1">You left book here in {plural(drill.leftGames, "game")}.</p>
          )}
          <p className="text-[11px] text-slate-500 mt-1">
            {!progress || progress.attempts === 0
              ? "Not tried yet"
              : `First-try record: ${plural(progress.attempts, "visit")}, ${progress.solved} solved · Box ${progress.box + 1} of 5 · Next review: ${formatNextReview(progress.dueAt, shownAt, true)}`}
          </p>
        </div>

        {/* Fixed-height feedback slot so nothing shifts when it appears. */}
        <div className="min-h-[3.5rem]" aria-live="polite">
          {result?.kind === "correct" && (
            <div className="rounded-xl p-3 text-sm flex gap-2 bg-emerald-950/50 border border-emerald-700/50 text-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> <span>{result.san} is in your repertoire.</span>
            </div>
          )}
          {result?.kind === "wrong" && (
            <div className="rounded-xl p-3 text-sm flex gap-2 bg-rose-950/40 border border-rose-700/40 text-rose-200">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{result.san} is not in your repertoire here. Your move: {answers}. This one comes back tomorrow.</span>
            </div>
          )}
          {revealed && !result && (
            <div className="rounded-xl p-3 text-sm bg-[#11131a] border border-[#232733] text-slate-200">
              Your repertoire move: <span className="font-mono text-emerald-300">{answers}</span>. This one comes back tomorrow.
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {!answered && (
            <button
              type="button"
              onClick={() => {
                setRevealed(true);
                onAttempt(false, Date.now() - shownAt, { firstTry: false, revealed: true });
              }}
              className={BTN}
            >
              <Eye className="w-3.5 h-3.5" /> Show answer
            </button>
          )}
          <button type="button" onClick={onNext} className="ml-auto px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer">
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
