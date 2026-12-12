/**
 * "Today" guided session: today's due drills (capped to a sensible size), then today's plan tasks one by one,
 * then a "Done for today" summary. Pure state machine; the UI (TodayBanner, ImproveView) only renders it and
 * stores it in sessionStorage. Grading, drill scheduling and the plan are not touched here.
 */
import { loadCoachingPrefs } from "./coachingPrefs";
import { MAX_SESSION_REPERTOIRE } from "./repertoireDrills";

export const MIN_PER_DRILL = 1.5;
export const DEFAULT_DAY_MINUTES = 60;
export const MAX_SESSION_DRILLS = 20;
/** Share of the day's practice minutes given to drills, bounded so 60 min -> 15 min -> 10 drills. */
export const DRILL_TIME_SHARE = 0.25;
export const DRILL_MINUTES_RANGE = { min: 5, max: 30 } as const;
export const TODAY_KEY = "omnichess_today_session_v1";

/** How many drills today's session holds: drill minutes / 1.5, at most 20, never more than are due. */
export function sessionDrillCap(dayMinutes: number | undefined, dueCount: number): number {
  const minutes = typeof dayMinutes === "number" && Number.isFinite(dayMinutes) && dayMinutes >= 0 ? dayMinutes : DEFAULT_DAY_MINUTES;
  const budget = Math.min(DRILL_MINUTES_RANGE.max, Math.max(DRILL_MINUTES_RANGE.min, minutes * DRILL_TIME_SHARE));
  return Math.max(0, Math.min(dueCount, MAX_SESSION_DRILLS, Math.floor(budget / MIN_PER_DRILL)));
}

/** Minutes available today from the coaching preferences (Monday = 0), default 60. */
export function todayMinutes(now: Date = new Date()): number {
  try {
    const m = loadCoachingPrefs().availability.minutes[(now.getDay() + 6) % 7];
    return typeof m === "number" ? m : DEFAULT_DAY_MINUTES;
  } catch {
    return DEFAULT_DAY_MINUTES;
  }
}

export interface TodayTask {
  id: string;
  title: string;
  kind: string;
  detail?: string;
  url?: string;
  /** Resolved stored game to open in Review (when the task is a review task). */
  gameId?: string;
  ply?: number;
}

export interface TodayAttempt {
  /** The first result of the visit (what the review schedule scores). */
  correct: boolean;
  solved: boolean;
}

export interface TodayState {
  v: 1;
  /** Local day this session belongs to, YYYY-MM-DD. */
  day: string;
  startedAt: number;
  drillIds: string[];
  /** Optional step: due repertoire drill ids (`rep:` ids), up to MAX_SESSION_REPERTOIRE. Absent on older saves. */
  repIds?: string[];
  tasks: TodayTask[];
  stepIndex: number;
  doneTasks: string[];
  attempts: Record<string, TodayAttempt>;
  /** True once the user pressed End or reached the summary. */
  ended: boolean;
}

export type TodayStep =
  | { kind: "drills"; id: "drills" }
  | { kind: "repertoire"; id: "repertoire" }
  | { kind: "task"; id: string; task: TodayTask }
  | { kind: "summary"; id: "summary" };

