import { EndgameSet, type EndgamePlayPosition } from "./EndgameSet";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ExternalLink, CheckSquare, Square, ChevronDown, ChevronUp, RotateCcw, CalendarDays, Settings2 } from "lucide-react";
import { LESSONS } from "../../data/lessons";
import { ResourceList } from "./ResourceList";
import { CoachingPrefsDialog } from "./CoachingPrefsDialog";
import { PREFERENCES_UI_ENABLED } from "../../services/coachingPrefs";
import {
  chipModels, isOverdue, isWeeklyGoalTask, NEUTRAL_COLOR, WEEKLY_GOAL_TAG, liveDetail, nextChipIndex, priorityColor, priorityIndexFor, priorityShortName, resolveSelectedDay,
  taskLabel, tasksForDay, todaySummary, weekDays, weekRangeLabel, type ChipModel, type WeekDay,
} from "../../services/planCalendar";
import { readPlanViewState, savePlanViewState } from "../../services/planViewState";
import { COST_TIP, patternExplanation } from "../../services/patterns";
import type { FocusArea, PlanTask, WeeklyPlan, FocusId } from "../../services/coachPlan";

export interface GoalView {
  text: string;
  complete: boolean;
  why: string | null;
  link: { label: string; url: string } | null;
}

interface Props {
  plan: WeeklyPlan;
  drillProgressFor: (focusId: FocusId) => number;
  /** Number of drills available for a focus area (0 disables its Start drills button). */
  drillCountFor: (focusId: FocusId) => number;
  /** Drills due for review now in a focus area; the "N due" part of the chip is omitted when absent. */
  dueCountFor?: (focusId: FocusId) => number;
  /** The stored game a task's "Open game" button opens (null = none available). Defaults to the task's own id. */
  gameIdFor?: (task: PlanTask) => string | null;
  /** Progress for a tracked-goal task (time-control goal); null for every other task and for older plans. */
  goalFor?: (task: PlanTask) => GoalView | null;
  onToggle: (taskId: string) => void;
  onRebuild: () => void;
  /** Starts or resumes the guided Today session. */
  onStartToday?: () => void;
  todayActive?: boolean;
  onStartDrills: (focusId: FocusId) => void;
  onOpenGame: (gameId: string, ply?: number) => void;
  /** Starts a must-know endgame as a game against Stockfish; the card is hidden when absent. */
  onPlayEndgame?: (position: EndgamePlayPosition) => void;
  /** The endgame just played (from the return record): its row is scrolled into view and opened. */
  focusEndgameId?: string;
  onEndgameFocusDone?: () => void;
}

const BTN_FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400";
const PRIMARY_BTN = `text-xs font-semibold px-3 py-1.5 rounded-md bg-emerald-800 hover:bg-emerald-700 text-white cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-emerald-800 ${BTN_FOCUS}`;
const SECONDARY_BTN = `text-xs px-3 py-1.5 rounded-md bg-[#212634] hover:bg-[#2a3042] border border-[#30384c] text-slate-200 cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed ${BTN_FOCUS}`;

function GoalTag() {
  return (
    <span
      className="inline-flex items-center max-w-full text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap"
      style={{ color: NEUTRAL_COLOR.color, background: NEUTRAL_COLOR.tint }}
      title="Serves your weekly time-control goal, not a priority"
    >
      <span className="truncate">{WEEKLY_GOAL_TAG}</span>
    </span>
  );
}

function PriorityTag({ rank, title }: { rank: number; title: string }) {
  const c = priorityColor(rank);
  return (
    <span
      className="inline-flex items-center max-w-full text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap"
      style={{ color: c.color, background: c.tint }}
      title={`Priority ${rank + 1}: ${title}`}
    >
      <span className="truncate">P{rank + 1} · {priorityShortName(title)}</span>
    </span>
  );
}

