import { useEffect, useState } from "react";
import { CalendarCheck } from "lucide-react";
import { TODAY_EVENT, currentStep, loadToday, progressLabel, reminderVisible, stepTab, type TodayState } from "../services/todaySession";
import { readImproveState, saveImproveState } from "../services/improveState";

/** Slim reminder under the navbar on the other top-level tabs while a "Today" session is running. */
export function TodayReminder({ onBack }: { onBack: () => void }) {
  const [state, setState] = useState<TodayState | null>(() => loadToday());
  useEffect(() => {
    const refresh = () => setState(loadToday());
    window.addEventListener(TODAY_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(TODAY_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  if (!reminderVisible(state)) return null;
  const goBack = () => {
    const tab = stepTab(currentStep(state));
    if (tab) saveImproveState({ ...readImproveState(), tab });
    onBack();
  };
  return (
    <div role="region" aria-label="Today's session" className="bg-[#151822] border-b border-emerald-800/60 px-3 md:px-4 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <CalendarCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden />
      <span className="text-slate-200 font-semibold">{progressLabel(state)}</span>
      <button type="button" onClick={goBack} className="ml-auto text-xs font-semibold px-3 py-1 rounded-md bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer whitespace-nowrap">
        Back to My Improvement
      </button>
    </div>
  );
}
