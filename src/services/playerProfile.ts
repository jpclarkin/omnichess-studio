/**
 * A compact, evidence-backed picture of WHO the student is, built only from games already in the
 * archive (past games; never the game in progress), the opening repertoire and the weekly plan.
 * Pure functions: `buildPlayerProfile` -> structured data, `formatPlayerProfile` -> a short string
 * for the coach prompt. Claims below a minimum sample are withheld ("not enough games yet").
 *
 * The cache at the bottom keeps a synchronously readable, lazily refreshed copy so callers that
 * cannot await (the coach's per-question `getExtras`) never read the archive themselves.
 */
import { minePatterns } from "./patterns";
import type { GamePhase } from "../types/chess";
import type { GameRecord, TimeClass } from "./gameStore";
import { profileComparisonLine, compareTimeControls } from "./timeControlCompare";
import { computeInsightsByTimeControl, TC_LABELS, TC_KEYS, type TcKey } from "./timeControlFilter";
import { computeInsights, MISTAKE_LABELS, timeTroubleRule, type MistakeType } from "./insights";
import { goalProfileLine, goalProgress, weekBounds, type TimeControlGoal } from "./timeControlGoal";
import { buildOpeningTree } from "./openingTree";
import { computeAllProgress, progressProfileLine } from "./progress";
import { compareToRepertoire, parseRepertoire, type RepertoireColor } from "./repertoire";

/** Minimum samples before the profile states something. */
export const MIN_ANALYZED_GAMES = 5;
export const MIN_OPENING_GAMES = 3;
export const MIN_MISTAKES_PER_TYPE = 3;
export const MIN_TOTAL_MISTAKES = 8;
export const MIN_PHASE_MOVES = 30;
export const MIN_REPERTOIRE_GAMES = 5;
/** Below this many analysed games the patterns are tentative (three times the minimum). */
export const SMALL_SAMPLE_GAMES = MIN_ANALYZED_GAMES * 3;
/** Minimum analysed games for a time control to get its own profile line. */
export const MIN_TC_GAMES = MIN_ANALYZED_GAMES;

export interface ProfileRating {
  timeClass: TimeClass;
  platform: string;
  rating: number;
  /** Rated games with this time control. */
  games: number;
}

export interface ProfileOpening {
  name: string;
  games: number;
  /** 0..1 */
  score: number;
}

export interface PlayerProfile {
  gamesTotal: number;
  analyzedGames: number;
  /** True when there is enough analysed data for the pattern claims below. */
  reliable: boolean;
  record: { win: number; draw: number; loss: number };
  ratings: ProfileRating[];
  /** Most recently played rated time control first. */
  latestRating: number | null;
  openings: {
    w: { most: ProfileOpening[]; weakest: ProfileOpening | null; strongest: ProfileOpening | null };
    b: { most: ProfileOpening[]; weakest: ProfileOpening | null; strongest: ProfileOpening | null };
  };
  topMistakes: { type: MistakeType; label: string; count: number; perGame: number }[];
  /** null when too few mistakes to say. */
  mistakeSample: number;
  phaseAccuracy: Partial<Record<GamePhase, number>>;
  timeTroubleShare: number | null;
  /** Performance-vs-rating gap in the time control with the most estimated games. */
  trend: { timeClass: TimeClass; gap: number; window: number; summary: string } | null;
  repertoire: { w: RepertoireNote | null; b: RepertoireNote | null; imported: boolean };
  planFocus: string[];
  /** "Weekly goal: 1/3 rapid games done." when this week's plan has a time-control goal. Absent on older cached profiles. */
  weeklyGoal?: string | null;
  /** Winning positions (reached +3 or better) and how many were converted; null when none or unreliable. */
  conversion: { winningGames: number; converted: number } | null;
  /** Games analysed in the stats window (what every pattern below is based on). */
  windowGames: number;
  /** Per-time-control stats, only for time controls with MIN_TC_GAMES+ analysed games, and only when at least two qualify. */
  byTimeControl: ProfileTimeControl[];
  /** Top mined patterns (medium or high reliability); empty when there are too few analysed games. */
  patterns: { title: string; lift: number; games: number; trend: string }[];
  /** One line such as "Blitz vs rapid: hangs material about twice as often in blitz"; only when a clear difference exists. */
  timeControlNote: string | null;
  /** One line naming the clearest measurably improving / worsening area vs the player's own earlier games; null when none is clear. */
  progressLine: string | null;
}