function Dot({ priority, done, neutral }: { priority: number; done: boolean; neutral?: boolean }) {
  const c = neutral ? NEUTRAL_COLOR.color : priorityColor(priority).color;
  return <span aria-hidden className="inline-block w-2 h-2 rounded-full shrink-0" style={done ? { background: c, border: `1.5px solid ${c}` } : { border: `1.5px solid ${c}` }} />;
}

function DayChip({ chip, selected, onSelect, tabIndex, setRef, onKeyDown }: {
  chip: ChipModel; selected: boolean; onSelect: () => void; tabIndex: number;
  setRef: (el: HTMLButtonElement | null) => void; onKeyDown: (e: React.KeyboardEvent) => void;
}) {
  const bg = chip.isToday ? "bg-[#047857] text-white border-[#047857]" : selected ? "bg-[#1f2434] text-white border-[#3a4258]" : "bg-[#11131a] text-slate-200 border-[#2b3142] hover:bg-[#171b26]";
  // On phones the full status text does not fit; show the count, and an amber bar replaces "Overdue".
  const count = chip.status.split(" · ").pop();
  return (
    <button
      type="button"
      ref={setRef}
      aria-pressed={selected}
      aria-label={chip.label}
      tabIndex={tabIndex}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={`relative min-w-0 flex flex-col items-center gap-1 rounded-lg border px-0.5 sm:px-2 py-1.5 cursor-pointer overflow-hidden ${bg} ${selected ? "ring-2 ring-slate-100" : ""} ${BTN_FOCUS}`}
    >
      <span className="text-[10px] sm:text-xs uppercase tracking-wide opacity-80">{chip.weekday}</span>
      <span className="text-base sm:text-xl font-bold leading-none">{chip.dateNum}</span>
      <span className="flex flex-wrap justify-center gap-0.5 sm:gap-1 min-h-2">
        {chip.dots.map((d, i) => <Dot key={i} priority={d.priority} done={d.done} neutral={d.neutral} />)}
      </span>
      <span className="sm:hidden text-[10px] leading-none whitespace-nowrap">{chip.rest ? "Rest" : count}</span>
      <span className="hidden sm:block text-[11px] whitespace-nowrap max-w-full truncate opacity-90">
        {chip.overdue ? <span className="text-amber-300">{chip.status}</span> : chip.status}
      </span>
      {chip.overdue && <span aria-hidden className="sm:hidden absolute left-0 right-0 bottom-0 h-1 bg-amber-400" />}
    </button>
  );
}

