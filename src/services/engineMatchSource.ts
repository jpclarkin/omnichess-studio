/**
 * Position sources for the Engine Trainer's Match tab: "Mixed" (the default mix), "My missed tactics" (the position
 * before the user's own moves in analysed games where a tactic, mate or material was missed) and "Forcing lines"
 * (any position whose engine line opens with at least two captures/checks in its first three plies, known only after
 * the vetting search, so the others are skipped silently). Pure: the engine is injected.
 */
import { Chess } from "chess.js";
import { isEngineTopFlagged } from "../engine/gradeDisplay";
import { classifyMistake, MISTAKE_GRADES, type MistakeType } from "./insights";
import { mulberry32, normalizeStoredLines, pickEngineMatchPositions, type EngineMatchPosition, type PickGame, type PickPuzzle, type VetResult } from "./engineMatch";

export type MatchSource = "mixed" | "missed" | "forcing";
export const MATCH_SOURCE_KEY = "omnichess_engine_match_source_v1";
export const MATCH_SOURCES: { id: MatchSource; label: string }[] = [
  { id: "mixed", label: "Mixed" },
  { id: "missed", label: "My missed tactics" },
  { id: "forcing", label: "Forcing lines" },
];
/** "My missed tactics" is offered only with at least this many such mistakes. */
export const MISSED_TACTICS_MIN = 10;
/** A stored best line must have at least this many plies to be played as a line. */
export const MISSED_MIN_LINE_PLIES = 3;
const TACTIC_TYPES: ReadonlySet<MistakeType> = new Set<MistakeType>(["missed_tactic", "missed_mate", "hung_material"]);

export function parseMatchSource(raw: string | null | undefined): MatchSource {
  return raw === "missed" || raw === "forcing" ? raw : "mixed";
}
export function loadMatchSource(): MatchSource {
  try {
    return parseMatchSource(localStorage.getItem(MATCH_SOURCE_KEY));
  } catch {
    return "mixed";
  }
}
export function saveMatchSource(s: MatchSource): void {
  try {
    localStorage.setItem(MATCH_SOURCE_KEY, s);
  } catch {
    /* storage unavailable */
  }
}

/** The position before the user's own move `idx` when that move missed a tactic, mate or material and a long enough best line is stored. */
export function missedTacticPosition(game: PickGame, idx: number): EngineMatchPosition | null {
  const mv = game.analysis?.moves[idx];
  if (!mv || mv.color !== game.playerColor || !mv.fenBefore) return null;
  if (!MISTAKE_GRADES.has(mv.grade) || isEngineTopFlagged(mv)) return null;
  if ((mv.bestLineSan?.length ?? 0) < MISSED_MIN_LINE_PLIES) return null;
  let chess: Chess;
  try {
    chess = new Chess(mv.fenBefore);
  } catch {
    return null;
  }
  if (chess.moves().length < 2) return null;
  if (!TACTIC_TYPES.has(classifyMistake(mv))) return null;
  return {
    id: `m:${game.id}:${mv.ply}`,
    fen: mv.fenBefore,
    source: "game",
    phase: mv.phase ?? "middlegame",
    lines: normalizeStoredLines(mv.fenBefore, mv.topLines),
    label: `Your game, move ${mv.moveNumber} (missed tactic)`,
  };
}

/** Every missed-tactic position in the user's analysed games. */
export function collectMissedTactics(games: PickGame[]): EngineMatchPosition[] {
  const out: EngineMatchPosition[] = [];
  for (const g of games) g.analysis?.moves.forEach((_, i) => {
    const p = missedTacticPosition(g, i);
    if (p) out.push(p);
  });
  return out;
}

export const hasEnoughMissedTactics = (count: number) => count >= MISSED_TACTICS_MIN;

/** Shuffled queue of missed-tactic positions (recent ones last), deterministic for a seed. */
export function pickMissedQueue(positions: EngineMatchPosition[], seed: number, recent: string[] = [], count = 40): EngineMatchPosition[] {
  const rnd = mulberry32(seed);
  const seen = new Set(recent);
  const shuffle = (xs: EngineMatchPosition[]) => {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  return [...shuffle(positions.filter((p) => !seen.has(p.id))), ...shuffle(positions.filter((p) => seen.has(p.id)))].slice(0, count);
}

/** True when at least two of the first three plies of `pvSan` (from `fen`) are captures or checks. */
export function isForcingLine(fen: string, pvSan: string[]): boolean {
  try {
    const g = new Chess(fen);
    let n = 0;
    for (const san of pvSan.slice(0, 3)) {
      const m = g.move(san);
      if (m.isCapture() || g.isCheck()) n++;
    }
    return n >= 2;
  } catch {
    return false;
  }
}

export const FALLBACK_NOTE = "No positions for that source yet, showing a mix instead.";
export const NO_FORCING_NOTE = "No forcing line found in the positions tried, showing a regular one.";

/** Which source actually applies: a chosen source with no positions falls back to Mixed, with a note. */
export function effectiveSource(chosen: MatchSource, missedCount: number): { source: MatchSource; note: string | null } {
  if (chosen === "missed" && missedCount === 0) return { source: "mixed", note: FALLBACK_NOTE };
  return { source: chosen, note: null };
}

export interface FindStartOptions {
  source: MatchSource;
  /** The next candidate, or undefined when none is left. */
  next: () => EngineMatchPosition | undefined;
  vet: (p: EngineMatchPosition) => Promise<VetResult>;
  /** Positions tried before the last one is shown anyway. */
  maxTries: number;
  /** Cancelled (a newer request started): stop and return null. */
  cancelled?: () => boolean;
}
export interface FoundStart {
  position: EngineMatchPosition;
  vet: VetResult;
  note: string | null;
}

/**
 * Vet candidates until one is shown: unclear ones are skipped silently; for "Forcing lines" so are clear ones that
 * are not forcing (the first clear one is kept as the fallback, with a note, if none is forcing). When the engine
 * cannot run, the candidate is returned with status "unavailable".
 */
export async function findStartPosition(o: FindStartOptions): Promise<FoundStart | null> {
  let p = o.next();
  let last: FoundStart | null = null;
  let fallback: FoundStart | null = null;
  for (let tries = 0; p; tries++) {
    let v: VetResult = { status: "unavailable", lines: [] };
    try {
      v = await o.vet(p);
    } catch {
      /* treated as unavailable unless cancelled */
    }
    if (o.cancelled?.()) return null;
    last = { position: p, vet: v, note: null };
    if (v.status === "unavailable") return last;
    if (v.status === "clear") {
      if (o.source !== "forcing" || isForcingLine(p.fen, v.lines[0]?.pvSan ?? [])) return last;
      fallback ??= last;
    }
    if (tries >= o.maxTries) break;
    p = o.next();
  }
  if (o.source === "forcing" && fallback) return { ...fallback, note: NO_FORCING_NOTE };
  return last;
}


export interface MatchData {
  games: PickGame[];
  bank: PickPuzzle[];
  missed: EngineMatchPosition[];
}

/** The candidate queue for a source ("forcing" starts from the mixed queue and is filtered after vetting). */
export function buildSourceQueue(source: MatchSource, data: MatchData, seed: number, recent: string[]): EngineMatchPosition[] {
  const eff = effectiveSource(source, data.missed.length).source;
  if (eff === "missed") return pickMissedQueue(data.missed, seed, recent);
  return pickEngineMatchPositions(data.games, data.bank, { seed, recent });
}