export const dayKey = (t: number | Date): string => {
  const d = typeof t === "number" ? new Date(t) : t;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export interface BuildInput {
  now: number;
  /** Due drill ids, best first (already hidden-aware). */
  dueIds: readonly string[];
  /** Due repertoire drill ids, best first; empty/absent = no repertoire step. */
  repDueIds?: readonly string[];
  /** Plan tasks scheduled for today. */
  tasks: readonly (TodayTask & { done?: boolean })[];
  minutes?: number;
}

/** Build today's session. Drill-kind tasks are covered by the drills step; finished tasks are left out. */
export function buildSession(input: BuildInput): TodayState {
  const cap = sessionDrillCap(input.minutes, input.dueIds.length);
  const tasks = input.tasks.filter((t) => t.kind !== "drills" && !t.done).map(({ done: _d, ...t }) => t);
  return {
    v: 1,
    day: dayKey(input.now),
    startedAt: input.now,
    drillIds: input.dueIds.slice(0, cap),
    ...(input.repDueIds?.length ? { repIds: input.repDueIds.slice(0, MAX_SESSION_REPERTOIRE) } : {}),
    tasks,
    stepIndex: 0,
    doneTasks: [],
    attempts: {},
    ended: false,
  };
}

export function stepsOf(s: TodayState): TodayStep[] {
  const steps: TodayStep[] = [];
  if (s.drillIds.length) steps.push({ kind: "drills", id: "drills" });
  if (s.repIds?.length) steps.push({ kind: "repertoire", id: "repertoire" });
  for (const task of s.tasks) steps.push({ kind: "task", id: task.id, task });
  steps.push({ kind: "summary", id: "summary" });
  return steps;
}

export function currentStep(s: TodayState): TodayStep {
  const steps = stepsOf(s);
  return steps[Math.min(Math.max(s.stepIndex, 0), steps.length - 1)];
}

const atSummary = (s: TodayState) => s.stepIndex >= stepsOf(s).length - 1;

/** Move to the next step (the last one is the summary, which ends the session). */
export function advance(s: TodayState): TodayState {
  if (atSummary(s)) return { ...s, ended: true };
  const stepIndex = s.stepIndex + 1;
  return { ...s, stepIndex, ended: stepIndex >= stepsOf(s).length - 1 };
}

/** Stop here: jump to the summary with what was done so far. */
export function endSession(s: TodayState): TodayState {
  return { ...s, stepIndex: stepsOf(s).length - 1, ended: true };
}

/** Mark a task done; when it is the current step, move on. Unknown ids change nothing. */
export function completeTask(s: TodayState, taskId: string): TodayState {
  if (!s.tasks.some((t) => t.id === taskId)) return s;
  const next = s.doneTasks.includes(taskId) ? s : { ...s, doneTasks: [...s.doneTasks, taskId] };
  const cur = currentStep(next);
  return cur.kind === "task" && cur.id === taskId ? advance(next) : next;
}

/** Record the result of a session drill: the first result sticks, `solved` can turn true later. Other drills are ignored. */
export function recordDrill(s: TodayState, drillId: string, r: { correct: boolean; solved: boolean }): TodayState {
  if (!s.drillIds.includes(drillId) && !s.repIds?.includes(drillId)) return s;
  const prev = s.attempts[drillId];
  const next: TodayAttempt = { correct: prev ? prev.correct : r.correct, solved: (prev?.solved ?? false) || r.solved };
  if (prev && prev.correct === next.correct && prev.solved === next.solved) return s;
  return { ...s, attempts: { ...s.attempts, [drillId]: next } };
}

export const drillsLeft = (s: TodayState): number => s.drillIds.filter((id) => !s.attempts[id]).length;
export const repertoireLeft = (s: TodayState): number => (s.repIds ?? []).filter((id) => !s.attempts[id]).length;

/** "Today: step 2 of 5 · 8 drills left". */
export function progressLabel(s: TodayState): string {
  const steps = stepsOf(s);
  const i = Math.min(Math.max(s.stepIndex, 0), steps.length - 1);
  const left = steps[i].kind === "repertoire" ? repertoireLeft(s) : drillsLeft(s);
  return `Today: step ${i + 1} of ${steps.length}${left ? ` · ${left} ${left === 1 ? "drill" : "drills"} left` : ""}`;
}

export interface TodaySummary {
  drillsSolved: number;
  drillsTried: number;
  /** Share of tried drills whose first result was right, 0..100; null when none were tried. */
  firstTryPct: number | null;
  tasksCompleted: number;
  tasksTotal: number;
  streakDays: number;
  tomorrowDue: number;
}

/** Today's plan tasks counted the way the Plan shows them: `done` is the plan's effective done map (auto-ticked included). */
export function planTaskCounts(tasks: readonly { id: string }[], done: Readonly<Record<string, boolean>>): { done: number; total: number } {
  return { done: tasks.filter((t) => !!done[t.id]).length, total: tasks.length };
}

/** The summary's task line, e.g. "Tasks: 2 of 2 done", or "No plan tasks today". */
export function tasksLine(sum: Pick<TodaySummary, "tasksCompleted" | "tasksTotal">): string {
  return sum.tasksTotal === 0 ? "No plan tasks today" : `Tasks: ${sum.tasksCompleted} of ${sum.tasksTotal} done`;
}

export function summarize(s: TodayState, extra: { streakDays: number; tomorrowDue: number; plan?: { done: number; total: number } | null }): TodaySummary {
  const tried = Object.values(s.attempts);
  const good = tried.filter((a) => a.correct).length;
  return {
    drillsSolved: tried.filter((a) => a.solved).length,
    drillsTried: tried.length,
    firstTryPct: tried.length ? Math.round((good / tried.length) * 100) : null,
    // The plan's own count when given (it includes auto-ticked and drill tasks the session leaves out).
    tasksCompleted: extra.plan ? extra.plan.done : s.doneTasks.length,
    tasksTotal: extra.plan ? extra.plan.total : s.tasks.length,
    streakDays: extra.streakDays,
    tomorrowDue: extra.tomorrowDue,
  };
}

/** Local days (YYYY-MM-DD) on which something was practised: a drill or puzzle attempt, a game, a finished task. */
export function practiceDays(events: readonly { kind: string; at: number; payload?: unknown }[]): Set<string> {
  const days = new Set<string>();
  for (const e of events) {
    const p = (e.payload ?? {}) as { done?: unknown };
    const counts = e.kind === "drill_attempt" || e.kind === "puzzle_attempt" || e.kind === "bot_game" || e.kind === "engine_match" || (e.kind === "task_done" && p.done === true);
    if (counts) days.add(dayKey(e.at));
  }
  return days;
}

/** Consecutive practised days ending today; a streak ending yesterday still counts (today is not over). */
export function practiceStreak(days: ReadonlySet<string>, now: number): number {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

/** Drills due by the end of tomorrow (still-due ones carry over). `dueAtOf` gives a drill's next review time, absent = new. */
export function dueTomorrow(ids: readonly string[], dueAtOf: (id: string) => number | undefined, now: number): number {
  const end = new Date(now);
  end.setDate(end.getDate() + 1);
  end.setHours(23, 59, 59, 999);
  return ids.filter((id) => {
    const at = dueAtOf(id);
    return at === undefined || at <= end.getTime();
  }).length;
}

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : "");

/** Parse a stored session defensively. Anything malformed, or from another day, is dropped. */
export function parseToday(raw: string | null | undefined, now: number): TodayState | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown> | null;
    if (!o || typeof o !== "object" || o.v !== 1 || o.day !== dayKey(now)) return null;
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : []);
    const tasks: TodayTask[] = [];
    for (const t of Array.isArray(o.tasks) ? o.tasks.slice(0, 50) : []) {
      const r = (t ?? {}) as Record<string, unknown>;
      const id = str(r.id, 100);
      if (!id) continue;
      const task: TodayTask = { id, title: str(r.title), kind: str(r.kind, 40) };
      if (str(r.detail, 600)) task.detail = str(r.detail, 600);
      if (str(r.url, 500)) task.url = str(r.url, 500);
      if (str(r.gameId, 100)) task.gameId = str(r.gameId, 100);
      if (typeof r.ply === "number" && Number.isFinite(r.ply)) task.ply = r.ply;
      tasks.push(task);
    }
    const attempts: Record<string, TodayAttempt> = {};
    const rawAtt = (o.attempts ?? {}) as Record<string, unknown>;
    if (rawAtt && typeof rawAtt === "object") {
      for (const [id, a] of Object.entries(rawAtt).slice(0, 200)) {
        const r = (a ?? {}) as Record<string, unknown>;
        attempts[id] = { correct: r.correct === true, solved: r.solved === true };
      }
    }
    const s: TodayState = {
      v: 1,
      day: o.day as string,
      startedAt: typeof o.startedAt === "number" && Number.isFinite(o.startedAt) ? o.startedAt : now,
      drillIds: ids(o.drillIds),
      ...(ids(o.repIds).length ? { repIds: ids(o.repIds).filter((x) => x.startsWith("rep:")).slice(0, MAX_SESSION_REPERTOIRE) } : {}),
      tasks,
      stepIndex: 0,
      doneTasks: ids(o.doneTasks).filter((id) => tasks.some((t) => t.id === id)),
      attempts,
      ended: o.ended === true,
    };
    const last = stepsOf(s).length - 1;
    const idx = typeof o.stepIndex === "number" && Number.isFinite(o.stepIndex) ? Math.round(o.stepIndex) : 0;
    s.stepIndex = Math.min(Math.max(idx, 0), last);
    return s;
  } catch {
    return null;
  }
}

