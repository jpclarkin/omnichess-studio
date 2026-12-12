import React, { lazy, Suspense, useState } from "react";
import { Loader2 } from "lucide-react";
import { loadTrainerMode, saveTrainerMode, type TrainerMode } from "../services/engineTrainerMode";
import type { BoardTheme } from "../types/chess";

const EngineMatchView = lazy(() => import("./EngineMatchView").then((m) => ({ default: m.EngineMatchView })));
const EvalGuessView = lazy(() => import("./EvalGuessView").then((m) => ({ default: m.EvalGuessView })));

const OPTIONS: { id: TrainerMode; label: string }[] = [
  { id: "match", label: "Match the move" },
  { id: "eval", label: "Guess the evaluation" },
];

/** The Engine Trainer tab: a switch between the two engine exercises (the choice is remembered). */
export const EngineTrainerView: React.FC<{ theme: BoardTheme }> = ({ theme }) => {
  const [mode, setMode] = useState<TrainerMode>(() => loadTrainerMode());
  const choose = (m: TrainerMode) => {
    setMode(m);
    saveTrainerMode(m);
  };
  return (
    <div className="flex flex-col gap-4 w-full">
      <div role="radiogroup" aria-label="Engine trainer exercise" className="self-center flex rounded-xl border border-[#30384c] overflow-hidden text-sm">
        {OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={mode === o.id}
            onClick={() => choose(o.id)}
            className={`px-4 py-2 font-semibold cursor-pointer ${mode === o.id ? "bg-emerald-700 text-white" : "bg-[#151822] text-slate-300 hover:bg-[#212634]"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <Suspense fallback={<div className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>}>
        {mode === "eval" ? <EvalGuessView theme={theme} /> : <EngineMatchView theme={theme} />}
      </Suspense>
    </div>
  );
};
