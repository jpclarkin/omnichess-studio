/**
 * Opening tree built from the user's own games: for every position reached in
 * the first moves, what the user played, what opponents replied, how those
 * lines scored, and where the engine flagged the user's mistakes.
 *
 * Pure functions of the stored games (no browser APIs), so it is easy to test.
 * Positions are keyed by (user's color + FEN without move counters), so
 * transpositions merge but a position reached as White never mixes with the
 * same position reached as Black.
 */
import { Chess, type Move } from "chess.js";
import type { GameRecord, Outcome } from "./gameTypes";
import { expectedScoreAfterMove12 } from "./openingExpected";

/** Grades counted as a mistake; same set the Insights tab uses. */
const MISTAKE_GRADES = new Set(["mistake", "blunder", "missed_win"]);

export type ColorFilter = "w" | "b" | "all";

export interface MoveStat {
  san: string;
  /** Who played it: the user or the opponent. */
  by: "me" | "opponent";
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** Times the user's move here was graded mistake/blunder/missed win. */
  mistakes: number;
  /** Sum of win-probability drops (0..1) over the mistakes. */
  mistakeWinDropSum: number;
  /** Engine's preferred move, counted across the mistakes (user moves only). */
  bestAlternatives: Map<string, number>;
  /** Sum of the per-game expected score (0..1) after move 12, over games that reach it with an analysis. */
  expectedSum: number;
  /** Games contributing to expectedSum. */
  expectedGames: number;
  /** Position key after this move. */
  nextKey: string;
  /** Games that played this move, newest first (capped). */
  gameIds: string[];
}

export interface PositionNode {
  key: string;
  color: "w" | "b";
  fen: string;
  /** Side to move in this position. */
  turn: "w" | "b";
  /** Half-moves played to reach it (first seen). */
  ply: number;
  /** One move sequence that reaches it (first seen), in SAN. */
  lineSan: string[];
  games: number;
  moves: Map<string, MoveStat>;
}

export interface OpeningLeak {
  key: string;
  color: "w" | "b";
  fen: string;
  lineSan: string[];
  /** The move you played. */
  san: string;
  /** What the engine preferred, most common first. */
  bestSan: string | null;
  /** Games in which you reached this position and played this move. */
  games: number;
  mistakes: number;
  avgWinDrop: number;
  /** Your score (0..1) in games where you played this move here. */
  score: number;
  gameIds: string[];
}

export interface OpeningTree {
  nodes: Map<string, PositionNode>;
  rootKeys: { w: string; b: string };
  leaks: OpeningLeak[];
  gamesUsed: number;
  analyzedGamesUsed: number;
  gamesByColor: { w: number; b: number };
  analyzedByColor: { w: number; b: number };
}

const GAME_ID_CAP = 20;

type VerboseMove = Move;
const parseCache = new WeakMap<GameRecord, { maxPly: number; moves: VerboseMove[] | null }>();

/**
 * Replay only the first `maxPly` moves of a PGN. Parsing a whole game with
 * `loadPgn` costs ~1.5 ms, which adds up to seconds over a big archive when we
 * only need the opening. Returns null for games that start from a custom
 * position (a [FEN] header), which don't belong in a standard-opening tree.
 */
