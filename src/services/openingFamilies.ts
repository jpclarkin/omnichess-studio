/**
 * Which opening FAMILIES a player uses (London System, Caro-Kann Defense...), and the move trie of
 * a family built from the local ECO table. Pure: the ECO table / search index and games are passed
 * in. Used by the theory-repertoire builder; nothing here is built from the user's own moves
 * except the naming of WHICH opening they play.
 */
import { Chess } from "chess.js";
import type { GameRecord } from "./gameTypes";
import { detectOpening } from "../data/openings";
import { firstMoves } from "./openingTree";

export type Colour = "w" | "b";

/** Stems that say little ("Queen's Pawn Game"): the part after ':' is used when it names a system. */
const GENERIC_STEMS = new Set(["Queen's Pawn Game", "Zukertort Opening", "Réti Opening", "Indian Defense"]);
const SYSTEM_RE =
  /^(?:Accelerated |Jobava )?(London System|Colle(?:-Zukertort)? System|Torre Attack|Barry Attack|Veresov Attack|Levitsky Attack|Stonewall Attack|Trompowsky Attack)\b/;

/**
 * Family of an ECO name. "Queen's Pawn Game: London System, with e6" -> "London System";
 * "Caro-Kann Defense: Advance Variation" -> "Caro-Kann Defense"; "London System, with Bd3" -> "London System".
 */
export function familyKey(name: string): string {
  const clean = name.trim();
  if (!clean) return "";
  const colon = clean.indexOf(":");
  const head = (colon < 0 ? clean : clean.slice(0, colon)).split(",")[0].trim();
  if (colon >= 0 && GENERIC_STEMS.has(head)) {
    const sys = SYSTEM_RE.exec(clean.slice(colon + 1).trim());
    if (sys) return sys[1];
  }
  const sys = SYSTEM_RE.exec(head);
  return sys ? sys[1] : head;
}

/** What detection needs per opening; `OpeningStat` from insights satisfies it. */
export interface OpeningNameStat {
  name: string;
  eco?: string | null;
  color: Colour;
  games: number;
  /** 0..1 */
  score: number;
}

export interface OpeningFamilyStat {
  family: string;
  games: number;
  /** Share of this colour's games (0..1). */
  share: number;
  /** Mean score 0..1. */
  score: number;
  /** "D02" or "A45-D02". */
  ecoRange: string;
}

export interface FamilyDetection {
  colour: Colour;
  /** Games as this colour (denominator of `share`). */
  totalGames: number;
  families: OpeningFamilyStat[];
  /** The families that are clear enough to pre-select (usually zero or one). */
  clear: OpeningFamilyStat[];
}

export const CLEAR_MIN_GAMES = 10;
export const CLEAR_MIN_SHARE = 0.25;
export const CLEAR_LEAD_RATIO = 1.5;

const outcomeScore = (o: string) => (o === "win" ? 1 : o === "draw" ? 0.5 : 0);

/** One stat per game, named from the local ECO table (so London/Caro-Kann naming is consistent). */
export function openingStatsFromGames(games: readonly GameRecord[]): OpeningNameStat[] {
  const out: OpeningNameStat[] = [];
  for (const g of games) {
    const moves = firstMoves(g.pgn, 24);
    const hit = moves ? detectOpening(moves.map((m) => m.san)) : null;
    const name = hit?.name ?? g.openingName ?? "";
    out.push({ name, eco: hit?.eco ?? g.eco, color: g.playerColor, games: 1, score: outcomeScore(g.outcome) });
  }
  return out;
}

const isGames = (x: readonly unknown[]): x is readonly GameRecord[] => x.length > 0 && typeof (x[0] as GameRecord).pgn === "string";

/**
 * Ranked families for `colour`. Input: stored games, or per-opening stats (ins.openings).
 * Clear = at least 10 games and (a quarter of the colour's games, or the top family has
 * 1.5x the games of the second).
 */