function TaskRow({ t, rank, plan, solved, gameId, goal, onToggle, onStartDrills, onOpenGame, available }: {
  t: PlanTask; rank: number; plan: WeeklyPlan; solved: number | null; gameId: string | null; available: number; goal: GoalView | null;
  onToggle: () => void; onStartDrills: () => void; onOpenGame: (id: string, ply?: number) => void;
}) {
  const done = !!plan.done[t.id];
  const area = plan.focus[rank];
  return (
    <li className="py-2 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4">
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <button type="button" onClick={onToggle} className={`mt-0.5 cursor-pointer rounded shrink-0 ${BTN_FOCUS}`} aria-label={done ? `Mark not done: ${t.title}` : `Mark done: ${t.title}`}>
          {done ? <CheckSquare className="w-5 h-5 text-emerald-400" /> : <Square className="w-5 h-5 text-slate-500" />}
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`text-sm font-medium ${done ? "text-slate-500 line-through" : "text-white"}`}>{t.title}</span>
            {isWeeklyGoalTask(t) ? <GoalTag /> : area && <PriorityTag rank={rank} title={area.title} />}
          </div>
          {/* One line with an ellipsis on desktop (full text in the tooltip); the solved count shares the line. */}
          <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-x-3 mt-0.5">
            <p className="text-xs text-slate-400 min-w-0 line-clamp-2 sm:line-clamp-1" title={liveDetail(t.detail, available)}>{liveDetail(t.detail, available)}</p>
            {solved !== null && t.target ? (
              <p className="text-[11px] text-emerald-300 sm:shrink-0 sm:whitespace-nowrap">{Math.min(solved, t.target)} / {t.target} solved this week</p>
            ) : null}
            {goal ? <p className="text-[11px] text-emerald-300 sm:shrink-0 sm:whitespace-nowrap">{goal.text}</p> : null}
          </div>
          {goal?.why && (
            <details className="mt-0.5 text-[11px] text-slate-400">
              <summary className={`cursor-pointer w-fit rounded ${BTN_FOCUS}`}>Why this goal</summary>
              <p className="mt-0.5 whitespace-pre-line">{goal.why}</p>
            </details>
          )}
        </div>
      </div>
      <div className="flex sm:shrink-0 [&>*]:flex-1 sm:[&>*]:flex-none">
        {t.kind === "drills" && (
          <button type="button" onClick={onStartDrills} aria-label={taskLabel("Start", t.title)} className={PRIMARY_BTN}>Start</button>
        )}
        {goal?.link && (
          <a href={goal.link.url} target="_blank" rel="noopener noreferrer" aria-label={taskLabel(goal.link.label, t.title)} className={SECONDARY_BTN}>
            {goal.link.label} <ExternalLink className="w-3 h-3" aria-hidden />
          </a>
        )}
        {t.url && (
          <a href={t.url} target="_blank" rel="noopener noreferrer" aria-label={taskLabel("Open", t.title)} className={SECONDARY_BTN}>
            Open <ExternalLink className="w-3 h-3" aria-hidden />
          </a>
        )}
        {t.gameId && (
          <button
            type="button"
            disabled={!gameId}
            title={gameId ? undefined : "This game is no longer in your library."}
            onClick={() => gameId && onOpenGame(gameId, gameId === t.gameId ? t.ply : undefined)}
            aria-label={taskLabel("Open game", t.title)}
            className={SECONDARY_BTN}
          >
            Open game
          </button>
        )}
      </div>
    </li>
  );
}