export interface ProfileTimeControl {
  timeClass: TcKey;
  label: string;
  games: number;
  accuracy: number | null;
  /** Share (0..1) of that time control's mistakes made in time trouble; null with too few mistakes. */
  timeTroubleShare: number | null;
  mistakes: number;
  topMistake: { label: string; count: number } | null;
}

export interface RepertoireNote {
  games: number;
  leftGames: number;
  /** Most frequent departure, if any. */
  topDeparture: { lineSan: string[]; played: string; expected: string[]; games: number } | null;
}

export interface ProfileOptions {
  repertoire?: { w: string; b: string };
  planFocus?: string[];
  /** This week's tracked time-control goal (see coachPlan.currentPlanGoal). */
  weeklyGoal?: { goal: Pick<TimeControlGoal, "timeClass" | "target" | "minSeconds" | "maxSeconds">; weekKey: string } | null;
  /** Cap on how many recent analysed games feed the stats (default 100). */
  window?: number;
}

const pct = (x: number) => Math.round(x * 100);

function openingsFor(all: ReturnType<typeof computeInsights>["openings"], color: "w" | "b") {
  const rows = all.filter((o) => o.color === color && o.games >= MIN_OPENING_GAMES && o.name !== "Unknown opening");
  const most = [...rows].sort((a, b) => b.games - a.games).slice(0, 3).map((o) => ({ name: o.name, games: o.games, score: o.score }));
  let weakest: ProfileOpening | null = null;
  let strongest: ProfileOpening | null = null;
  if (rows.length >= 2) {
    const byScore = [...rows].sort((a, b) => a.score - b.score);
    const lo = byScore[0];
    const hi = byScore[byScore.length - 1];
    if (hi.score - lo.score >= 0.15) {
      weakest = { name: lo.name, games: lo.games, score: lo.score };
      strongest = { name: hi.name, games: hi.games, score: hi.score };
    }
  }
  return { most, weakest, strongest };
}

function repertoireNote(games: GameRecord[], pgn: string, color: RepertoireColor): RepertoireNote | null {
  if (!pgn.trim()) return null;
  const parsed = parseRepertoire(pgn, color);
  if (!parsed.index.size) return null;
  const tree = buildOpeningTree(games, { color });
  const n = tree.gamesByColor[color];
  if (n < MIN_REPERTOIRE_GAMES) return { games: n, leftGames: 0, topDeparture: null };
  const { deviations } = compareToRepertoire(tree, parsed.index, color);
  const left = Math.min(n, deviations.reduce((s, d) => s + d.games, 0));
  const top = deviations[0];
  return {
    games: n,
    leftGames: left,
    topDeparture: top && top.games >= 2 ? { lineSan: top.lineSan, played: top.san, expected: top.expected, games: top.games } : null,
  };
}

/** Latest rated rating per time control (any platform, analysed or not), most recently played first. */
function latestRatings(games: GameRecord[]): ProfileRating[] {
  const by = new Map<string, { r: ProfileRating; t: number }>();
  for (const g of [...games].sort((a, b) => a.endTime - b.endTime)) {
    if (!g.rated || g.platform === "local" || g.timeClass === "unknown") continue;
    const rating = g.playerColor === "w" ? g.white.rating : g.black.rating;
    if (!rating) continue;
    const prev = by.get(g.timeClass);
    by.set(g.timeClass, { r: { timeClass: g.timeClass, platform: g.platform, rating, games: (prev?.r.games ?? 0) + 1 }, t: g.endTime });
  }
  return [...by.values()].sort((a, b) => b.t - a.t).map((x) => x.r);
}

