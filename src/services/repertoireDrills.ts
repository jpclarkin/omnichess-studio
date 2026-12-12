/**
 * Repertoire drills: "play your move from memory". Every position of the user's repertoire where it is
 * their turn becomes a spaced-repetition drill whose correct answers are the repertoire's move(s).
 *
 * Pure apart from the progress load/save helpers. Progress lives under its own storage key (same
 * DrillProgress shape and Leitner step as mistake drills via `scheduleNext`) so it can never touch the
 * mistake counts, the badge or the weekly plan. Ids are `rep:${color}:${positionKey}`, stable across
 * re-imports; progress for drills that vanished stays in storage, unused.
 */
import { Chess } from "chess.js";
import { positionKey, type OpeningTree } from "./openingTree";
import { compareToRepertoire, type RepertoireColor, type RepertoireIndex } from "./repertoire";
import { scheduleNext, type DrillProgress } from "./coachPlan";

export const REP_PROGRESS_KEY = "omnichess_repertoire_progress_v1";
export const REP_ID_PREFIX = "rep:";
/** Most drills kept per color; the most useful ones (see order below) win. */
export const MAX_REPERTOIRE_DRILLS = 400;
/** Today's session takes at most this many due repertoire drills. */
export const MAX_SESSION_REPERTOIRE = 5;
const MAX_SEARCH_PLY = 80;
const MAX_SEARCH_NODES = 30_000;

export interface RepertoireDrill {
  id: string;
  color: RepertoireColor;
  key: string;
  /** Position to answer from (full FEN). */
  fen: string;
  /** Moves played to get here (one shortest path through the repertoire; empty if unreachable from the start). */
  lineSan: string[];
  /** Accepted answers: any one of them is correct. */
  answers: string[];
  /** Games in which you left the book here (0 = never). */
  leftGames: number;
  /** Games in which you reached this position (0 = never / no tree). */
  reachedGames: number;
  /** Half-moves from the start (Infinity when not reachable from the standard start). */
  depth: number;
}

export const isRepertoireId = (id: string) => id.startsWith(REP_ID_PREFIX);
export const repertoireDrillId = (color: RepertoireColor, key: string) => `${REP_ID_PREFIX}${color}:${key}`;

/** Shortest path (SAN) to every repertoire position reachable from the standard start. */
function pathsFromStart(index: RepertoireIndex, color: RepertoireColor): Map<string, string[]> {
  const paths = new Map<string, string[]>();
  const start = new Chess();
  paths.set(positionKey(color, start.fen()), []);
  let frontier: { fen: string; line: string[] }[] = [{ fen: start.fen(), line: [] }];
  let visited = 0;
  while (frontier.length && visited < MAX_SEARCH_NODES) {
    const next: typeof frontier = [];
    for (const { fen, line } of frontier) {
      const moves = index.get(positionKey(color, fen));
      if (!moves || line.length >= MAX_SEARCH_PLY) continue;
      for (const san of moves) {
        visited++;
        const c = new Chess(fen);
        try {
          c.move(san);
        } catch {
          continue;
        }
        const nfen = c.fen();
        const k = positionKey(color, nfen);
        if (paths.has(k)) continue;
        const l = [...line, san];
        paths.set(k, l);
        next.push({ fen: nfen, line: l });
      }
    }
    frontier = next;
  }
  return paths;
}

/** FEN from a position key ("w|<4 fields>"): counters are irrelevant for playing. */
const fenOfKey = (key: string) => `${key.slice(2)} 0 1`;

/**
 * Build the drills for one color. Order: positions your games left the book (most games first), then
 * positions your games reached, then the rest by depth. Capped at MAX_REPERTOIRE_DRILLS.
 */
export function buildRepertoireDrills(index: RepertoireIndex, color: RepertoireColor, tree: OpeningTree | null = null, max = MAX_REPERTOIRE_DRILLS): RepertoireDrill[] {
  const paths = pathsFromStart(index, color);
  const left = new Map<string, number>();
  if (tree) for (const d of compareToRepertoire(tree, index, color).deviations) left.set(d.key, (left.get(d.key) ?? 0) + d.games);

  const drills: RepertoireDrill[] = [];
  for (const [key, set] of index) {
    const fen = fenOfKey(key);
    let turn: string;
    try {
      turn = new Chess(fen).turn();
    } catch {
      continue;
    }
    if (turn !== color || !set.size) continue; // only positions where it is the user's move
    const path = paths.get(key);
    drills.push({
      id: repertoireDrillId(color, key),
      color,
      key,
      fen,
      lineSan: path ?? [],
      answers: [...set],
      leftGames: left.get(key) ?? 0,
      reachedGames: tree?.nodes.get(key)?.games ?? 0,
      depth: path ? path.length : Infinity,
    });
  }
  const tier = (d: RepertoireDrill) => (d.leftGames > 0 ? 0 : d.reachedGames > 0 ? 1 : 2);
  drills.sort((a, b) => {
    const t = tier(a) - tier(b);
    if (t) return t;
    if (tier(a) === 0) return b.leftGames - a.leftGames || a.depth - b.depth;
    if (tier(a) === 1) return b.reachedGames - a.reachedGames || a.depth - b.depth;
    return a.depth - b.depth;
  });
  return drills.slice(0, max);
}

/** Is `san` one of the accepted answers? */
export const isRepertoireAnswer = (drill: Pick<RepertoireDrill, "answers">, san: string) => drill.answers.includes(san);

/** Same rule as mistake drills: due when never tried or dueAt <= now. */
export function isRepertoireDue(id: string, progress: Record<string, DrillProgress>, now: number): boolean {
  const p = progress[id];
  return !p || !(p.dueAt > now);
}

/** Due drills keep the priority order above (the pool is already ordered). */
export function dueRepertoireDrills(drills: readonly RepertoireDrill[], progress: Record<string, DrillProgress>, now: number): RepertoireDrill[] {
  return drills.filter((d) => isRepertoireDue(d.id, progress, now));
}

/** "Your repertoire has only N positions" threshold: below this the drills are too few to be useful. */
export const LOW_REPERTOIRE_POSITIONS = 20;

// ---- Progress (own key, flat map keyed by drill id) ----

export function loadRepertoireProgress(): Record<string, DrillProgress> {
  try {
    const v = JSON.parse(localStorage.getItem(REP_PROGRESS_KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function recordRepertoireAttempt(id: string, correct: boolean, now = Date.now()): Record<string, DrillProgress> {
  const all = loadRepertoireProgress();
  all[id] = scheduleNext(all[id], correct, now);
  try {
    localStorage.setItem(REP_PROGRESS_KEY, JSON.stringify(all));
  } catch {
    /* storage full or disabled: the session still works */
  }
  return all;
}

const START_POSITION = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";

/** What a drill with no moves leading to it is called: "Starting position" for the standard start, else the generic label. */
export function drillPositionLabel(d: Pick<RepertoireDrill, "fen" | "lineSan">): string | null {
  if (d.lineSan.length) return null;
  return d.fen.trim().split(/\s+/).slice(0, 4).join(" ") === START_POSITION ? "Starting position" : "Position from your repertoire";
}

/** Colour tab text: "White (7 drills, 3 due)". Drills are positions where it is your move; Explorer counts every position. */
export function repertoireTabLabel(color: "w" | "b", drills: number, due: number): string {
  return `${color === "w" ? "White" : "Black"} (${drills} ${drills === 1 ? "drill" : "drills"}, ${due} due)`;
}