/* Short but wide windows (e.g. 1470x655): buttons move up beside the title and the chip joins the evidence row so the cards end above the fold. */
function PriorityCard({ f, rank, drillCount, dueCount, target, solved, open, onToggleLesson, onStartDrills }: {
  f: FocusArea; rank: number; drillCount: number; dueCount: number | null; target: number | null; solved: number;
  open: boolean; onToggleLesson: () => void; onStartDrills: () => void;
}) {
  const c = priorityColor(rank);
  // Pattern priorities show the same "games' worth" wording as the Patterns card, even for plans saved with the old text.
  const evidence = f.pattern ? patternExplanation({ title: f.title, ...f.pattern }) : f.evidence;
  const chipLabel = `${drillCount} ${drillCount === 1 ? "drill" : "drills"}${dueCount !== null ? ` · ${dueCount} due` : ""}`;
  const meta = (
    <>
      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#212634] border border-[#30384c] text-slate-300 whitespace-nowrap shrink-0">{chipLabel}</span>
      {target ? <span className="text-[11px] text-emerald-300 whitespace-nowrap shrink-0">{Math.min(solved, target)} / {target} solved this week</span> : null}
    </>
  );
  return (
    <div className={`min-w-0 bg-[#151822] border rounded-xl p-4 flex flex-col gap-2 [@media(max-height:800px)]:p-3 [@media(max-height:800px)]:gap-1.5 [@media(max-height:800px)_and_(min-width:1100px)]:grid [@media(max-height:800px)_and_(min-width:1100px)]:grid-cols-[minmax(0,1fr)_auto] [@media(max-height:800px)_and_(min-width:1100px)]:items-start ${open ? "border-[#3a4258]" : "border-[#2b3142]"}`}>
      {/* Number badge beside the text; the "Priority N" label is dropped on short screens (the badge and the
          colored legend still say it) so the title sits on the badge's row. */}
      <div className="flex items-start gap-2.5">
        <span className="w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0" style={{ background: c.tint, color: c.color }} aria-hidden>{rank + 1}</span>
        <div className="min-w-0 flex flex-col gap-1 [@media(max-height:800px)]:gap-0.5">
          <span className="text-[11px] uppercase tracking-wider font-semibold whitespace-nowrap [@media(max-height:800px)]:hidden" style={{ color: c.color }}>Priority {rank + 1}</span>
          <h4 className="text-white font-bold text-sm break-words [@media(max-height:800px)]:leading-6">{f.title}</h4>
          {/* Short wide screens: evidence and the drills chip share one row (R12-1). */}
          <div className="min-w-0 flex items-center gap-2">
            <p className={`min-w-0 text-xs text-slate-400 line-clamp-2 min-[900px]:line-clamp-1 [@media(max-height:800px)_and_(min-width:1100px)]:truncate`} title={f.pattern ? `${evidence} ${COST_TIP}` : evidence}>{evidence}</p>
            <div className={`hidden [@media(max-height:800px)_and_(min-width:1100px)]:flex items-center gap-2 shrink-0`}>{meta}</div>
          </div>
        </div>
      </div>
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 [@media(max-height:800px)_and_(min-width:1100px)]:hidden`}>{meta}</div>
      <div className={`flex flex-wrap items-center gap-2 mt-auto pt-1 [@media(max-height:800px)_and_(min-width:1100px)]:mt-0 [@media(max-height:800px)_and_(min-width:1100px)]:pt-0 [@media(max-height:800px)_and_(min-width:1100px)]:flex-nowrap`}>
        <button
          type="button"
          onClick={onStartDrills}
          disabled={drillCount === 0}
          title={drillCount === 0 ? "No drills from your games for this yet." : undefined}
          aria-label={`Start drills: ${f.title}`}
          className={PRIMARY_BTN}
        >
          Start drills
        </button>
        <button
          type="button"
          onClick={onToggleLesson}
          aria-expanded={open}
          aria-controls="plan-lesson-panel"
          aria-label={`${f.pattern ? "Why" : "Lesson"}: ${f.title}`}
          className={SECONDARY_BTN}
        >
          <BookOpen className="w-3.5 h-3.5" aria-hidden /> {f.pattern ? "Why" : "Lesson"}
        </button>
      </div>
      {drillCount === 0 && <span className="text-[11px] text-slate-500 col-span-2">No drills from your games for this yet.</span>}
    </div>
  );
}

/** Replaces the lesson for a pattern focus area: what the pattern is and why it was picked. */
function PatternPanel({ f, rank }: { f: FocusArea; rank: number }) {
  const p = f.pattern!;
  const c = priorityColor(rank);
  const trend = p.trend === "worsening" ? "It has been getting worse lately." : p.trend === "new" ? "It has shown up only recently." : p.trend === "steady" ? "It has stayed about the same recently." : "";
  return (
    <section
      id="plan-lesson-panel"
      aria-label={`Pattern: ${f.title}`}
      className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 md:p-5 text-sm text-slate-300"
      style={{ borderTop: `3px solid ${c.color}` }}
    >
      <div className="grid grid-cols-1 min-[900px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-5">
        <div className="space-y-3 min-w-0">
          <h4 className="text-white font-bold">{f.title}</h4>
          <p className="text-slate-300">{f.evidence}</p>
          <div className="bg-[#11131a] rounded-lg p-3">
            <h5 className="text-emerald-300 font-semibold text-xs uppercase tracking-wide mb-1">Why this pattern</h5>
            <p>
              It is {p.lift.toFixed(1)}x your usual mistake rate and holds {Math.round(p.share * 100)}% of your mistakes ({p.mistakes} in {p.games} games).
              {" "}{trend} Patterns are statistical hints from your own games, not certainties ({p.reliability} confidence).
            </p>
          </div>
          <p className="text-xs text-slate-400">The drills for this priority are exactly the mistakes in this pattern.</p>
        </div>
        <div className="space-y-3 min-w-0">
          <ResourceList focusId={f.id} />
        </div>
      </div>
    </section>
  );
}

function LessonPanel({ f, rank }: { f: FocusArea; rank: number }) {
  if (f.pattern) return <PatternPanel f={f} rank={rank} />;
  const l = LESSONS[f.lessonId];
  const c = priorityColor(rank);
  if (!l) return null;
  return (
    <section
      id="plan-lesson-panel"
      aria-label={`Lesson: ${l.title}`}
      className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 md:p-5 text-sm text-slate-300"
      style={{ borderTop: `3px solid ${c.color}` }}
    >
      <div className="grid grid-cols-1 min-[900px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-5">
        <div className="space-y-3 min-w-0">
          <h4 className="text-white font-bold">{l.title}</h4>
          <p className="text-xs text-slate-400">{f.evidence}</p>
          <p className="text-slate-400">{l.summary}</p>
          {l.sections.map((s) => (
            <div key={s.heading}>
              <h5 className="text-white font-semibold text-xs uppercase tracking-wide mb-1">{s.heading}</h5>
              {s.body.map((p, i) => <p key={i} className="mb-1.5 leading-relaxed">{p}</p>)}
            </div>
          ))}
        </div>
        <div className="space-y-3 min-w-0">
          <div className="bg-[#11131a] rounded-lg p-3">
            <h5 className="text-emerald-300 font-semibold text-xs uppercase tracking-wide mb-1">Before every move</h5>
            <ul className="list-disc pl-5 space-y-0.5">
              {l.checklist.map((x) => <li key={x}>{x}</li>)}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2">
            {[...l.puzzleThemes, ...l.further].map((r) => (
              <a key={r.url + r.label} href={r.url} target="_blank" rel="noopener noreferrer" className={`text-xs px-2.5 py-1 rounded-md bg-[#212634] border border-[#30384c] text-sky-300 hover:text-sky-200 inline-flex items-center gap-1 ${BTN_FOCUS}`}>
                {r.label} <ExternalLink className="w-3 h-3 shrink-0" aria-hidden />
              </a>
            ))}
          </div>
          <ResourceList focusId={f.id} />
        </div>
      </div>
    </section>
  );
}

