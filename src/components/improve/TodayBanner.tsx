import { useEffect, useState } from "react";
import { CalendarCheck, ExternalLink } from "lucide-react";
import { practiceLog } from "../../services/practiceLog";
import { currentStep, drillsLeft, taskAction, repertoireLeft, practiceDays, practiceStreak, progressLabel, summarize, tasksLine, type TodayState, type TodayTask } from "../../services/todaySession";
import { plural } from "../../services/plural";

interface Props {
  state: TodayState;
  /** Drills due by the end of tomorrow (for the summary). */
  tomorrowDue: number;
  /** Today's plan tasks as the Plan counts them (effective done), for the summary. */
  planToday?: { done: number; total: number } | null;
  onNext: () => void;
  onSkip: () => void;
  onEnd: () => void;
  onClose: () => void;
  onOpenTask: (t: TodayTask) => void;
  onDoneTask: (taskId: string) => void;
  /** Where "Play on ..." goes (play tasks), null with no synced account. */
  play?: { label: string; url: string } | null;
  /** Weekly-goal progress for a task, when it has one. */
  goalFor?: (taskId: string) => { text: string; complete: boolean } | null;
  /** The finished summary is shown in full only where it was reached; elsewhere it is one line. */
  summaryExpanded?: boolean;
  onShowSummary?: () => void;
}

const BTN = "text-xs px-3 py-1.5 rounded-md border border-[#30384c] bg-[#212634] hover:bg-[#2a3042] text-slate-200 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed";
const PRIMARY = "text-xs font-semibold px-3 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed";

/** Stepper for the guided "Today" session: due drills, then today's plan tasks, then a summary. */
export function TodayBanner({ state, tomorrowDue, planToday = null, onNext, onSkip, onEnd, onClose, onOpenTask, onDoneTask, play = null, goalFor, summaryExpanded = true, onShowSummary }: Props) {
  const step = currentStep(state);
  const [streak, setStreak] = useState(0);
  const summaryShown = step.kind === "summary";
  useEffect(() => {
    if (!summaryShown) return;
    let live = true;
    practiceLog.all().then((ev) => live && setStreak(practiceStreak(practiceDays(ev), Date.now()))).catch(() => {});
    return () => {
      live = false;
    };
  }, [summaryShown]);

  const frame = "bg-[#151822] border border-emerald-800/60 rounded-xl px-4 py-3 flex flex-col gap-2";
  if (step.kind === "summary" && !summaryExpanded) {
    return (
      <section role="region" aria-label="Today's session" className="bg-[#151822] border border-emerald-800/60 rounded-xl px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5"><CalendarCheck className="w-4 h-4 text-emerald-400" aria-hidden /> Today done</span>
        <button type="button" onClick={onShowSummary} className="text-xs text-sky-300 hover:text-sky-200 cursor-pointer">View summary</button>
        <button type="button" onClick={onClose} className={`${BTN} ml-auto`}>Close</button>
      </section>
    );
  }
  if (step.kind === "summary") {
    const active = Object.keys(state.attempts).length > 0 || state.doneTasks.length > 0;
    const sum = summarize(state, { streakDays: Math.max(streak, active ? 1 : 0), tomorrowDue, plan: planToday });
    return (
      <section role="region" aria-label="Today's session" className={frame}>
        <h3 className="text-sm font-bold text-white flex items-center gap-1.5"><CalendarCheck className="w-4 h-4 text-emerald-400" aria-hidden /> Done for today</h3>
        <ul className="text-xs text-slate-300 flex flex-col gap-0.5">
          <li>Drills solved: {sum.drillsSolved}{sum.drillsTried > sum.drillsSolved ? ` of ${sum.drillsTried} tried` : ""}</li>
          <li>First-try accuracy: {sum.firstTryPct === null ? "no drills tried" : `${sum.firstTryPct}%`}</li>
          <li>{tasksLine(sum)}</li>
          <li>Streak: {plural(sum.streakDays, "day")} practised</li>
          <li>Due tomorrow: {sum.tomorrowDue}</li>
        </ul>
        <div><button type="button" onClick={onClose} className={PRIMARY}>Close</button></div>
      </section>
    );
  }

  const action = step.kind === "task" ? taskAction(step.task, play) : null;
  const goal = step.kind === "task" ? goalFor?.(step.task.id) ?? null : null;
  const left = step.kind === "repertoire" ? repertoireLeft(state) : drillsLeft(state);
  return (
    <section role="region" aria-label="Today's session" className={frame}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-sm font-semibold text-white" aria-live="polite">{progressLabel(state)}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {step.kind === "drills" || step.kind === "repertoire" ? (
            <>
              <button type="button" onClick={onNext} disabled={left > 0} title={left > 0 ? "Finish or skip the drills first" : undefined} className={PRIMARY}>Next</button>
              <button type="button" onClick={onSkip} className={BTN}>Skip</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => onDoneTask(step.task.id)} className={PRIMARY}>Done</button>
              <button type="button" onClick={onSkip} className={BTN}>Skip</button>
            </>
          )}
          <button type="button" onClick={onEnd} className={BTN}>End</button>
        </div>
      </div>
      {step.kind === "repertoire" ? (
        <p className="text-xs text-slate-400">Play your repertoire move from memory below. {left === 0 ? "All done here: press Next." : `${plural(left, "drill")} left.`}</p>
      ) : step.kind === "drills" ? (
        <p className="text-xs text-slate-400">Solve today's due drills below. {left === 0 ? "All done here: press Next." : `${plural(left, "drill")} left.`}</p>
      ) : (
        <div className="flex flex-col gap-1.5 items-start">
          <p className="text-xs text-slate-200 font-semibold">{step.task.title}</p>
          {step.task.detail && <p className="text-xs text-slate-400">{step.task.detail}</p>}
          {goal && <p className="text-[11px] text-emerald-300">{goal.text}{goal.complete ? " · done" : ""}</p>}
          {action?.kind === "game" && (
            <button type="button" onClick={() => onOpenTask(step.task)} className={`${BTN} inline-flex items-center gap-1`}>{action.label}</button>
          )}
          {action?.kind === "link" && step.task.kind === "play" && (
            <a href={action.url} target="_blank" rel="noopener noreferrer" className={`${BTN} inline-flex items-center gap-1 no-underline`}>{action.label} <ExternalLink className="w-3 h-3" aria-hidden /></a>
          )}
          {action?.kind === "link" && step.task.kind !== "play" && (
            <button type="button" onClick={() => onOpenTask(step.task)} className={`${BTN} inline-flex items-center gap-1`}>{action.label} <ExternalLink className="w-3 h-3" aria-hidden /></button>
          )}
        </div>
      )}
    </section>
  );
}