export function buildPlayerProfile(games: GameRecord[], opts: ProfileOptions = {}): PlayerProfile {
  const ins = computeInsights(games, opts.window ?? 100);
  const reliable = ins.windowGames >= MIN_ANALYZED_GAMES;

  const ratings = latestRatings(games);

  const topMistakes =
    reliable && ins.totalMistakes >= MIN_TOTAL_MISTAKES
      ? (Object.entries(ins.mistakeCounts) as [MistakeType, number][])
          .filter(([, c]) => c >= MIN_MISTAKES_PER_TYPE)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([type, count]) => ({ type, label: MISTAKE_LABELS[type], count, perGame: count / ins.windowGames }))
      : [];

  const phaseAccuracy: PlayerProfile["phaseAccuracy"] = {};
  if (reliable) {
    for (const p of ["opening", "middlegame", "endgame"] as GamePhase[]) {
      const s = ins.phase[p];
      if (s.accuracy != null && s.moves >= MIN_PHASE_MOVES) phaseAccuracy[p] = Math.round(s.accuracy);
    }
  }

  const timeControlNote = reliable ? profileComparisonLine(compareTimeControls(computeInsightsByTimeControl(games, opts.window ?? 100))) : null;

  const byTc = computeInsightsByTimeControl(games, opts.window ?? 100);
  const byTimeControl: ProfileTimeControl[] = [];
  for (const k of TC_KEYS) {
    const x = byTc[k];
    if (!x || x.windowGames < MIN_TC_GAMES) continue;
    const top = (Object.entries(x.mistakeCounts) as [MistakeType, number][]).filter(([, c]) => c >= MIN_MISTAKES_PER_TYPE).sort((a, b) => b[1] - a[1])[0];
    byTimeControl.push({
      timeClass: k,
      label: TC_LABELS[k],
      games: x.windowGames,
      accuracy: x.avgAccuracy != null ? Math.round(x.avgAccuracy) : null,
      timeTroubleShare: x.totalMistakes >= MIN_TOTAL_MISTAKES / 2 ? x.timeTroubleMistakes / x.totalMistakes : null,
      mistakes: x.totalMistakes,
      topMistake: top ? { label: MISTAKE_LABELS[top[0]], count: top[1] } : null,
    });
  }

  const patterns = reliable
    ? minePatterns(games, { window: opts.window ?? 100 }).patterns
        .filter((x) => x.reliability !== "low")
        .slice(0, 2)
        .map((x) => ({ title: x.title, lift: x.lift, games: x.games, trend: x.trend.status === "unknown" ? "" : x.trend.status === "new" ? "new lately" : x.trend.status }))
    : [];

  const t = ins.perfTrends.trends[0];
  const rep = opts.repertoire;
  const wNote = rep ? repertoireNote(games, rep.w, "w") : null;
  const bNote = rep ? repertoireNote(games, rep.b, "b") : null;

  return {
    gamesTotal: ins.gamesTotal,
    analyzedGames: ins.analyzedGames,
    reliable,
    record: { win: ins.record.win, draw: ins.record.draw, loss: ins.record.loss },
    ratings,
    latestRating: ratings[0]?.rating ?? null,
    openings: { w: openingsFor(ins.openings, "w"), b: openingsFor(ins.openings, "b") },
    topMistakes,
    mistakeSample: ins.totalMistakes,
    phaseAccuracy,
    timeTroubleShare: reliable && ins.totalMistakes >= MIN_TOTAL_MISTAKES ? ins.timeTroubleMistakes / ins.totalMistakes : null,
    trend: t && t.gap != null ? { timeClass: t.timeClass, gap: t.gap, window: t.window, summary: t.summary } : null,
    repertoire: { w: wNote, b: bNote, imported: !!(wNote || bNote) },
    planFocus: (opts.planFocus ?? []).slice(0, 3),
    weeklyGoal: opts.weeklyGoal
      ? (() => { const b = weekBounds(opts.weeklyGoal.weekKey); return goalProfileLine(opts.weeklyGoal.goal, goalProgress(opts.weeklyGoal.goal, games, b.start, b.end)); })()
      : null,
    conversion: reliable && ins.conversion.winningGames > 0 ? { winningGames: ins.conversion.winningGames, converted: ins.conversion.converted } : null,
    windowGames: ins.windowGames,
    patterns,
    byTimeControl: byTimeControl.length >= 2 ? byTimeControl : [],
    timeControlNote,
    progressLine: reliable ? progressProfileLine(computeAllProgress(games)) : null,
  };
}