function DayPanel({ d, plan, children }: { d: WeekDay; plan: WeeklyPlan; children: (tasks: PlanTask[]) => React.ReactNode }) {
  const tasks = tasksForDay(plan.tasks, d.day);
  const overdue = isOverdue(d, plan.tasks, plan.done);
  const doneN = tasks.filter((t) => plan.done[t.id]).length;
  return (
    <section aria-label={`${d.weekday} ${d.dateLabel}`} className="mt-2 rounded-lg border border-[#2b3142] bg-[#11131a] px-4 py-2">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h4 className="text-sm font-semibold text-white">{d.weekday} · {d.dateLabel}</h4>
        {d.isToday && <span className="text-[10px] uppercase tracking-wide font-semibold text-emerald-200 bg-emerald-900/60 px-2 py-0.5 rounded-full">Today</span>}
        {overdue && <span className="text-[10px] uppercase tracking-wide font-semibold text-amber-300 bg-amber-400/15 px-2 py-0.5 rounded-full">Overdue</span>}
        {tasks.length > 0 && <span className="text-xs text-slate-400 sm:ml-auto">{tasks.length} {tasks.length === 1 ? "task" : "tasks"} · {doneN} done</span>}
      </header>
      {tasks.length ? <ul className="divide-y divide-[#232733] mt-1">{children(tasks)}</ul> : <p className="text-sm text-slate-500 mt-2 pb-1">Rest day</p>}
    </section>
  );
}

