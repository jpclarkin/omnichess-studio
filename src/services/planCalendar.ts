/** Pure helpers for the Plan tab's week calendar. */
import type { PlanTask } from "./coachPlan";

export interface WeekDay {
  /** 0 = Monday .. 6 = Sunday. */
  day: number;
  weekday: string;
  /** e.g. "Dec 8". */
  dateLabel: string;
  isToday: boolean;
  /** Strictly before today (so a stale weekKey from a past week has every day past). */
  isPast: boolean;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Parse a local "YYYY-MM-DD"; null if malformed. */
function parseKey(key: string): { y: number; m: number; d: number } | null {
  const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!mt) return null;
  const y = +mt[1], m = +mt[2], d = +mt[3];
  const chk = new Date(y, m - 1, d);
  if (chk.getFullYear() !== y || chk.getMonth() !== m - 1 || chk.getDate() !== d) return null;
  return { y, m, d };
}

/** The seven days of the week starting at the local Monday `weekKey`. Calendar arithmetic, so DST-safe. */
export function weekDays(weekKey: string, now: Date = new Date()): WeekDay[] {
  const p = parseKey(weekKey);
  if (!p) return [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return WEEKDAYS.map((weekday, i) => {
    const dt = new Date(p.y, p.m - 1, p.d + i);
    const t = dt.getTime();
    return { day: i, weekday, dateLabel: `${MONTHS[dt.getMonth()]} ${dt.getDate()}`, isToday: t === today, isPast: t < today };
  });
}

/** "Dec 8 - Dec 14" (or the raw key if it cannot be parsed). */
export function weekRangeLabel(days: WeekDay[], fallback = ""): string {
  return days.length ? `${days[0].dateLabel} - ${days[days.length - 1].dateLabel}` : fallback;
}

export function tasksForDay(tasks: readonly PlanTask[], day: number): PlanTask[] {
  return tasks.filter((t) => t.day === day);
}

export function openTasksForDay(tasks: readonly PlanTask[], done: Record<string, boolean>, day: number): PlanTask[] {
  return tasksForDay(tasks, day).filter((t) => !done[t.id]);
}

/** A past day that still has unfinished tasks. */
export function isOverdue(d: WeekDay, tasks: readonly PlanTask[], done: Record<string, boolean>): boolean {
  return d.isPast && openTasksForDay(tasks, done, d.day).length > 0;
}

/** One-line "today" summary for the collapsed calendar. */
export function todaySummary(days: readonly WeekDay[], tasks: readonly PlanTask[], done: Record<string, boolean>): string {
  const today = days.find((d) => d.isToday);
  if (!today) return "Nothing scheduled today";
  const all = tasksForDay(tasks, today.day);
  if (!all.length) return "Nothing scheduled today";
  const open = openTasksForDay(tasks, done, today.day).length;
  if (!open) return "Today: all done";
  return `Today: ${open} ${open === 1 ? "task" : "tasks"} to do`;
}

const FULL_WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Colors per priority rank (0-based): sky, amber, violet. `tint` is the 15% background. */
export const PRIORITY_COLORS = [
  { color: "#38bdf8", tint: "rgba(56,189,248,0.15)" },
  { color: "#fbbf24", tint: "rgba(251,191,36,0.15)" },
  { color: "#c4b5fd", tint: "rgba(196,181,253,0.15)" },
] as const;

export function priorityColor(index: number): (typeof PRIORITY_COLORS)[number] {
  return PRIORITY_COLORS[Math.min(Math.max(index, 0), PRIORITY_COLORS.length - 1)];
}

/** 0-based priority rank of a task, from its focusId's position in the plan's focus list (-1 if unknown). */
export function priorityIndexFor(focus: readonly { id: string }[], focusId: string): number {
  return focus.findIndex((f) => f.id === focusId);
}

/** Tag text for a task that serves the weekly play goal rather than a priority. */
export const WEEKLY_GOAL_TAG = "Weekly goal";
/** Neutral grey for the weekly-goal tag and its week-strip dot. */
export const NEUTRAL_COLOR = { color: "#94a3b8", tint: "rgba(148,163,184,0.15)" } as const;

/** Weekly-goal (play) tasks serve the time-control goal, not a priority, so they carry no P-number. */
export const isWeeklyGoalTask = (t: Pick<PlanTask, "kind">): boolean => t.kind === "play";

/** The pill for a task: the weekly goal, a priority rank (0-based) with the focus title, or none. */
export function taskTag(focus: readonly { id: string; title: string }[], t: Pick<PlanTask, "kind" | "focusId">):
  { kind: "goal"; label: string } | { kind: "priority"; rank: number; title: string } | null {
  if (isWeeklyGoalTask(t)) return { kind: "goal", label: WEEKLY_GOAL_TAG };
  const rank = priorityIndexFor(focus, t.focusId);
  return rank >= 0 ? { kind: "priority", rank, title: focus[rank].title } : null;
}

/** Short tag name: the focus title up to any colon ("Opening: Englund (Black)" -> "Opening"). */
export function priorityShortName(title: string): string {
  return title.split(":")[0].trim();
}

export interface ChipDot { priority: number; done: boolean; neutral?: boolean }
export interface ChipModel {
  day: number;
  weekday: string;
  dateNum: number;
  dots: ChipDot[];
  /** Status line, e.g. "Today · 0/2", "Overdue · 0/2", "0/2", "Rest". */
  status: string;
  /** Accessible name, e.g. "Friday, Dec 11, today, 0 of 2 done". */
  label: string;
  isToday: boolean;
  overdue: boolean;
  rest: boolean;
  total: number;
  doneCount: number;
}

export function chipModels(
  days: readonly WeekDay[],
  tasks: readonly PlanTask[],
  done: Record<string, boolean>,
  focus: readonly { id: string }[],
): ChipModel[] {
  return days.map((d) => {
    const dayTasks = tasksForDay(tasks, d.day);
    const doneCount = dayTasks.filter((t) => done[t.id]).length;
    const total = dayTasks.length;
    const overdue = isOverdue(d, tasks, done);
    const rest = total === 0;
    const progress = `${doneCount}/${total}`;
    const status = rest ? (d.isToday ? "Today · Rest" : "Rest") : d.isToday ? `Today · ${progress}` : overdue ? `Overdue · ${progress}` : progress;
    const dateNum = Number(d.dateLabel.split(" ")[1]);
    const label =
      `${FULL_WEEKDAYS[d.day]}, ${d.dateLabel}` +
      (d.isToday ? ", today" : "") +
      (overdue ? ", overdue" : "") +
      (rest ? ", rest day" : `, ${doneCount} of ${total} done`);
    return {
      day: d.day, weekday: d.weekday, dateNum, status, label, isToday: d.isToday, overdue, rest, total, doneCount,
      dots: dayTasks.map((t) => ({ priority: priorityIndexFor(focus, t.focusId), done: !!done[t.id], ...(isWeeklyGoalTask(t) ? { neutral: true } : {}) })),
    };
  });
}

/** The day to show selected: the remembered one if valid, else today, else Monday. */
export function resolveSelectedDay(saved: number | null, days: readonly WeekDay[]): number {
  if (saved !== null && saved >= 0 && saved < days.length) return saved;
  const today = days.find((d) => d.isToday);
  return today ? today.day : 0;
}

/** Roving-focus arrow-key navigation over `count` chips. Returns the new index, or null for other keys. */
export function nextChipIndex(current: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight": case "ArrowDown": return Math.min(count - 1, current + 1);
    case "ArrowLeft": case "ArrowUp": return Math.max(0, current - 1);
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}

/**
 * Task detail with the "N available" count made live. Plans saved before this change carry a stale
 * count baked into the text; swap it for the current number.
 */
export function liveDetail(detail: string, available: number): string {
  return detail.replace(/\d+ available/, `${available} available`);
}

/**
 * The game a task's "Open game" button should open. Saved game ids can go stale (game deleted or
 * pruned), so prefer the task's own id when it still exists, else fall back to the area's games.
 */
export function resolveTaskGameId(
  taskGameId: string | undefined,
  candidates: readonly (string | undefined)[],
  existing: ReadonlySet<string>,
): string | null {
  if (taskGameId && existing.has(taskGameId)) return taskGameId;
  return candidates.find((id): id is string => !!id && existing.has(id)) ?? null;
}

/** Accessible name "Verb: title" without doubling the verb when the title already starts with it ("Read: Read: ..."). */
export function taskLabel(verb: string, title: string): string {
  return title.toLowerCase().startsWith(`${verb.toLowerCase()}:`) ? title : `${verb}: ${title}`;
}