/** The student's rating in `timeClass` when known, else their most recent rating, else undefined. */
export function ratingForTimeClass(profile: PlayerProfile | null, timeClass?: string | null): number | undefined {
  if (!profile) return undefined;
  if (timeClass) {
    const r = profile.ratings.find((x) => x.timeClass === timeClass);
    if (r) return r.rating;
  }
  return profile.latestRating ?? undefined;
}

const openingText = (o: ProfileOpening) => `${o.name} ${o.games}g ${pct(o.score)}%`;

/** Compact text for the system prompt (~150-250 tokens). Empty string when there is no history at all. */
export function formatPlayerProfile(p: PlayerProfile): string {
  if (p.gamesTotal === 0) return "";
  const L: string[] = [];
  const { win, draw, loss } = p.record;
  L.push(`Games in archive: ${p.gamesTotal} (${p.analyzedGames} engine-analysed; record ${win}W ${draw}D ${loss}L).`);
  L.push(`Everything below is based on ${p.windowGames} analysed game(s).`);
  if (!p.reliable) L.push(`Only ${p.windowGames} analysed game(s): not enough games yet for reliable patterns. Do not claim habits.`);
  else if (p.windowGames < SMALL_SAMPLE_GAMES) L.push(`Caution: small sample (under ${SMALL_SAMPLE_GAMES} games); present patterns as tentative.`);

  if (p.ratings.length) L.push("Ratings: " + p.ratings.slice(0, 4).map((r) => `${r.timeClass} ${r.rating}`).join(", ") + ".");

  for (const c of ["w", "b"] as const) {
    const o = p.openings[c];
    const name = c === "w" ? "White" : "Black";
    if (!o.most.length) {
      if (p.reliable) L.push(`As ${name}: not enough games yet in any one opening (need ${MIN_OPENING_GAMES}+).`);
      continue;
    }
    let s = `As ${name}: ${o.most.map(openingText).join("; ")}.`;
    if (o.weakest && o.strongest) s += ` Weakest ${o.weakest.name}, strongest ${o.strongest.name}.`;
    L.push(s);
  }

  if (p.topMistakes.length) {
    L.push(
      `Recurring mistakes (per analysed game, ${p.mistakeSample} mistakes total): ` +
        p.topMistakes.map((m) => `${m.label} ${m.perGame.toFixed(2)}`).join("; ") + "."
    );
  } else if (p.reliable) {
    L.push("Mistake types: not enough games yet to name a recurring pattern.");
  }

  if (p.patterns.length) {
    L.push("Patterns: " + p.patterns.map((x) => `${x.title.charAt(0).toLowerCase()}${x.title.slice(1)} (${x.lift.toFixed(1)}x average, ${x.games} games${x.trend ? `, ${x.trend}` : ""})`).join("; ") + ".");
  }

  const ph = Object.entries(p.phaseAccuracy);
  if (ph.length) L.push("Accuracy by phase: " + ph.map(([k, v]) => `${k} ${v}%`).join(", ") + ".");
  if (p.timeTroubleShare != null) L.push(`Time trouble overall: ${pct(p.timeTroubleShare)}% of mistakes came with ${timeTroubleRule()} left on the clock.`);
  for (const t of p.byTimeControl) {
    const bits = [`${t.games} games`];
    if (t.accuracy != null) bits.push(`accuracy ${t.accuracy}%`);
    if (t.timeTroubleShare != null) bits.push(`${pct(t.timeTroubleShare)}% of ${t.mistakes} mistakes in time trouble`);
    if (t.topMistake) bits.push(`top mistake ${t.topMistake.label} (${t.topMistake.count})`);
    L.push(`${t.label}: ${bits.join(", ")}.`);
  }
  if (p.trend) L.push(`Recent trend: ${p.trend.summary}`);
  if (p.progressLine) L.push(p.progressLine);
  if (p.timeControlNote) L.push(p.timeControlNote + ".");

  for (const c of ["w", "b"] as const) {
    const r = p.repertoire[c];
    if (!r) continue;
    const name = c === "w" ? "White" : "Black";
    if (r.games < MIN_REPERTOIRE_GAMES) {
      L.push(`Repertoire imported for ${name}; too few games to say how often you follow it.`);
      continue;
    }
    let s = `Repertoire (${name}): left in ${r.leftGames} of ${r.games} games.`;
    if (r.topDeparture) s += ` Most common departure: ${r.topDeparture.played} instead of ${r.topDeparture.expected.slice(0, 2).join("/")} (${r.topDeparture.games}x).`;
    L.push(s);
  }

  if (p.conversion) L.push(`Converted ${p.conversion.converted} of ${p.conversion.winningGames} winning positions (reached +3 or better).`);
  if (p.planFocus.length) L.push("Current weekly plan priorities (1 = most important): " + p.planFocus.map((f, i) => `${i + 1}. ${f}`).join("; ") + ".");
  if (p.weeklyGoal) L.push(p.weeklyGoal);
  return L.join("\n");
}

