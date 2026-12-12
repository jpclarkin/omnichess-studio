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
