/**
 * A tracked weekly goal that nudges the player toward longer time controls: `suggestGoal` picks a
 * class and count from the player's own games, `goalProgress` counts qualifying games played in a
 * Plan week (so the Plan task ticks itself off when they sync). Pure and deterministic.
 */
import type { GameRecord, TimeClass } from "./gameTypes";

export type GoalClass = "blitz" | "rapid" | "classical";

export interface TimeControlGoal {
  timeClass: GoalClass;
  /** Games to play this week. */
  target: number;
  /** A game counts when its initial clock is at least this many seconds (and at most maxSeconds, if set). */
  minSeconds: number;
  maxSeconds?: number;
  /** Why this goal, from the player's real numbers (or a neutral sentence). */
  explain: string;
}

export interface GoalProgress {
  done: number;
  target: number;
  remaining: number;
  complete: boolean;
  /** Ids of the games that counted, oldest first. */
  gamesCounted: string[];
}

const RANKED: readonly TimeClass[] = ["bullet", "blitz", "rapid", "classical"];
const ORDER: Record<string, number> = { bullet: 0, blitz: 1, rapid: 2, classical: 3 };

/** Rating lead (points) over the most-played class that makes a longer class "your better one". */
export const STRONGER_BY = 100;
/** Rated games a class needs before its rating is trusted. */
export const MIN_RATED_GAMES = 3;
/** Below this many games a week (over the last four weeks) the target drops from 3 to 2. */
export const BUSY_WEEKLY_GAMES = 5;
export const DEFAULT_TARGET = 3;
export const LIGHT_TARGET = 2;
const FOUR_WEEKS_MS = 28 * 86_400_000;

/** Class definitions: the base-time window a game must fall in (seconds). */
export const CLASS_RULES: Record<GoalClass, { minSeconds: number; maxSeconds?: number }> = {
  blitz: { minSeconds: 180, maxSeconds: 480 },
  rapid: { minSeconds: 600 },
  classical: { minSeconds: 900 },
};

const mins = (s: number) => `${Number((s / 60).toFixed(1))}`;

/** "10+0 or longer", or "between 3 and 8 minutes" for a bounded class. */
export function goalClockLabel(g: Pick<TimeControlGoal, "minSeconds" | "maxSeconds">): string {
  return g.maxSeconds ? `between ${mins(g.minSeconds)} and ${mins(g.maxSeconds)} minutes each` : `${mins(g.minSeconds)}+0 or longer`;
}

export function goalTitle(g: Pick<TimeControlGoal, "timeClass" | "target" | "minSeconds" | "maxSeconds">): string {
  return `Play ${g.target} ${g.timeClass} games (${goalClockLabel(g)})`;
}

interface ClassStats { games: number; ratedGames: number; rating: number | null }

function classStats(games: readonly GameRecord[]): Map<TimeClass, ClassStats> {
  const out = new Map<TimeClass, ClassStats>();
  const latest = new Map<TimeClass, number>();
  for (const g of games) {
    if (!RANKED.includes(g.timeClass)) continue;
    const s = out.get(g.timeClass) ?? { games: 0, ratedGames: 0, rating: null };
    s.games++;
    const rating = g.playerColor === "w" ? g.white.rating : g.black.rating;
    if (g.rated && g.platform !== "local" && rating) {
      s.ratedGames++;
      if (g.endTime >= (latest.get(g.timeClass) ?? -Infinity)) { s.rating = rating; latest.set(g.timeClass, g.endTime); }
    }
    out.set(g.timeClass, s);
  }
  return out;
}

function ruleFor(cls: GoalClass, stay: boolean) {
  // Already playing rapid: asking for the same class again must still mean longer games.
  return stay && cls === "rapid" ? { minSeconds: 900 } : CLASS_RULES[cls];
}

/**
 * Picks this week's goal, or null when there are no games with a known time control.
 * Class: the longest class where the player has MIN_RATED_GAMES+ rated games and a rating at least
 * STRONGER_BY above their rating in their most-played class; otherwise the next class up from the
 * most-played one (bullet to blitz, blitz to rapid, rapid to classical when they play it, else longer rapid).
 * Count: 3, or 2 when they play fewer than BUSY_WEEKLY_GAMES a week.
 */