// ---- Lazy cache ----------------------------------------------------------------------------

let cached: { profile: PlayerProfile; text: string } | null = null;
let inflight: Promise<void> | null = null;
let dirty = true;

/** Synchronous read of the last computed profile (null until the first refresh finishes). */
export function getCachedPlayerProfile(): { profile: PlayerProfile; text: string } | null {
  return cached;
}

/** Mark stale (games changed); the next `refreshPlayerProfile` recomputes. */
export function invalidatePlayerProfile(): void {
  dirty = true;
}

export function resetPlayerProfileCache(): void {
  cached = null;
  inflight = null;
  dirty = true;
}

/**
 * Recompute in the background if stale. Reads the archive once via `load`, never on a per-question
 * basis. Concurrent calls share one run; a change during a run triggers one more.
 */
export function refreshPlayerProfile(load: () => Promise<GameRecord[]>, opts: () => ProfileOptions): Promise<void> {
  if (inflight) return inflight;
  if (!dirty && cached) return Promise.resolve();
  dirty = false;
  inflight = (async () => {
    let failed = false;
    try {
      const games = await load();
      const profile = buildPlayerProfile(games, opts());
      cached = { profile, text: formatPlayerProfile(profile) };
    } catch {
      failed = true;
      dirty = true;
    } finally {
      inflight = null;
    }
    if (dirty && !failed) void refreshPlayerProfile(load, opts);
  })();
  return inflight;
}

/**
 * Make sure a profile exists (or is being built) before a question goes out, waiting at most `timeoutMs`.
 * The first question right after the coach opens used to race the background build and went out without it.
 */
export async function ensurePlayerProfile(load: () => Promise<GameRecord[]>, opts: () => ProfileOptions, timeoutMs = 5000): Promise<void> {
  const run = refreshPlayerProfile(load, opts);
  if (cached && !inflight) return run;
  await Promise.race([run, new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))]);
}
