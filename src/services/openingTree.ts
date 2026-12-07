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
import { Chess } from "chess.js";
import type { GameRecord, Outcome } from "./gameTypes";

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
}

const GAME_ID_CAP = 20;
const START_FEN4 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";

const fen4 = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
export const positionKey = (color: "w" | "b", fen: string) => `${color}|${fen4(fen)}`;

function emptyMove(san: string, by: MoveStat["by"], nextKey: string): MoveStat {
  return {
    san, by, games: 0, wins: 0, draws: 0, losses: 0, mistakes: 0, mistakeWinDropSum: 0,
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
    let history: ReturnType<Chess["history"]>;
    try {
      const chess = new Chess();
      chess.loadPgn(g.pgn);
      history = chess.history({ verbose: true });
    } catch {
      continue; // unreadable PGN: skip rather than fail the whole tree
    }
    if (!history.length) continue;
    gamesUsed++;
    if (g.analysis) analyzedGamesUsed++;

    const analysisByPly = new Map(g.analysis?.moves.map((m) => [m.ply, m]) ?? []);
    const line: string[] = [];
    const limit = Math.min(history.length, maxPly);
    for (let i = 0; i < limit; i++) {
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

  return { nodes, rootKeys, leaks: findLeaks(nodes), gamesUsed, analyzedGamesUsed };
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