export function suggestGoal(games: readonly GameRecord[], opts: { now?: number } = {}): TimeControlGoal | null {
  const stats = classStats(games);
  const total = [...stats.values()].reduce((n, s) => n + s.games, 0);
  if (!total) return null;
  const now = opts.now ?? Date.now();

  // Most-played class; ties go to the shorter one (the bigger step is the one worth nudging).
  const most = RANKED.filter((c) => stats.has(c)).sort((a, b) => stats.get(b)!.games - stats.get(a)!.games || ORDER[a] - ORDER[b])[0];
  const mostStats = stats.get(most)!;
  const share = mostStats.games / total;

  const recent = games.filter((g) => RANKED.includes(g.timeClass) && g.endTime >= now - FOUR_WEEKS_MS && g.endTime <= now).length;
  const target = recent / 4 < BUSY_WEEKLY_GAMES ? LIGHT_TARGET : DEFAULT_TARGET;

  let cls: GoalClass | null = null;
  let gap: { rating: number; base: number } | null = null;
  if (mostStats.rating !== null) {
    for (const c of ["classical", "rapid", "blitz"] as const) {
      const s = stats.get(c);
      if (ORDER[c] > ORDER[most] && s && s.ratedGames >= MIN_RATED_GAMES && s.rating !== null && s.rating >= mostStats.rating + STRONGER_BY) {
        cls = c;
        gap = { rating: s.rating, base: mostStats.rating };
        break;
      }
    }
  }
  if (!cls) {
    cls = most === "bullet" ? "blitz" : most === "blitz" ? "rapid" : most === "rapid" && (stats.get("classical")?.games ?? 0) >= MIN_RATED_GAMES ? "classical" : most === "rapid" ? "rapid" : "classical";
  }

  const rule = ruleFor(cls, cls === most);
  const base = { timeClass: cls, target, ...rule } as const;
  const why: string[] = [];
  if (gap) why.push(`Your ${cls} rating (${gap.rating}) is ${gap.rating - gap.base} points above your ${most} rating (${gap.base})`);
  if (share >= 0.5 && cls !== most) why.push(`${Math.round(share * 100)}% of your games are ${most}`);
  const ask = `play ${target} ${cls} games (${goalClockLabel(base)}) this week.`;
  const explain = why.length
    ? `${why.join(" and ")}: ${ask}`
    : `Longer games give you time to use what you have been practising: ${ask}`;
  return { ...base, explain };
}

/** Monday 00:00 local to next Monday 00:00 local, as [start, end) in ms. DST-safe: the end is a calendar date, not start + 7*24h. */
export function weekBounds(weekKey: string): { start: number; end: number } {
  const [y, m, d] = weekKey.split("-").map(Number);
  return { start: new Date(y, m - 1, d).getTime(), end: new Date(y, m - 1, d + 7).getTime() };
}

/** True when a game's clock fits the goal. A missing initial clock is trusted to its time class. */
export function meetsGoalClock(g: Pick<GameRecord, "initialSeconds">, goal: Pick<TimeControlGoal, "minSeconds" | "maxSeconds">): boolean {
  if (g.initialSeconds == null) return true;
  return g.initialSeconds >= goal.minSeconds && (goal.maxSeconds == null || g.initialSeconds <= goal.maxSeconds);
}

/** Games in the goal's class played (ended) in [weekStart, weekEnd) that meet its clock. */
export function goalProgress(
  goal: Pick<TimeControlGoal, "timeClass" | "target" | "minSeconds" | "maxSeconds">,
  games: readonly GameRecord[], weekStart: number, weekEnd: number,
): GoalProgress {
  const counted = games
    .filter((g) => g.timeClass === goal.timeClass && g.endTime >= weekStart && g.endTime < weekEnd && meetsGoalClock(g, goal))
    .sort((a, b) => a.endTime - b.endTime || (a.id < b.id ? -1 : 1))
    .map((g) => g.id);
  const done = counted.length;
  return { done, target: goal.target, remaining: Math.max(0, goal.target - done), complete: done >= goal.target, gamesCounted: counted };
}

/** "1 / 3 rapid games this week". */
export function goalProgressText(goal: Pick<TimeControlGoal, "timeClass">, p: Pick<GoalProgress, "done" | "target">): string {
  return `${Math.min(p.done, p.target)} / ${p.target} ${goal.timeClass} games this week`;
}

/** Profile line: "Weekly goal: 1/3 rapid games done." */
export function goalProfileLine(goal: Pick<TimeControlGoal, "timeClass">, p: Pick<GoalProgress, "done" | "target">): string {
  return `Weekly goal: ${Math.min(p.done, p.target)}/${p.target} ${goal.timeClass} games done.`;
}


/** Where to start a game: Lichess when a Lichess account is synced, else Chess.com when that one is; null with neither. */
export function playLink(settings: { chesscomUsername: string; lichessUsername: string }): { label: string; url: string } | null {
  if (settings.lichessUsername.trim()) return { label: "Play on Lichess", url: "https://lichess.org/" };
  if (settings.chesscomUsername.trim()) return { label: "Play on Chess.com", url: "https://www.chess.com/play/online" };
  return null;
}
