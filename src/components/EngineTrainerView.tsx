import React, { lazy, Suspense, useState } from "react";
import { Loader2 } from "lucide-react";
import { loadMatchMode, loadTrainerMode, saveMatchMode, saveTrainerMode, type MatchMode, type TrainerMode } from "../services/engineTrainerMode";
import { hasEnoughMissedTactics, loadMatchSource, MATCH_SOURCES, MISSED_TACTICS_MIN, saveMatchSource, type MatchSource } from "../services/engineMatchSource";
import { useMatchData } from "./useMatchData";
import type { BoardTheme } from "../types/chess";

const EngineMatchView = lazy(() => import("./EngineMatchView").then((m) => ({ default: m.EngineMatchView })));
const CalcLineView = lazy(() => import("./CalcLineView").then((m) => ({ default: m.CalcLineView })));
const EvalGuessView = lazy(() => import("./EvalGuessView").then((m) => ({ default: m.EvalGuessView })));

const OPTIONS: { id: TrainerMode; label: string }[] = [
  { id: "match", label: "Match the move" },
  { id: "eval", label: "Guess the evaluation" },
];

/** The Engine Trainer tab: a switch between the two engine exercises (the choice is remembered). */
export const EngineTrainerView: React.FC<{ theme: BoardTheme }> = ({ theme }) => {
  const [mode, setMode] = useState<TrainerMode>(() => loadTrainerMode());
  const [matchMode, setMatchMode] = useState<MatchMode>(() => loadMatchMode());
  const [source, setSource] = useState<MatchSource>(() => loadMatchSource());
  const data = useMatchData(mode === "match");
  const choose = (m: TrainerMode) => {
    setMode(m);
    saveTrainerMode(m);
  };
  const missedCount = data?.missed.length ?? 0;
  const missedOk = hasEnoughMissedTactics(missedCount);
  // The saved source may be unavailable (too few missed tactics): fall back to Mixed without overwriting the saved choice.
  const activeSource: MatchSource = source === "missed" && data && !missedOk ? "mixed" : source;
  return (
    <div className="flex flex-col gap-3 w-full">
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-300">
      <div role="radiogroup" aria-label="Engine trainer exercise" className="flex rounded-xl border border-[#30384c] overflow-hidden text-sm">
        {OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={mode === o.id}
            onClick={() => choose(o.id)}
            className={`px-4 py-1.5 font-semibold cursor-pointer ${mode === o.id ? "bg-emerald-700 text-white" : "bg-[#151822] text-slate-300 hover:bg-[#212634]"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {mode === "match" && (
        <>
          <div className="flex items-center gap-2">
            <span id="mm-mode-label">Mode</span>
            <div role="radiogroup" aria-labelledby="mm-mode-label" className="flex rounded-lg border border-[#30384c] overflow-hidden">
              {([["calc", "Calculate the line"], ["step", "Step by step"]] as const).map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={matchMode === id} onClick={() => { setMatchMode(id); saveMatchMode(id); }}
                  className={`px-3 py-1.5 font-semibold cursor-pointer ${matchMode === id ? "bg-emerald-700 text-white" : "bg-[#151822] text-slate-300 hover:bg-[#212634]"}`}>{label}</button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2">
            <span>Source</span>
            <select value={activeSource} onChange={(e) => { const v = e.target.value as MatchSource; setSource(v); saveMatchSource(v); }}
              className="bg-[#151822] border border-[#30384c] rounded-lg px-2 py-1.5 text-slate-100 text-xs" aria-describedby="mm-source-hint">
              {MATCH_SOURCES.map((o) => (
                <option key={o.id} value={o.id} disabled={o.id === "missed" && !missedOk}>{o.id === "missed" && !missedOk && data ? `${o.label} (needs ${MISSED_TACTICS_MIN}, have ${missedCount})` : o.label}</option>
              ))}
            </select>
          </label>
          <span id="mm-source-hint" className="sr-only">{data && !missedOk ? `My missed tactics unlocks at ${MISSED_TACTICS_MIN} (you have ${missedCount}).` : ""}</span>
        </>
      )}
      </div>
      <Suspense fallback={<div className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>}>
        {mode === "eval" ? <EvalGuessView theme={theme} /> : matchMode === "calc" ? <CalcLineView theme={theme} source={activeSource} data={data} /> : <EngineMatchView theme={theme} source={activeSource} data={data} />}
      </Suspense>
    </div>
  );
};