export function detectOpeningFamilies(input: readonly GameRecord[] | readonly OpeningNameStat[], colour: Colour): FamilyDetection {
  const stats: readonly OpeningNameStat[] = isGames(input) ? openingStatsFromGames(input) : (input as readonly OpeningNameStat[]);
  const mine = stats.filter((s) => s.color === colour && s.games > 0);
  const totalGames = mine.reduce((n, s) => n + s.games, 0);
  const by = new Map<string, { games: number; scoreSum: number; ecos: Set<string> }>();
  for (const s of mine) {
    const family = familyKey(s.name);
    if (!family) continue;
    const e = by.get(family) ?? { games: 0, scoreSum: 0, ecos: new Set<string>() };
    e.games += s.games;
    e.scoreSum += s.score * s.games;
    if (s.eco) e.ecos.add(s.eco);
    by.set(family, e);
  }
  const families = [...by.entries()]
    .map(([family, e]): OpeningFamilyStat => {
      const ecos = [...e.ecos].sort();
      return {
        family,
        games: e.games,
        share: totalGames ? e.games / totalGames : 0,
        score: e.games ? e.scoreSum / e.games : 0,
        ecoRange: ecos.length === 0 ? "" : ecos.length === 1 || ecos[0] === ecos[ecos.length - 1] ? ecos[0] : `${ecos[0]}-${ecos[ecos.length - 1]}`,
      };
    })
    .sort((a, b) => b.games - a.games || a.family.localeCompare(b.family));
  const clear = families.filter((f, i) => {
    if (f.games < CLEAR_MIN_GAMES) return false;
    if (f.share >= CLEAR_MIN_SHARE) return true;
    return i === 0 && (families.length < 2 || f.games >= CLEAR_LEAD_RATIO * families[1].games);
  });
  return { colour, totalGames, families, clear };
}

// ---- Family trie ----

const fen4 = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

export interface FamilyNode {
  /** SAN moves of family lines that continue from this position. */
  moves: Set<string>;
  /** Position keys after each of those moves. */
  next: Map<string, string>;
}

/** Positions (FEN without move counters) on any line of the family, with the family moves from each. */
export interface FamilyTrie {
  family: string;
  nodes: Map<string, FamilyNode>;
  lines: number;
}

/** [eco, name, "SAN SAN ..."] rows, as in the generated search index. */
export type FamilyRow = readonly [eco: string, name: string, moves: string];

export function buildFamilyTrie(rows: readonly FamilyRow[], family: string): FamilyTrie {
  const nodes = new Map<string, FamilyNode>();
  let lines = 0;
  for (const [, name, moves] of rows) {
    if (familyKey(name) !== family) continue;
    const chess = new Chess();
    let key = fen4(chess.fen());
    let ok = true;
    const steps: { from: string; san: string; to: string }[] = [];
    for (const san of moves.split(" ").filter(Boolean)) {
      try {
        chess.move(san);
      } catch {
        ok = false;
        break;
      }
      const to = fen4(chess.fen());
      steps.push({ from: key, san, to });
      key = to;
    }
    if (!ok) continue;
    lines++;
    for (const s of steps) {
      const node = nodes.get(s.from) ?? { moves: new Set<string>(), next: new Map<string, string>() };
      node.moves.add(s.san);
      node.next.set(s.san, s.to);
      nodes.set(s.from, node);
    }
  }
  return { family, nodes, lines };
}

// ---- System moves ----

