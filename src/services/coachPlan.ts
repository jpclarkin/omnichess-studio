/**
 * Builds a weekly improvement plan from your insights: picks the 2–3 issues
 * costing you the most, explains why (with your numbers), and assigns work:
 * drills from your own mistakes, themed puzzles, lessons and game reviews.
 */
import type { Insights, MistakeExample, MistakeType, OpeningStat } from "./insights";
import { MISTAKE_LABELS, conversionCaption, timeTroubleRule } from "./insights";
import { scoreToCp } from "../engine/grading";
import { LESSONS } from "../data/lessons";
import { resourcesFor, type Resource } from "../data/resources";
import { loadResourceHistory, priorPicks, recordPick, recordedPick, saveResourceHistory, type ResourceHistoryEntry } from "./resourceHistory";
import { trendLabel, type Pattern } from "./patterns";
import { isSpecificPattern, nearestStaticFocus, type PatternFocusId, type StaticFocusId } from "./patternFocus";
import { goalTitle, type GoalClass, type TimeControlGoal } from "./timeControlGoal";

export type FocusId = StaticFocusId | PatternFocusId;

/** Turns off pattern-based focus areas in the weekly Plan (the Insights card is unaffected). */
export const PATTERN_FOCUS_ENABLED = true;
/** At most this many pattern focus areas compete with the 8 rule-based ones. */
export const MAX_PATTERN_FOCUS = 2;

/** Extra fields on a focus area that came from a mined pattern. Absent on every other area and on older saved plans. */
export interface PatternFocusInfo {
  patternId: string;
  explanation: string;
  lift: number;
  rate: number;
  baselineRate: number;
  costPct: number;
  mistakes: number;
  games: number;
  share: number;
  reliability: Pattern["reliability"];
  trend: Pattern["trend"]["status"];
}

export interface FocusArea {
  id: FocusId;
  title: string;
  evidence: string;
  /** Rough cost per game, used for ranking. */
  severity: number;
  lessonId: string;
  /** Which of your mistakes count as drills for this area. */
  drillTypes: MistakeType[];
  timeTroubleOnly?: boolean;
  opening?: OpeningStat;
  gameIds?: string[];
  /** Pattern focus areas: the exact mistakes to drill, and the pattern behind them. */
  drillIds?: string[];
  pattern?: PatternFocusInfo;
}

/** "lesson" is legacy: older saved plans have it (see resolveLegacyLessonTask); new plans use "resource". */
export type TaskKind = "lesson" | "resource" | "drills" | "puzzles" | "review" | "play" | "opening";

export interface PlanTask {
  id: string;
  day: number; // 0 = Monday
  kind: TaskKind;
  focusId: FocusId;
  title: string;
  detail: string;
  url?: string;
  gameId?: string;
  /** 1-based ply to open the game at (the move that made it worth reviewing). Absent on older plans. */
  ply?: number;
  target?: number;
  /**
   * Tracked time-control goal (kind "play"). Absent on older plans, whose play task is just a generic
   * "play 3 games" tick-box. `target` is the number of games.
   */
  goalClass?: GoalClass;
  goalMinSeconds?: number;
  goalMaxSeconds?: number;
  /** Why this goal, computed from the player's numbers when the plan was built. */
  goalWhy?: string;
}

export interface WeeklyPlan {
  weekKey: string;
  generatedAt: number;
  focus: FocusArea[];
  tasks: PlanTask[];
  done: Record<string, boolean>;
}