export function loadToday(now: number = Date.now()): TodayState | null {
  try {
    return parseToday(sessionStorage.getItem(TODAY_KEY), now);
  } catch {
    return null;
  }
}

export const TODAY_EVENT = "omnichess:today-changed";

export function saveToday(s: TodayState | null): void {
  try {
    if (s) sessionStorage.setItem(TODAY_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(TODAY_KEY);
  } catch {
    /* storage unavailable */
  }
  try {
    window.dispatchEvent(new Event(TODAY_EVENT));
  } catch {
    /* no window (tests) */
  }
}

/** What a task's button does: a play task never opens a game (it offers the play link); review/opening tasks open theirs. */
export type TaskAction =
  | { kind: "game"; label: string }
  | { kind: "link"; label: string; url: string; external: true };

export function taskAction(task: Pick<TodayTask, "kind" | "gameId" | "url">, play: { label: string; url: string } | null): TaskAction | null {
  if (task.kind === "play") return play ? { kind: "link", label: play.label, url: play.url, external: true } : null;
  if (task.gameId) return { kind: "game", label: "Open game" };
  if (task.url) return { kind: "link", label: "Open link", url: task.url, external: true };
  return null;
}

/** The My Improvement sub-tab where a session step happens (null = leave the tab as it is). */
export function stepTab(step: TodayStep): "drills" | "repertoire" | "plan" | null {
  return step.kind === "drills" ? "drills" : step.kind === "repertoire" ? "repertoire" : step.kind === "task" ? "plan" : null;
}

/**
 * Header count: "126 due today" outside a session; inside one "7 left in this session · 126 due today". The total is
 * always everything due now (the same number as the tab badge), never the session's own queue length.
 */
export function dueHeaderText(dueTotal: number, session: { left: number } | null): string {
  if (!session) return `${dueTotal} due today`;
  return session.left > 0 ? `${session.left} left in this session · ${dueTotal} due today` : `Session drills done · ${dueTotal} due today`;
}

/** Whether the "Today" reminder shows on other top-level tabs: a running session, not yet at the summary. */
export function reminderVisible(s: TodayState | null): s is TodayState {
  return !!s && !s.ended && currentStep(s).kind !== "summary";
}