export function firstMoves(pgn: string, maxPly: number): VerboseMove[] | null {
  if (/^\s*\[FEN\s/im.test(pgn) || /^\s*\[SetUp\s+"1"/im.test(pgn)) return null;
  let text = pgn.replace(/^\s*\[.*\]\s*$/gm, " ").replace(/\{[^}]*\}/g, " ").replace(/;[^\n]*/g, " ");
  // Drop (possibly nested) variations.
  for (let prev = ""; prev !== text; ) {
    prev = text;
    text = text.replace(/\([^()]*\)/g, " ");
  }
  const chess = new Chess();
  const out: VerboseMove[] = [];
  for (const raw of text.split(/\s+/)) {
    if (out.length >= maxPly) break;
    if (!raw || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(raw) || /^\$\d+$/.test(raw)) continue;
    const san = raw.replace(/^\d+\.(\.\.)?/, "").replace(/[?!]+$/, "");
    if (!san) continue; // a bare move number like "12."
    out.push(chess.move(san)); // throws on an illegal move; the caller skips the game
  }
  return out;
}
const START_FEN4 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";

const fen4 = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
export const positionKey = (color: "w" | "b", fen: string) => `${color}|${fen4(fen)}`;

function emptyMove(san: string, by: MoveStat["by"], nextKey: string): MoveStat {
  return {
    san, by, games: 0, wins: 0, draws: 0, losses: 0, mistakes: 0, mistakeWinDropSum: 0, expectedSum: 0, expectedGames: 0,
    bestAlternatives: new Map(), nextKey, gameIds: [],
  };
}

function tally(m: MoveStat, outcome: Outcome, gameId: string) {
  m.games++;
  if (outcome === "win") m.wins++;
  else if (outcome === "draw") m.draws++;
  else m.losses++;
  if (m.gameIds.length < GAME_ID_CAP) m.gameIds.push(gameId);
}

/** Your score (0..1) over the games where this move was played. */
export const moveScore = (m: Pick<MoveStat, "games" | "wins" | "draws">) =>
  m.games ? (m.wins + m.draws * 0.5) / m.games : 0;

/**
 * @param games stored games (any order; newest first is best for `gameIds`)
 * @param opts.maxPly how deep to follow each game (default 24 = 12 moves each)
 * @param opts.color restrict to games where you had this color
 */
export function buildOpeningTree(
  games: GameRecord[],
  opts: { maxPly?: number; color?: ColorFilter } = {}
): OpeningTree {
  const maxPly = opts.maxPly ?? 24;
  const colorFilter = opts.color ?? "all";
  const nodes = new Map<string, PositionNode>();
  const rootKeys = { w: positionKey("w", START_FEN4), b: positionKey("b", START_FEN4) };
  let gamesUsed = 0;
  let analyzedGamesUsed = 0;
  const gamesByColor = { w: 0, b: 0 };
  const analyzedByColor = { w: 0, b: 0 };

  const ensureNode = (color: "w" | "b", fen: string, ply: number, lineSan: string[]): PositionNode => {
    const key = positionKey(color, fen);
    let node = nodes.get(key);
    if (!node) {
      node = { key, color, fen, turn: (fen.split(" ")[1] as "w" | "b") ?? "w", ply, lineSan: [...lineSan], games: 0, moves: new Map() };
      nodes.set(key, node);
    }
    return node;
  };

  const sorted = [...games].sort((a, b) => b.endTime - a.endTime);
  for (const g of sorted) {
    if (colorFilter !== "all" && g.playerColor !== colorFilter) continue;
    // Unchanged games keep their object identity (see applyGameChanges), so a
    // rebuild after one game finishes analysis doesn't re-parse the archive.
    let cached = parseCache.get(g);
    if (!cached || cached.maxPly !== maxPly) {
      let moves: VerboseMove[] | null;
      try {
        moves = firstMoves(g.pgn, maxPly);
      } catch {
        moves = null; // unreadable PGN: skip rather than fail the whole tree
      }
      cached = { maxPly, moves };
      parseCache.set(g, cached);
    }
    const history = cached.moves;
    if (!history?.length) continue;
    gamesUsed++;
    gamesByColor[g.playerColor]++;
    if (g.analysis) {
      analyzedGamesUsed++;
      analyzedByColor[g.playerColor]++;
    }

    // Per-game expected score after ply 24 (null if unanalyzed or the game ended earlier).
    const gameExpected = expectedScoreAfterMove12(g.analysis?.moves, g.playerColor);
    const analysisByPly = new Map(g.analysis?.moves.map((m) => [m.ply, m]) ?? []);
    const line: string[] = [];
    for (let i = 0; i < history.length; i++) {
      const mv = history[i];
      const node = ensureNode(g.playerColor, mv.before, i, line);
      node.games++;
      const by = mv.color === g.playerColor ? "me" : "opponent";
      let stat = node.moves.get(mv.san);
      if (!stat) {
        stat = emptyMove(mv.san, by, positionKey(g.playerColor, mv.after));
        node.moves.set(mv.san, stat);
      }
      tally(stat, g.outcome, g.id);
      if (gameExpected != null) {
        stat.expectedSum += gameExpected;
        stat.expectedGames++;
      }

      if (by === "me") {
        const am = analysisByPly.get(i + 1);
        if (am && MISTAKE_GRADES.has(am.grade)) {
          stat.mistakes++;
          stat.mistakeWinDropSum += am.winDrop ?? 0;
          if (am.bestMoveSan && am.bestMoveSan !== mv.san) {
            stat.bestAlternatives.set(am.bestMoveSan, (stat.bestAlternatives.get(am.bestMoveSan) ?? 0) + 1);
          }
        }
      }
      line.push(mv.san);
    }
  }

  return { nodes, rootKeys, leaks: findLeaks(nodes), gamesUsed, analyzedGamesUsed, gamesByColor, analyzedByColor };
}

/** A slip only counts as a pattern once you have made the same graded mistake in the same position this many times. */
export const MIN_REPEATED_LEAK = 2;

/** The leaks worth showing for one colour: repeated mistakes only, in the order findLeaks ranks them. */
export function repeatedLeaks(leaks: readonly OpeningLeak[], color: "w" | "b", limit = 8): { shown: OpeningLeak[]; single: number } {
  const mine = leaks.filter((l) => l.color === color);
  const repeated = mine.filter((l) => l.mistakes >= MIN_REPEATED_LEAK);
  return { shown: repeated.slice(0, limit), single: mine.length - repeated.length };
}

function findLeaks(nodes: Map<string, PositionNode>): OpeningLeak[] {
  const leaks: OpeningLeak[] = [];
  for (const node of nodes.values()) {
    for (const m of node.moves.values()) {
      if (m.by !== "me" || m.mistakes === 0) continue;
      const best = [...m.bestAlternatives.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      leaks.push({
        key: node.key,
        color: node.color,
        fen: node.fen,
        lineSan: node.lineSan,
        san: m.san,
        bestSan: best,
        games: m.games,
        mistakes: m.mistakes,
        avgWinDrop: m.mistakeWinDropSum / m.mistakes,
        score: moveScore(m),
        gameIds: m.gameIds,
      });
    }
  }
  // Repeated mistakes first, then the costliest ones, then earliest in the opening.
  return leaks.sort((a, b) => b.mistakes - a.mistakes || b.avgWinDrop - a.avgWinDrop || a.lineSan.length - b.lineSan.length);
}

/** Moves recorded at a position, most-played first. */
export function movesAt(tree: OpeningTree, color: "w" | "b", fen: string): { node: PositionNode | null; moves: MoveStat[] } {
  const node = tree.nodes.get(positionKey(color, fen)) ?? null;
  const moves = node ? [...node.moves.values()].sort((a, b) => b.games - a.games) : [];
  return { node, moves };
}

/** "1. e4 e5 2. Nf3" */
export function formatLine(sans: string[]): string {
  return sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${s}` : s)).join(" ");
}

/** The move that was played in a leak, with its number: "2. Nf3" or "2... Nc6". */
export function formatMove(lineSan: string[], san: string): string {
  const n = Math.floor(lineSan.length / 2) + 1;
  return lineSan.length % 2 === 0 ? `${n}. ${san}` : `${n}... ${san}`;
}
