import { useEffect, useState } from "react";
import { BookOpen, Target, Puzzle, Search, Swords, ExternalLink, CheckSquare, Square, ChevronDown, ChevronUp, RotateCcw, CalendarDays } from "lucide-react";
import { LESSONS } from "../../data/lessons";
import { ResourceList } from "./ResourceList";
import { isOverdue, tasksForDay, todaySummary, weekDays, weekRangeLabel, type WeekDay } from "../../services/planCalendar";
import { readPlanViewState, savePlanViewState } from "../../services/planViewState";
import type { FocusArea, PlanTask, WeeklyPlan, FocusId } from "../../services/coachPlan";

const ICONS: Record<PlanTask["kind"], typeof BookOpen> = {
  lesson: BookOpen, drills: Target, puzzles: Puzzle, review: Search, opening: Search, play: Swords,
};

interface Props {
  plan: WeeklyPlan;
  drillProgressFor: (focusId: FocusId) => number;
  /** Number of drills available for a focus area (0 disables its Start drills button). */
  drillCountFor: (focusId: FocusId) => number;
  onToggle: (taskId: string) => void;
  onRebuild: () => void;
  onStartDrills: (focusId: FocusId) => void;
  onOpenGame: (gameId: string) => void;
}

export function LessonCard({ lessonId, defaultOpen = false }: { lessonId: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const l = LESSONS[lessonId];
  if (!l) return null;
  return (
    <div className="bg-[#11131a] border border-[#232733] rounded-xl">
      <button onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between px-4 py-3 text-left cursor-pointer">
        <span className="text-sm font-semibold text-white flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-emerald-400" /> Lesson: {l.title}
        </span>
        {open ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
      </button>
      {open && (
        <div className="px-4 pb-4 text-sm text-slate-300 space-y-3">
          <p className="text-slate-400">{l.summary}</p>
          {l.sections.map((s) => (
            <div key={s.heading}>
              <h4 className="text-white font-semibold text-xs uppercase tracking-wide mb-1">{s.heading}</h4>
              {s.body.map((p, i) => (
                <p key={i} className="mb-1.5 leading-relaxed">{p}</p>
              ))}
            </div>
          ))}
          <div className="bg-[#161a24] rounded-lg p-3">
            <h4 className="text-emerald-300 font-semibold text-xs uppercase tracking-wide mb-1">Before every move</h4>
            <ul className="list-disc pl-5 space-y-0.5">
              {l.checklist.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2">
            {[...l.puzzleThemes, ...l.further].map((r) => (
              <a key={r.url + r.label} href={r.url} target="_blank" rel="noreferrer" className="text-xs px-2.5 py-1 rounded-md bg-[#212634] border border-[#30384c] text-sky-300 hover:text-sky-200 flex items-center gap-1">
                {r.label} <ExternalLink className="w-3 h-3" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const BTN_FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400";

function FocusRow({ f, rank, drillCount, open, onToggleOpen, onStartDrills }: {
  f: FocusArea; rank: number; drillCount: number; open: boolean; onToggleOpen: () => void; onStartDrills: () => void;
}) {
  const panelId = `focus-panel-${f.id}`;
  return (
    <div className="bg-[#151822] border border-[#2b3142] rounded-xl">
      <div className="flex items-center gap-2 p-2 pr-3">
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`${open ? "Collapse" : "Expand"} priority ${rank}: ${f.title}`}
          className={`flex-1 min-w-0 flex items-center gap-3 text-left px-2 py-1.5 rounded-lg cursor-pointer hover:bg-[#1a1e2b] ${BTN_FOCUS}`}
        >
          {open ? <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden />}
          <span className="min-w-0 flex-1 flex flex-col md:flex-row md:items-center md:gap-3">
            <span className="shrink-0 flex items-baseline gap-2">
              <span className="text-[11px] uppercase tracking-wider text-amber-300 font-semibold">Priority {rank}</span>
              <span className="text-white font-bold text-sm">{f.title}</span>
            </span>
            {!open && <span className="text-xs text-slate-400 truncate min-w-0">{f.evidence}</span>}
          </span>
          <span className="shrink-0 text-[11px] px-2 py-0.5 rounded-full bg-[#212634] border border-[#30384c] text-slate-300">
            {drillCount} {drillCount === 1 ? "drill" : "drills"}
          </span>
        </button>
        <button
          type="button"
          onClick={onStartDrills}
          disabled={drillCount === 0}
          title={drillCount === 0 ? "No drills from your games for this yet." : undefined}
          className={`shrink-0 text-xs px-3 py-1.5 rounded-md bg-emerald-800 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-emerald-800 ${BTN_FOCUS}`}
        >
          Start drills
        </button>
      </div>
      {open && (
        <div id={panelId} className="px-4 pb-4 pt-1 flex flex-col gap-3">
          <p className="text-xs text-slate-400">{f.evidence}</p>
          <LessonCard lessonId={f.lessonId} defaultOpen />
          <ResourceList focusId={f.id} />
          {drillCount === 0 && <span className="text-[11px] text-slate-500">No drills from your games for this yet.</span>}
          {drillCount > 0 && <span className="text-[11px] text-slate-500">{drillCount} from your games</span>}
        </div>
      )}
    </div>
  );
}

interface TaskActions {
  done: Record<string, boolean>;
  drillProgressFor: (focusId: FocusId) => number;
  onToggle: (taskId: string) => void;
  onStartDrills: (focusId: FocusId) => void;
  onOpenGame: (gameId: string) => void;
}

function TaskItem({ t, a }: { t: PlanTask; a: TaskActions }) {
  const Icon = ICONS[t.kind];
  const done = !!a.done[t.id];
  const solved = t.kind === "drills" ? a.drillProgressFor(t.focusId) : null;
  return (
    <li className="py-2 flex items-start gap-2">
      <button type="button" onClick={() => a.onToggle(t.id)} className={`mt-0.5 cursor-pointer rounded ${BTN_FOCUS}`} aria-label={done ? `Mark not done: ${t.title}` : `Mark done: ${t.title}`}>
        {done ? <CheckSquare className="w-4 h-4 text-emerald-400" /> : <Square className="w-4 h-4 text-slate-500" />}
      </button>
      <Icon className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden />
      <div className="flex-1 min-w-0">
        <div className={`text-sm break-words ${done ? "text-slate-500 line-through" : "text-white"}`}>{t.title}</div>
        <div className="text-xs text-slate-400">{t.detail}</div>
        {solved !== null && t.target && (
          <div className="text-[11px] text-emerald-300 mt-0.5">{Math.min(solved, t.target)} / {t.target} solved this week</div>
        )}
        <div className="flex flex-wrap gap-1.5 mt-1.5 empty:hidden">
          {t.kind === "drills" && (
            <button type="button" onClick={() => a.onStartDrills(t.focusId)} className={`text-xs px-2.5 py-1 rounded-md bg-emerald-800 hover:bg-emerald-700 text-white cursor-pointer ${BTN_FOCUS}`}>Start</button>
          )}
          {t.url && (
            <a href={t.url} target="_blank" rel="noopener noreferrer" className={`text-xs px-2.5 py-1 rounded-md bg-[#212634] border border-[#30384c] text-sky-300 flex items-center gap-1 ${BTN_FOCUS}`}>
              Open <ExternalLink className="w-3 h-3" aria-hidden />
            </a>
          )}
          {t.gameId && (
            <button type="button" onClick={() => a.onOpenGame(t.gameId!)} className={`text-xs px-2.5 py-1 rounded-md bg-[#212634] border border-[#30384c] text-slate-200 cursor-pointer ${BTN_FOCUS}`}>Open game</button>
          )}
        </div>
      </div>
    </li>
  );
}

function DayCard({ d, plan, a }: { d: WeekDay; plan: WeeklyPlan; a: TaskActions }) {
  const tasks = tasksForDay(plan.tasks, d.day);
  const overdue = isOverdue(d, plan.tasks, plan.done);
  return (
    <section
      aria-label={`${d.weekday} ${d.dateLabel}${d.isToday ? " (today)" : ""}`}
      className={`rounded-lg border p-3 min-w-0 ${d.isToday ? "border-emerald-500 ring-2 ring-emerald-500/40 bg-[#161c1d]" : "border-[#2b3142] bg-[#11131a]"} ${d.isPast && !overdue ? "opacity-60" : ""}`}
    >
      <header className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h4 className="text-sm font-semibold text-white">{d.weekday}</h4>
        <span className="text-[11px] text-slate-400">{d.dateLabel}</span>
        {d.isToday && <span className="text-[10px] uppercase tracking-wide font-semibold text-emerald-300">Today</span>}
        {overdue && <span className="text-[10px] uppercase tracking-wide font-semibold text-amber-300">Overdue</span>}
      </header>
      {tasks.length ? (
        <ul className="divide-y divide-[#232733] mt-1">
          {tasks.map((t) => <TaskItem key={t.id} t={t} a={a} />)}
        </ul>
      ) : (
        <p className="text-xs text-slate-500 mt-2">Rest day</p>
      )}
    </section>
  );
}

export function PlanTab({ plan, drillProgressFor, drillCountFor, onToggle, onRebuild, onStartDrills, onOpenGame }: Props) {
  const [view, setView] = useState(readPlanViewState);
  useEffect(() => { savePlanViewState(view); }, [view]);

  if (!plan.focus.length) {
    return (
      <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-6 text-sm text-slate-300">
        Not enough analyzed games yet to build a plan. Once a few games are synced and analyzed, this page will show the
        two or three things costing you the most games, a lesson for each, and a week of exercises.
      </div>
    );
  }

  const doneCount = plan.tasks.filter((t) => plan.done[t.id]).length;
  const total = plan.tasks.length;
  const days = weekDays(plan.weekKey);
  const range = weekRangeLabel(days, plan.weekKey);
  const actions: TaskActions = { done: plan.done, drillProgressFor, onToggle, onStartDrills, onOpenGame };
  const calOpen = view.calendarOpen;
  const openSet = new Set(view.openFocus);
  const allOpen = plan.focus.every((f) => openSet.has(f.id));
  const toggleFocus = (id: string) =>
    setView((v) => ({ ...v, openFocus: v.openFocus.includes(id) ? v.openFocus.filter((x) => x !== id) : [...v.openFocus, id] }));

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-[#151822] border border-[#2b3142] rounded-xl">
        <div className="flex items-center gap-2 p-2 pr-3">
          <button
            type="button"
            onClick={() => setView((v) => ({ ...v, calendarOpen: !v.calendarOpen }))}
            aria-expanded={calOpen}
            aria-controls="plan-calendar"
            className={`flex-1 min-w-0 flex items-center gap-3 text-left px-2 py-1.5 rounded-lg cursor-pointer hover:bg-[#1a1e2b] ${BTN_FOCUS}`}
          >
            {calOpen ? <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden />}
            <CalendarDays className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-white font-bold text-sm">This week</span>
                <span className="text-xs text-slate-400">{range}</span>
              </span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                <span className="text-xs text-slate-300">{doneCount} of {total} done</span>
                <span
                  role="progressbar"
                  aria-label="Weekly plan progress"
                  aria-valuemin={0}
                  aria-valuemax={total}
                  aria-valuenow={doneCount}
                  className="h-1.5 w-24 rounded-full bg-[#232733] overflow-hidden"
                >
                  <span className="block h-full bg-emerald-500" style={{ width: `${total ? (doneCount / total) * 100 : 0}%` }} />
                </span>
                <span className="text-xs text-emerald-300">{todaySummary(days, plan.tasks, plan.done)}</span>
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={onRebuild}
            className={`shrink-0 p-2 bg-[#212634] text-slate-200 rounded-lg border border-[#30384c] cursor-pointer hover:bg-[#2a3042] ${BTN_FOCUS}`}
            title="Rebuild from the latest games (keeps finished tasks)"
            aria-label="Rebuild plan from the latest games (keeps finished tasks)"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden />
          </button>
        </div>
        {calOpen && (
          <div id="plan-calendar" className="px-3 pb-3">
            <p className="text-xs text-slate-400 mb-2">The plan rebuilds each Monday from your latest games.</p>
            <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
              {days.map((d) => <DayCard key={d.day} d={d} plan={plan} a={actions} />)}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between">
        <h3 className="text-xs uppercase tracking-wider text-slate-400 font-semibold">Your priorities</h3>
        <button
          type="button"
          onClick={() => setView((v) => ({ ...v, openFocus: allOpen ? [] : plan.focus.map((f) => f.id) }))}
          className={`text-xs text-sky-300 hover:text-sky-200 cursor-pointer rounded px-1 ${BTN_FOCUS}`}
        >
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      </div>
      <div className="flex flex-col gap-2 -mt-2">
        {plan.focus.map((f, i) => (
          <FocusRow
            key={f.id}
            f={f}
            rank={i + 1}
            drillCount={drillCountFor(f.id)}
            open={openSet.has(f.id)}
            onToggleOpen={() => toggleFocus(f.id)}
            onStartDrills={() => onStartDrills(f.id)}
          />
        ))}
      </div>
    </div>
  );
}