/** Coarse role of a move: piece letter + target square ("Bf4" -> "B->f4", "Nbd2" -> "N->d2", "e4" -> "P->e4", castling -> "K->castle"). */
export function roleOfSan(san: string): string {
  const s = san.replace(/[+#!?]/g, "");
  if (s.startsWith("O-O")) return "K->castle";
  const piece = /^[KQRBN]/.test(s) ? s[0] : "P";
  const squares = s.match(/[a-h][1-8]/g);
  return `${piece}->${squares ? squares[squares.length - 1] : s}`;
}

export interface SystemMove {
  role: string;
  /** The most common SAN for this role among the family's lines. */
  san: string;
  /** Number of family positions that offer it (a weight for "the usual move"). */
  count: number;
}

/**
 * Hand-written priority of a family's system moves (first = the most typical), by the family's
 * own side. The ECO lines say how often a move appears; this list says which ones define the system
 * (R15-6: Bd3, not Be2, is "the usual" London square). Roles missing from the list rank after it.
 */
export const SYSTEM_PRIORITY: Readonly<Record<string, readonly string[]>> = {
  "London System": ["Bf4", "e3", "Nf3", "c3", "Bd3", "Nbd2", "h3", "Qb3"],
  "Caro-Kann Defense": ["c6", "d5", "dxe4", "Bf5", "Nf6", "Nd7", "e6", "Qc7", "h6"],
};

/** Position of a role in the family's priority list (Infinity when the family has no entry for it). */
export function systemPriority(family: string, role: string): number {
  const i = (SYSTEM_PRIORITY[family] ?? []).findIndex((san) => roleOfSan(san) === role);
  return i < 0 ? Infinity : i;
}

/**
 * The moves `colour` plays on the family's lines, by role. Ranked by the family's priority list first
 * (when it has one), then by how many of the family's positions offer the role (frequency). Derived from the ECO lines.
 */
export function systemMoves(trie: FamilyTrie, colour: Colour): SystemMove[] {
  const byRole = new Map<string, { sans: Map<string, number>; count: number }>();
  for (const [key, node] of trie.nodes) {
    if (key.split(" ")[1] !== colour) continue;
    for (const san of node.moves) {
      const role = roleOfSan(san);
      const e = byRole.get(role) ?? { sans: new Map<string, number>(), count: 0 };
      e.count++;
      e.sans.set(san, (e.sans.get(san) ?? 0) + 1);
      byRole.set(role, e);
    }
  }
  return [...byRole.entries()]
    .map(([role, e]) => ({ role, san: [...e.sans.entries()].sort((a, b) => b[1] - a[1])[0][0], count: e.count }))
    .sort((a, b) => systemPriority(trie.family, a.role) - systemPriority(trie.family, b.role) || b.count - a.count || a.role.localeCompare(b.role));
}

/** "London System" -> "London", "Caro-Kann Defense" -> "Caro-Kann". */
export const shortFamily = (family: string) => family.replace(/\s+(System|Defense|Defence|Opening|Attack|Game)$/i, "");

/** Position-keyed membership for fast checks: every key that appears on a family line. */
function onLine(trie: FamilyTrie): Set<string> {
  const cached = onLineCache.get(trie);
  if (cached) return cached;
  const s = new Set<string>(trie.nodes.keys());
  for (const n of trie.nodes.values()) for (const k of n.next.values()) s.add(k);
  onLineCache.set(trie, s);
  return s;
}
const onLineCache = new WeakMap<FamilyTrie, Set<string>>();

/** True when this position is somewhere on a family line. */
export const positionInFamily = (trie: FamilyTrie, fen: string) => onLine(trie).has(fen4(fen));

/**
 * May the user play `san` in the position `fen`? Allowed when it is the next move of a family line,
 * when it transposes to a position on a family line, or when no family line continues from here
 * (theory has ended or this position was never on a family line: out of book, no constraint).
 */
export function familyAllowsAt(trie: FamilyTrie, fen: string, san: string): boolean {
  const node = trie.nodes.get(fen4(fen));
  if (!node || node.moves.size === 0) return true;
  if (node.moves.has(san)) return true;
  try {
    const c = new Chess(fen);
    c.move(san);
    return onLine(trie).has(fen4(c.fen()));
  } catch {
    return false;
  }
}

/** Same rule from a move list: `pathSoFar` is the SAN moves from the start position. */
export function familyAllows(trie: FamilyTrie, pathSoFar: readonly string[], candidate: string): boolean {
  const c = new Chess();
  for (const san of pathSoFar) {
    try {
      c.move(san);
    } catch {
      return false;
    }
  }
  return familyAllowsAt(trie, c.fen(), candidate);
}

// ---- Rating band ----

/** The rating buckets the Lichess explorer accepts. */
export const EXPLORER_RATING_BUCKETS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500] as const;
export const DEFAULT_RATING_BAND: number[] = [1400, 1600, 1800];

const bucketOf = (r: number) => {
  let b: number = EXPLORER_RATING_BUCKETS[0];
  for (const x of EXPLORER_RATING_BUCKETS) if (r >= x) b = x;
  return b;
};

/** Explorer buckets covering rating +-200; the default band when the rating is unknown. */
export function ratingBandFor(rating: number | null | undefined): number[] {
  if (!rating || !Number.isFinite(rating)) return [...DEFAULT_RATING_BAND];
  const lo = bucketOf(Math.max(0, rating - 200));
  const hi = bucketOf(rating + 200);
  return EXPLORER_RATING_BUCKETS.filter((b) => b >= lo && b <= hi);
}

/** Median of the player's own rating over the latest rated games (null when there are none). */
export function userRatingFromGames(games: readonly GameRecord[], sample = 20): number | null {
  const rs = [...games]
    .filter((g) => g.rated && g.platform !== "local")
    .sort((a, b) => b.endTime - a.endTime)
    .map((g) => (g.playerColor === "w" ? g.white.rating : g.black.rating))
    .filter((r): r is number => typeof r === "number" && r > 0)
    .slice(0, sample)
    .sort((a, b) => a - b);
  return rs.length ? rs[Math.floor(rs.length / 2)] : null;
}