/** ISO-ish week key based on the local Monday. */
export function weekKey(d = new Date()): string {
  const monday = new Date(d);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const mm = String(monday.getMonth() + 1).padStart(2, "0");
  const dd = String(monday.getDate()).padStart(2, "0");
  return `${monday.getFullYear()}-${mm}-${dd}`;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const per = (n: number, games: number) => (games ? (n / games).toFixed(1) : "0");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Up to MAX_PATTERN_FOCUS of the top mined patterns (medium or high reliability, not already improving) as
 * focus areas. Severity is mistakes per analyzed game x 0.8 (x 0.9 for medium reliability), the same
 * per-game scale as the rule-based areas (whose weights run 0.5 to 1.2).
 */
export function patternFocusAreas(patterns: readonly Pattern[], windowGames: number): FocusArea[] {
  if (!PATTERN_FOCUS_ENABLED || !windowGames) return [];
  return patterns
    .filter((p) => p.reliability !== "low" && p.trend.status !== "improving" && isSpecificPattern(p.dimensions))
    .slice(0, MAX_PATTERN_FOCUS)
    .map((p) => {
      const near = nearestStaticFocus(p.dimensions);
      return {
        id: `pattern:${near}:${p.id}` as FocusId,
        title: p.title,
        evidence: p.explanation,
        severity: (p.mistakes / windowGames) * (p.reliability === "high" ? 0.8 : 0.72),
        lessonId: near,
        drillTypes: [],
        drillIds: p.drillIds,
        pattern: {
          patternId: p.id, explanation: p.explanation, lift: p.lift, rate: p.rate, baselineRate: p.baselineRate, costPct: p.costPct,
          mistakes: p.mistakes, games: p.games, share: p.share, reliability: p.reliability, trend: p.trend.status,
        },
      };
    });
}

export interface PatternPriorityNote {
  id: string;
  title: string;
  /** The trend chip text, as on the Patterns card. */
  trend: string;
}

/** Plan priorities that are patterns (ids start "pattern:"), in plan order, with their trend words. They have no row of their own in Progress. */
export function patternPriorityNotes(focus: readonly FocusArea[] | undefined, ids: readonly string[]): PatternPriorityNote[] {
  const out: PatternPriorityNote[] = [];
  for (const id of ids) {
    if (!id.startsWith("pattern:")) continue;
    const f = focus?.find((x) => x.id === id);
    if (!f?.pattern) continue;
    out.push({ id, title: f.title, trend: trendLabel({ status: f.pattern.trend, changePp: null }) ?? "no trend yet" });
  }
  return out;
}

export function rankFocusAreas(ins: Insights, patterns: readonly Pattern[] = []): FocusArea[] {
  const g = ins.windowGames;
  if (!g) return [];
  const c = ins.mistakeCounts;
  const areas: FocusArea[] = [];

  // With few games, a single occurrence is still worth working on; with more games, require a pattern.
  const add = (a: FocusArea, minCount: number, count: number) => {
    if (count >= (g < 10 ? 1 : minCount)) areas.push(a);
  };

  add(
    {
      id: "hung_material", title: LESSONS.hung_material.title, lessonId: "hung_material", drillTypes: ["hung_material"],
      evidence: `You left material en prise ${plural(c.hung_material, "time")} in your last ${plural(g, "analyzed game")} (${per(c.hung_material, g)} per game).`,
      severity: (c.hung_material / g) * 1.0,
    },
    3, c.hung_material
  );
  add(
    {
      id: "missed_tactic", title: LESSONS.missed_tactic.title, lessonId: "missed_tactic", drillTypes: ["missed_tactic"],
      evidence: `A forcing move would have won material ${plural(c.missed_tactic, "time")} and you played something else (${per(c.missed_tactic, g)} per game, last ${plural(g, "analyzed game")}).`,
      severity: (c.missed_tactic / g) * 0.9,
    },
    3, c.missed_tactic
  );
  const mates = c.missed_mate + c.allowed_mate;
  add(
    {
      id: "mates", title: LESSONS.mates.title, lessonId: "mates", drillTypes: ["missed_mate", "allowed_mate"],
      evidence:
        [c.missed_mate && `You missed ${plural(c.missed_mate, "checkmate")}`, c.allowed_mate && `${c.missed_mate ? "and allowed" : "You allowed"} ${plural(c.allowed_mate, "checkmate")}`]
          .filter(Boolean)
          .join(" ") + ` in your last ${plural(g, "analyzed game")}.`,
      severity: (mates / g) * 1.1,
    },
    2, mates
  );

  // Opening: the line costing you the most, judged by expected vs actual score.
  const weak = pickWeakOpening(ins.openings, g);
  if (weak) {
    const weakOpening = weak.opening;
    const side = weakOpening.color === "w" ? "White" : "Black";
    areas.push({
      id: "opening", title: `${LESSONS.opening.title}: ${weakOpening.name} (${side})`, lessonId: "opening",
      drillTypes: ["opening"], opening: weakOpening, gameIds: weakOpening.sampleGameIds,
      evidence: openingEvidence(weak, side),
      severity: weak.severity,
    });
  }

  const eg = ins.phase.endgame;
  const mg = ins.phase.middlegame;
  if (eg.moves >= 40 && eg.errorsPer100 !== null && mg.errorsPer100 !== null && eg.errorsPer100 > mg.errorsPer100 * 1.2) {
    areas.push({
      id: "endgame", title: LESSONS.endgame.title, lessonId: "endgame", drillTypes: ["endgame"],
      evidence: `You make ${eg.errorsPer100.toFixed(1)} mistakes per 100 endgame moves vs ${mg.errorsPer100.toFixed(1)} in the middlegame.`,
      severity: (eg.errorsPer100 / 100) * (eg.moves / g) * 0.8,
    });
  }

  if (ins.totalMistakes >= 6 && ins.timeTroubleMistakes / ins.totalMistakes >= 0.25) {
    areas.push({
      id: "time_trouble", title: LESSONS.time_trouble.title, lessonId: "time_trouble",
      drillTypes: Object.keys(MISTAKE_LABELS) as MistakeType[], timeTroubleOnly: true,
      evidence: `${pct(ins.timeTroubleMistakes / ins.totalMistakes)} of your mistakes (${ins.timeTroubleMistakes} of ${ins.totalMistakes}, last ${plural(g, "analyzed game")}) came with ${timeTroubleRule()} left on your clock.`,
      severity: (ins.timeTroubleMistakes / g) * 0.9,
    });
  }

  const { winningGames, converted, thrown } = ins.conversion;
  if (thrown.length >= 2 && winningGames > 0 && converted / winningGames < 0.8) {
    areas.push({
      id: "conversion", title: LESSONS.conversion.title, lessonId: "conversion", drillTypes: [], gameIds: thrown.slice(0, 5),
      evidence: conversionDrillEvidence(ins),
      severity: (thrown.length / g) * 1.2,
    });
  }

  add(
    {
      id: "positional", title: LESSONS.positional.title, lessonId: "positional", drillTypes: ["positional"],
      evidence: `${c.positional} of your mistakes were non-tactical (${per(c.positional, g)} per game, last ${plural(g, "analyzed game")}).`,
      severity: (c.positional / g) * 0.5,
    },
    3, c.positional
  );

  const patternAreas = patternFocusAreas(patterns, g);
  areas.push(...patternAreas);
  return reserveRuleSlot(areas.sort((a, b) => b.severity - a.severity), patternAreas);
}

/** The Plan shows this many priorities. */
export const PLAN_FOCUS_SLOTS = 3;
/** The top rule-based area keeps a Plan slot when its severity is at least this share of the best pattern's. */
export const RESERVE_RULE_RATIO = 0.6;
/** ...unless the best pattern is at least this many times more severe. */
export const PATTERN_DISPLACE_RATIO = 1.5;

/**
 * Patterns take at most 2 of the 3 Plan slots (MAX_PATTERN_FOCUS) and never push the single most severe
 * rule-based area out of the top 3 unless the best pattern is clearly (1.5x) more severe than it.
 * `sorted` is every area by severity; only the order changes.
 */
export function reserveRuleSlot(sorted: FocusArea[], patternAreas: readonly FocusArea[]): FocusArea[] {
  if (!patternAreas.length) return sorted;
  const rule = sorted.find((a) => !a.pattern);
  if (!rule) return sorted;
  const idx = sorted.indexOf(rule);
  if (idx < PLAN_FOCUS_SLOTS) return sorted;
  const best = Math.max(...patternAreas.map((a) => a.severity));
  if (rule.severity < RESERVE_RULE_RATIO * best || best >= PATTERN_DISPLACE_RATIO * rule.severity) return sorted;
  const out = sorted.slice();
  out.splice(idx, 1);
  out.splice(PLAN_FOCUS_SLOTS - 1, 0, rule);
  return out;
}

/**
 * A saved plan keeps the evidence text from when it was built, so its figures can drift from
 * the live Insights as games sync. Re-state each focus area's evidence from the current
 * insights (areas that no longer rank keep their saved text). Stored shape is unchanged.
 */
export function refreshEvidence(plan: WeeklyPlan, ins: Insights, patterns: readonly Pattern[] = []): WeeklyPlan {
  const live = new Map(rankFocusAreas(ins, patterns).map((a) => [a.id, a]));
  if (!plan.focus.some((f) => live.has(f.id) && live.get(f.id)!.evidence !== f.evidence)) return plan;
  return {
    ...plan,
    focus: plan.focus.map((f) => {
      const l = live.get(f.id);
      if (!l) return f;
      return f.pattern ? { ...f, evidence: l.evidence, drillIds: l.drillIds, pattern: l.pattern } : { ...f, evidence: l.evidence };
    }),
  };
}

/** Pawns' worth (mover's POV) at which a position counts as clearly winning; matches ConversionStats. */
export const AHEAD_CP = 300;

/** True when the position before the move was clearly winning for the player who made it. */
export function wasAhead(m: MistakeExample): boolean {
  if (!m.scoreBefore) return false;
  const cp = scoreToCp(m.scoreBefore) * (m.color === "w" ? 1 : -1);
  return cp >= AHEAD_CP;
}

function conversionDrillEvidence(ins: Insights): string {
  const n = ins.mistakes.filter(wasAhead).length;
  const tail = n ? ` ${plural(n, "mistake")} from those positions ${n === 1 ? "is" : "are"} in your drills.` : "";
  return conversionCaption(ins.conversion) + tail;
}

// ------------------------------------------------------------ weak opening
/** An opening needs this many games (with an expected figure) to be a focus area. */
export const OPENING_MIN_GAMES = 3;
/** Without expected-score data, a bigger sample is required so tiny samples don't create a focus. */
export const OPENING_FALLBACK_MIN_GAMES = 5;
/** Score this many points below the expected score = "you throw away good openings". */
export const OPENING_CONVERT_GAP = 12;
/** Average eval after move 12 at or below this (centipawns, your side) = "the opening itself is the problem". */
export const OPENING_BAD_EVAL_CP = -60;

export type WeakOpeningKind = "convert" | "bad_position" | "fallback";
export interface WeakOpening {
  opening: OpeningStat;
  kind: WeakOpeningKind;
  /** Expected minus actual score, 0..1 (0 when not underperforming or no expected figure). */
  shortfall: number;
  /** Centipawns below equal after move 12 (0 when not behind). */
  deficitCp: number;
  /** Ranking key: impact weighted by games played. */
  rank: number;
  severity: number;
}

/** The weakest opening by expected vs actual, or null. Pure; exported for tests. */
export function pickWeakOpening(openings: readonly OpeningStat[], windowGames: number): WeakOpening | null {
  const g = Math.max(1, windowGames);
  const found: WeakOpening[] = [];
  for (const o of openings) {
    const hasExpected = o.expectedScore != null && o.expectedGames >= OPENING_MIN_GAMES;
    const deficitCp = Math.max(0, -(o.avgEvalAt12 ?? 0));
    if (hasExpected) {
      if (o.games < OPENING_MIN_GAMES) continue;
      const shortfall = Math.max(0, (o.expectedScore as number) - o.score);
      const convert = shortfall * 100 >= OPENING_CONVERT_GAP - 1e-9;
      const bad = o.avgEvalAt12 != null && o.avgEvalAt12 <= OPENING_BAD_EVAL_CP;
      if (!convert && !bad) continue;
      const impact = shortfall + deficitCp / 400;
      found.push({
        opening: o, kind: bad ? "bad_position" : "convert", shortfall, deficitCp,
        rank: impact * o.games, severity: (o.games / g) * (0.5 + deficitCp / 200 + shortfall * 2),
      });
    } else if (o.games >= OPENING_FALLBACK_MIN_GAMES && ((o.avgEvalAt12 ?? 0) <= OPENING_BAD_EVAL_CP || o.score < 0.4)) {
      found.push({
        opening: o, kind: "fallback", shortfall: 0, deficitCp,
        rank: deficitCp * o.games, severity: (o.games / g) * (0.5 + deficitCp / 200),
      });
    }
  }
  found.sort((a, b) => b.rank - a.rank || b.opening.games - a.opening.games);
  return found[0] ?? null;
}

function openingEvidence(w: WeakOpening, side: string): string {
  const o = w.opening;
  const where = `${plural(o.games, "game")} as ${side} in the ${o.name}`;
  if (w.kind === "convert") {
    return `You reach fine positions here (expected ${pct(o.expectedScore as number)}) but score ${pct(o.score)} in ${where}: practise converting this opening.`;
  }
  if (w.kind === "bad_position") {
    const extra = w.shortfall * 100 >= OPENING_CONVERT_GAP ? ` and score ${pct(o.score)} against an expected ${pct(o.expectedScore as number)}` : ` (you scored ${pct(o.score)})`;
    return `You are already worse after move 12 (${(((o.avgEvalAt12 as number)) / 100).toFixed(1)} on average) in ${where}${extra}.`;
  }
  return `In ${where} you scored ${pct(o.score)}` +
    (o.avgEvalAt12 !== null ? ` and averaged ${(o.avgEvalAt12 / 100).toFixed(1)} pawns after move 12.` : ".");
}

export function drillsFor(area: FocusArea, mistakes: MistakeExample[]): MistakeExample[] {
  // Saved plans keep their stored focus areas, so key on the id rather than a flag.
  if (area.id === "conversion") return mistakes.filter(wasAhead);
  if (area.drillIds) {
    const ids = new Set(area.drillIds);
    return mistakes.filter((m) => ids.has(m.id));
  }
  return mistakes.filter((m) => area.drillTypes.includes(m.type) && (!area.timeTroubleOnly || m.timeTrouble));
}

// ------------------------------------------------------------ resources and plies

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * One free, beginner/intermediate article or video for a focus area. Never a book or paid item.
 * Deterministic in (focus, week, history): a pick already recorded for this week is reused (so rebuilding
 * the plan is stable); otherwise ids picked in the last 6 earlier weeks are avoided, falling back to the least
 * recently used when the whole pool was used; then a source already used by another focus area this week is avoided.
 */
export function pickResource(
  focusId: FocusId, key: string, usedSources: ReadonlySet<string> = new Set(), history: readonly ResourceHistoryEntry[] = [],
): Resource | null {
  const all = resourcesFor(focusId, { freeOnly: true }).filter((r) => (r.kind === "article" || r.kind === "video") && !!r.url);
  if (!all.length) return null;
  const recorded = recordedPick(history, key, focusId);
  const again = recorded && all.find((r) => r.id === recorded);
  if (again) return again;

  const prior = priorPicks(history, key, focusId);
  const lastUsed = (id: string) => prior.lastIndexOf(id); // -1 = not in the window
  const fresh = all.filter((r) => lastUsed(r.id) < 0);
  let pool = fresh;
  if (!fresh.length) {
    const oldest = Math.min(...all.map((r) => lastUsed(r.id)));
    pool = all.filter((r) => lastUsed(r.id) === oldest);
  }
  const bySource = pool.filter((r) => !usedSources.has(r.source));
  if (bySource.length) pool = bySource;
  return pool[hashStr(`${focusId}|${key}`) % pool.length];
}

function resourceTaskFields(r: Resource): Pick<PlanTask, "title" | "detail" | "url"> {
  return { title: `${r.kind === "video" ? "Watch" : "Read"}: ${r.title} (${r.source})`, detail: r.note, url: r.url };
}

const isLegacyLesson = (t: PlanTask) => t.kind === "lesson" && !t.url;

/** Legacy "Read: <lesson>" tasks (kind "lesson", no url) become the same resource task a new plan would have. Id is kept so ticks carry over. */
export function resolveLegacyLessonTask(
  task: PlanTask, key: string, usedSources: ReadonlySet<string> = new Set(), history: readonly ResourceHistoryEntry[] = [],
): PlanTask {
  if (!isLegacyLesson(task)) return task;
  const res = pickResource(task.focusId, key, usedSources, history);
  return res ? { ...task, kind: "resource", ...resourceTaskFields(res) } : task;
}

/** Applies resolveLegacyLessonTask across a plan in priority order (so sources differ); same object when nothing changes. */
export function resolveLegacyPlan(plan: WeeklyPlan, history?: readonly ResourceHistoryEntry[]): WeeklyPlan {
  if (!plan.tasks.some(isLegacyLesson)) return plan;
  history ??= loadResourceHistory(); // read only: legacy resolution never records picks
  const used = new Set<string>();
  const resolved = new Map<string, PlanTask>();
  for (const f of plan.focus) {
    const t = plan.tasks.find((x) => x.focusId === f.id && isLegacyLesson(x));
    const res = t && pickResource(f.id, plan.weekKey, used, history);
    if (t && res) {
      used.add(res.source);
      resolved.set(t.id, { ...t, kind: "resource", ...resourceTaskFields(res) });
    }
  }
  return { ...plan, tasks: plan.tasks.map((t) => resolved.get(t.id) ?? resolveLegacyLessonTask(t, plan.weekKey, new Set(), history)) };
}

/** Ply of the student's costliest mistake in a game (null when it has none). */
export function biggestMistakePly(mistakes: readonly MistakeExample[], gameId: string): number | undefined {
  let best: MistakeExample | undefined;
  for (const m of mistakes) if (m.gameId === gameId && (!best || m.winDrop > best.winDrop)) best = m;
  return best?.ply;
}

/** Ply of the student's first mistake in a game. */
export function firstMistakePly(mistakes: readonly MistakeExample[], gameId: string): number | undefined {
  let best: number | undefined;
  for (const m of mistakes) if (m.gameId === gameId && (best === undefined || m.ply < best)) best = m.ply;
  return best;
}

/** Fills `ply` on review/opening tasks saved before it existed. Same object when nothing changes. */
export function withTaskPlies(plan: WeeklyPlan, mistakes: readonly MistakeExample[]): WeeklyPlan {
  let changed = false;
  const tasks = plan.tasks.map((t) => {
    if (t.ply !== undefined || !t.gameId || (t.kind !== "review" && t.kind !== "opening")) return t;
    const ply = t.kind === "review" ? biggestMistakePly(mistakes, t.gameId) : firstMistakePly(mistakes, t.gameId);
    if (ply === undefined) return t;
    changed = true;
    return { ...t, ply };
  });
  return changed ? { ...plan, tasks } : plan;
}

/** Create this week's tasks for the top focus areas. Keeps `done` for tasks that still exist. */
export function buildWeeklyPlan(ins: Insights, previous?: WeeklyPlan | null, patterns: readonly Pattern[] = [], goal?: TimeControlGoal | null): WeeklyPlan {
  const key = weekKey();
  const focus = rankFocusAreas(ins, patterns).slice(0, PLAN_FOCUS_SLOTS);
  const tasks: PlanTask[] = [];
  let day = 0;
  const usedSources = new Set<string>();
  let history = loadResourceHistory();
  const next = () => day++ % 7;

  focus.forEach((f, idx) => {
    const lesson = LESSONS[f.lessonId];
    const drills = drillsFor(f, ins.mistakes);
    const tid = (s: string) => `${key}:${f.id}:${s}`;

    const res = pickResource(f.id, key, usedSources, history);
    if (res) {
      usedSources.add(res.source);
      history = recordPick(history, key, f.id, res.id);
      tasks.push({ id: tid("resource"), day: next(), kind: "resource", focusId: f.id, ...resourceTaskFields(res) });
    }

    if (drills.length) {
      const target = Math.min(drills.length, idx === 0 ? 10 : 6);
      tasks.push({
        id: tid("drills"), day: next(), kind: "drills", focusId: f.id, target,
        title: `Solve ${plural(target, "position")} from your own games`,
        detail: `Find the move you missed in positions where you made this mistake (${drills.length} available).`,
      });
    }

    const theme = lesson.puzzleThemes[0];
    if (theme) {
      const n = idx === 0 ? 20 : 15;
      tasks.push({ id: tid("puzzles"), day: next(), kind: "puzzles", focusId: f.id, target: n, title: `${n} puzzles — ${theme.label.replace("Lichess puzzles: ", "")}`, detail: "Themed puzzles on Lichess (free, no account needed).", url: theme.url });
    }

    if (f.id === "opening" && f.opening) {
      const g0 = f.opening.sampleGameIds[0];
      tasks.push({
        id: tid("opening"), day: next(), kind: "opening", focusId: f.id, gameId: g0, ply: g0 ? firstMistakePly(ins.mistakes, g0) : undefined,
        title: `Study your ${f.opening.name} games`,
        detail: "Open a recent game in this line, find where the evaluation first turned against you, and check that position in the opening explorer.",
      });
    }

    const reviewGame = f.gameIds?.[0] ?? drills[0]?.gameId;
    if (reviewGame) {
      tasks.push({
        id: tid("review"), day: next(), kind: "review", focusId: f.id, gameId: reviewGame,
        ply: biggestMistakePly(drills.some((d) => d.gameId === reviewGame) ? drills : ins.mistakes, reviewGame),
        title: f.id === "conversion" ? "Replay a winning position you didn't convert" : "Review one game where this happened",
        detail: "Go through it move by move before looking at the engine, and write down what you would play differently.",
      });
    }
  });

  // Rebuilding mid-week keeps the goal the week started with, so progress does not jump to another class.
  const kept = previous && previous.weekKey === key ? previous.tasks.find((t) => t.id === `${key}:play` && taskGoal(t)) : undefined;
  if (kept) goal = { ...taskGoal(kept)!, explain: kept.goalWhy ?? "" };
  if (focus.length && goal) {
    tasks.push({
      id: `${key}:play`, day: 5, kind: "play", focusId: focus[0].id, target: goal.target,
      title: goalTitle(goal),
      detail: "Games from your synced accounts count automatically once they sync, and feed next week's stats.",
      goalClass: goal.timeClass, goalMinSeconds: goal.minSeconds, goalMaxSeconds: goal.maxSeconds, goalWhy: goal.explain,
    });
  } else if (focus.length) {
    tasks.push({
      id: `${key}:play`, day: 5, kind: "play", focusId: focus[0].id, target: 3,
      title: "Play 3 games at 15+10 or slower",
      detail: `Use the checklist from "${LESSONS[focus[0].lessonId].title}" on every move. They'll sync and count toward next week's stats.`,
    });
  }

  saveResourceHistory(history);

  const done: Record<string, boolean> = {};
  if (previous && previous.weekKey === key) {
    for (const t of tasks) if (previous.done[t.id]) done[t.id] = true;
  }
  return { weekKey: key, generatedAt: Date.now(), focus, tasks: tasks.sort((a, b) => a.day - b.day), done };
}

// ------------------------------------------------------------ persistence

const PLAN_KEY = "omnichess_weekly_plan_v1";
const DRILL_KEY = "omnichess_drill_progress_v1";

export function loadPlan(): WeeklyPlan | null {
  try {
    return JSON.parse(localStorage.getItem(PLAN_KEY) ?? "null");
  } catch {
    return null;
  }
}

/** The saved plan's priorities as "title — evidence" lines, most important first (empty when there is no plan). */
export function planFocusLines(): string[] {
  return loadPlan()?.focus.slice(0, 3).map((f) => `${f.title} — ${f.evidence}`) ?? [];
}

/** The tracked goal on a task, or null for older plans / tasks without one. */
export function taskGoal(t: PlanTask): Pick<TimeControlGoal, "timeClass" | "target" | "minSeconds" | "maxSeconds"> | null {
  if (!t.goalClass || t.goalMinSeconds == null) return null;
  return { timeClass: t.goalClass, target: t.target ?? 3, minSeconds: t.goalMinSeconds, maxSeconds: t.goalMaxSeconds };
}

/** The saved plan's goal for the current week (null when none, or the plan is from an earlier week). */
export function currentPlanGoal(): { goal: NonNullable<ReturnType<typeof taskGoal>>; weekKey: string } | null {
  const plan = loadPlan();
  if (!plan || plan.weekKey !== weekKey()) return null;
  for (const t of plan.tasks) {
    const goal = taskGoal(t);
    if (goal) return { goal, weekKey: plan.weekKey };
  }
  return null;
}

export function savePlan(p: WeeklyPlan) {
  localStorage.setItem(PLAN_KEY, JSON.stringify(p));
}

export interface DrillProgress {
  attempts: number;
  solved: number;
  lastAt: number;
  lastCorrect: boolean;
  /** Leitner box 0..4; next review after 1, 2, 4, 8, 16 days. */
  box: number;
  dueAt: number;
  /**
   * Last time the drill was solved at all this visit, even after a wrong try or a hint. The review
   * schedule above only learns from the first result of a visit, so this is what the weekly plan counts.
   * Missing on data saved by older builds.
   */
  lastSolvedAt?: number;
}

export function loadDrillProgress(): Record<string, DrillProgress> {
  try {
    return JSON.parse(localStorage.getItem(DRILL_KEY) ?? "{}");
  } catch {
    return {};
  }
}

/**
 * The Leitner step shared by every drill kind: the next progress record after a first-result attempt.
 * Pure (no storage); `prev` undefined = never tried. Correct moves up a box (max 4), wrong goes back to 0.
 */
export function scheduleNext(prev: DrillProgress | undefined, correct: boolean, now: number): DrillProgress {
  const p = prev ?? { attempts: 0, solved: 0, lastAt: 0, lastCorrect: false, box: 0, dueAt: 0 };
  const box = correct ? Math.min(4, p.box + 1) : 0;
  return {
    attempts: p.attempts + 1,
    solved: p.solved + (correct ? 1 : 0),
    lastAt: now,
    lastCorrect: correct,
    box,
    dueAt: now + 2 ** box * 86_400_000,
  };
}

export function recordDrillAttempt(id: string, correct: boolean): Record<string, DrillProgress> {
  const all = loadDrillProgress();
  all[id] = scheduleNext(all[id], correct, Date.now());
  localStorage.setItem(DRILL_KEY, JSON.stringify(all));
  return all;
}

/**
 * Note that a drill was solved (possibly after a wrong try or a hint). Does not touch the review
 * schedule, which only learns from the first result of a visit (see recordDrillAttempt).
 */
export function recordDrillSolved(id: string, now = Date.now()): Record<string, DrillProgress> {
  const all = loadDrillProgress();
  const p = all[id] ?? { attempts: 0, solved: 0, lastAt: 0, lastCorrect: false, box: 0, dueAt: 0 };
  all[id] = { ...p, lastSolvedAt: now };
  localStorage.setItem(DRILL_KEY, JSON.stringify(all));
  return all;
}

/** Drills solved since the start of the given week: any solve counts, with or without a retry or hint. */
export function solvedThisWeek(progress: Record<string, DrillProgress>, ids: Set<string>, weekStartKey: string): number {
  const start = new Date(weekStartKey + "T00:00:00").getTime();
  return Object.entries(progress).filter(
    ([id, p]) => ids.has(id) && ((p.lastSolvedAt ?? 0) >= start || (p.lastCorrect && p.lastAt >= start))
  ).length;
}

/** Order drills: due/new ones first, then by how costly the mistake was. */
export function orderDrills(drills: MistakeExample[], progress: Record<string, DrillProgress>): MistakeExample[] {
  const now = Date.now();
  return [...drills].sort((a, b) => {
    const pa = progress[a.id];
    const pb = progress[b.id];
    const dueA = !pa || pa.dueAt <= now ? 0 : 1;
    const dueB = !pb || pb.dueAt <= now ? 0 : 1;
    if (dueA !== dueB) return dueA - dueB;
    return b.winDrop - a.winDrop;
  });
}

/**
 * The drill to show. The list is rebuilt whenever games or the plan change (background
 * analysis keeps saving games), so an index into it can drift onto a different drill
 * mid-attempt. The drill the user is on is therefore pinned by id; the index is only the
 * starting point before anything is pinned or if the pinned drill no longer exists.
 */
export function currentDrill(drills: MistakeExample[], pinnedId: string | null, startIdx = 0): MistakeExample | null {
  if (!drills.length) return null;
  return drills.find((d) => d.id === pinnedId) ?? drills[startIdx % drills.length];
}

/** Id of the drill after `currentId` (wrapping); the first drill if `currentId` is gone. */
export function nextDrillId(drills: MistakeExample[], currentId: string | null): string | null {
  if (!drills.length) return null;
  const i = drills.findIndex((d) => d.id === currentId);
  return drills[(i + 1) % drills.length].id;
}

/**
 * Drills tasks tick themselves off once the focus area's solved count for the week reaches the task's target
 * (the "6 / 6 solved this week" line). Returns the task ids to treat as done; an explicit tick or untick the
 * user made (`done[id] !== undefined`) always wins, so unticking keeps it unticked.
 */
export function autoDoneDrillTasks(tasks: readonly PlanTask[], done: Record<string, boolean>, solvedFor: (focusId: FocusId) => number): string[] {
  const out: string[] = [];
  for (const t of tasks) {
    if (t.kind !== "drills" || !t.target || done[t.id] !== undefined) continue;
    if (solvedFor(t.focusId) >= t.target) out.push(t.id);
  }
  return out;
}