export function PlanTab({ plan, drillProgressFor, drillCountFor, dueCountFor, gameIdFor, goalFor, onToggle, onRebuild, onStartToday, todayActive, onStartDrills, onOpenGame, onPlayEndgame, focusEndgameId, onEndgameFocusDone }: Props) {
  const [view, setView] = useState(readPlanViewState);
  useEffect(() => { savePlanViewState(view); }, [view]);
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const prefsButtonRef = useRef<HTMLButtonElement>(null);
  const prefsButton = !PREFERENCES_UI_ENABLED ? null : (
    <button
      ref={prefsButtonRef}
      type="button"
      onClick={() => setPrefsOpen(true)}
      className={`px-2.5 py-1.5 text-xs bg-[#212634] text-slate-200 rounded-lg border border-[#30384c] cursor-pointer hover:bg-[#2a3042] inline-flex items-center gap-1.5 whitespace-nowrap ${BTN_FOCUS}`}
      title="Practice time and coaching preferences"
      aria-haspopup="dialog"
    >
      <Settings2 className="w-3.5 h-3.5" aria-hidden /> Preferences
    </button>
  );
  const prefsDialog = PREFERENCES_UI_ENABLED && prefsOpen ? <CoachingPrefsDialog onClose={() => setPrefsOpen(false)} returnFocusTo={prefsButtonRef} /> : null;

  if (!plan.focus.length) {
    return (
      <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-6 text-sm text-slate-300">
        Not enough analyzed games yet to build a plan. Once a few games are synced and analyzed, this page will show the
        two or three things costing you the most games, a lesson for each, and a week of exercises.
        {prefsButton && <div className="mt-3">{prefsButton}</div>}
        {prefsDialog}
      </div>
    );
  }

  const doneCount = plan.tasks.filter((t) => plan.done[t.id]).length;
  const total = plan.tasks.length;
  const days = weekDays(plan.weekKey);
  const range = weekRangeLabel(days, plan.weekKey);
  const chips = chipModels(days, plan.tasks, plan.done, plan.focus);
  const selected = resolveSelectedDay(view.selectedDay, days);
  const selectedDay = days[selected];
  const calOpen = view.calendarOpen;
  const openLesson = view.openLesson && plan.focus.some((f) => f.id === view.openLesson) ? view.openLesson : null;
  const openRank = openLesson ? plan.focus.findIndex((f) => f.id === openLesson) : -1;
  const toggleLesson = (id: string) => setView((v) => ({ ...v, openLesson: v.openLesson === id ? null : id }));

  const onChipKey = (i: number) => (e: React.KeyboardEvent) => {
    const n = nextChipIndex(i, e.key, chips.length);
    if (n === null) return;
    e.preventDefault();
    chipRefs.current[n]?.focus();
  };

  return (
    <div className="flex flex-col gap-4 [@media(max-height:800px)]:gap-3">
      <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-3 sm:px-4 sm:py-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarDays className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden />
            <span className="text-white font-bold text-sm whitespace-nowrap">This week</span>
            <span className="text-xs text-slate-400 whitespace-nowrap">{range}</span>
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs text-slate-300 whitespace-nowrap">{doneCount} of {total} done</span>
            <span
              role="progressbar"
              aria-label="Weekly plan progress"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={doneCount}
              className="h-1.5 w-20 rounded-full bg-[#232733] overflow-hidden shrink-0"
            >
              <span className="block h-full bg-emerald-500" style={{ width: `${total ? (doneCount / total) * 100 : 0}%` }} />
            </span>
          </div>
          <span className="text-xs text-emerald-300 whitespace-nowrap">{todaySummary(days, plan.tasks, plan.done)}</span>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400" aria-label="Priority colors">
            {plan.focus.map((f, i) => (
              <li key={f.id} className="flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden className="w-2 h-2 rounded-full" style={{ background: priorityColor(i).color }} /> Priority {i + 1}
              </li>
            ))}
          </ul>
          <div className="ml-auto flex items-center gap-2">
            {onStartToday && <button type="button" onClick={onStartToday} className={`px-2.5 py-1.5 text-xs font-semibold bg-emerald-800 hover:bg-emerald-700 text-white rounded-lg cursor-pointer whitespace-nowrap ${BTN_FOCUS}`} title="Guided session: today's due drills, then today's tasks">{todayActive ? "Resume today" : "Today"}</button>}
            {prefsButton}
            <button
              type="button"
              onClick={onRebuild}
              className={`px-2.5 py-1.5 text-xs bg-[#212634] text-slate-200 rounded-lg border border-[#30384c] cursor-pointer hover:bg-[#2a3042] inline-flex items-center gap-1.5 whitespace-nowrap ${BTN_FOCUS}`}
              title="Rebuild from the latest games (keeps finished tasks)"
              aria-label="Rebuild plan from the latest games (keeps finished tasks)"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden /> Rebuild
            </button>
            <button
              type="button"
              onClick={() => setView((v) => ({ ...v, calendarOpen: !v.calendarOpen }))}
              aria-expanded={calOpen}
              aria-controls="plan-calendar"
              aria-label={calOpen ? "Collapse this week" : "Expand this week"}
              className={`p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-[#1a1e2b] cursor-pointer ${BTN_FOCUS}`}
            >
              {calOpen ? <ChevronUp className="w-4 h-4" aria-hidden /> : <ChevronDown className="w-4 h-4" aria-hidden />}
            </button>
          </div>
        </div>
        {calOpen && (
          <div id="plan-calendar" className="mt-2">
            <div role="group" aria-label="Days of this week" className="grid grid-cols-7 gap-1 sm:gap-2">
              {chips.map((c, i) => (
                <DayChip
                  key={c.day}
                  chip={c}
                  selected={c.day === selected}
                  tabIndex={c.day === selected ? 0 : -1}
                  setRef={(el) => { chipRefs.current[i] = el; }}
                  onSelect={() => setView((v) => ({ ...v, selectedDay: c.day }))}
                  onKeyDown={onChipKey(i)}
                />
              ))}
            </div>
            {selectedDay && (
              <DayPanel d={selectedDay} plan={plan}>
                {(tasks) => tasks.map((t) => {
                  const rank = priorityIndexFor(plan.focus, t.focusId);
                  return (
                    <TaskRow
                      key={t.id}
                      t={t}
                      rank={Math.max(rank, 0)}
                      plan={plan}
                      solved={t.kind === "drills" ? drillProgressFor(t.focusId) : null}
                      available={drillCountFor(t.focusId)}
                      gameId={t.gameId ? (gameIdFor ? gameIdFor(t) : t.gameId) : null}
                      goal={goalFor ? goalFor(t) : null}
                      onToggle={() => onToggle(t.id)}
                      onStartDrills={() => onStartDrills(t.focusId)}
                      onOpenGame={onOpenGame}
                    />
                  );
                })}
              </DayPanel>
            )}
          </div>
        )}
      </div>

      <h3 className="text-xs uppercase tracking-wider text-slate-400 font-semibold -mb-2 [@media(max-height:800px)]:sr-only">Your priorities</h3>
      <div className="grid grid-cols-1 min-[900px]:grid-cols-3 gap-3">
        {plan.focus.map((f, i) => {
          const drillsTask = plan.tasks.find((t) => t.kind === "drills" && t.focusId === f.id);
          return (
            <PriorityCard
              key={f.id}
              f={f}
              rank={i}
              drillCount={drillCountFor(f.id)}
              dueCount={dueCountFor ? dueCountFor(f.id) : null}
              target={drillsTask?.target ?? null}
              solved={drillProgressFor(f.id)}
              open={openLesson === f.id}
              onToggleLesson={() => toggleLesson(f.id)}
              onStartDrills={() => onStartDrills(f.id)}
            />
          );
        })}
      </div>
      {openLesson && openRank >= 0 && <LessonPanel f={plan.focus[openRank]} rank={openRank} />}
      {onPlayEndgame && <EndgameSet onPlay={onPlayEndgame} focusEndgameId={focusEndgameId} onFocusDone={onEndgameFocusDone} />}
      {prefsDialog}
    </div>
  );
}
