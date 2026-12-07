/**
 * The user's own opening repertoire, imported from PGN (a Lichess study export,
 * lines they wrote themselves, etc.) and compared against their actual games.
 *
 * Saved in this browser (localStorage). Only if the user turns on cloud sync is it
 * also copied to their own Supabase project (see repertoireSync.ts).
 * Positions are keyed exactly like the opening tree (color + FEN without move
 * counters), so the two line up. Pure apart from the load/save helpers.
 */
import { Chess } from "chess.js";
import { positionKey, type OpeningTree } from "./openingTree";

export type RepertoireColor = "w" | "b";

/** Positions in the repertoire -> the SAN moves it plays (or expects) there. */
export type RepertoireIndex = Map<string, Set<string>>;

export interface ParsedRepertoire {
  index: RepertoireIndex;
  /**
   * Distinct lines: the number of leaf moves across all games/chapters. A leaf
   * is a move after which no further move follows in its own line, so the main
   * line and every sideline each count once (`1. e4 e5 2. Nf3 (2. Bc4) *` is 2:
   * Nf3 and Bc4; e5 is not a leaf because a move follows it). Each game/chapter
   * counts separately even if it repeats another's moves. A line cut short by an
   * illegal move ends at its last legal move and counts as a line, unless a
   * variation replaces the bad move (then that variation is the line). Games
   * with no legal move add 0.
   */
  lines: number;
  /** Distinct positions the repertoire has a move for. */
  positions: number;
  errors: string[];
}

const MAX_ERRORS = 10;
const RESULT = /^(1-0|0-1|1\/2-1\/2|\*)$/;
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** Split a multi-game PGN into games at each header block. */
function splitGames(text: string): string[] {
  const parts = text.split(/(?=^\[Event\s)/m).map((p) => p.trim()).filter(Boolean);
  return parts.length ? parts : [];
}

/**
 * Parse PGN text into a repertoire for `color`. Understands variations
 * (alternative lines in parentheses), comments, NAGs, move annotations, and
 * several games/chapters in one file. A game that starts from a [FEN] position
 * is followed from that position. An illegal move ends only that line (the
 * rest of the file still imports) and is reported in `errors`.
 */
export function parseRepertoire(pgn: string, color: RepertoireColor): ParsedRepertoire {
  const index: RepertoireIndex = new Map();
  const errors: string[] = [];
  let lines = 0;

  const add = (fen: string, san: string) => {
    const key = positionKey(color, fen);
    const set = index.get(key);
    if (set) set.add(san);
    else index.set(key, new Set([san]));
  };

  const games = splitGames(pgn);
  // A file of bare moves ("1. e4 e5 ...") has no [Event] header.
  const sources = games.length ? games : pgn.trim() ? [pgn] : [];

  sources.forEach((src, gi) => {
    const label = sources.length > 1 ? `Game ${gi + 1}` : "PGN";
    const fenHeader = /^\s*\[FEN\s+"([^"]+)"\s*\]/im.exec(src)?.[1];
    let startFen = START_FEN;
    if (fenHeader) {
      try {
        new Chess(fenHeader);
        startFen = fenHeader;
      } catch {
        if (errors.length < MAX_ERRORS) errors.push(`${label}: unreadable [FEN] header, skipped`);
        return;
      }
    }

    let text = src.replace(/^\s*\[.*\]\s*$/gm, " ").replace(/\{[^}]*\}/g, " ").replace(/;[^\n]*/g, " ");
    text = text.replace(/\$\d+/g, " ").replace(/\d+\.(\.\.)?/g, " ").replace(/([()])/g, " $1 ");

    // `cur` is where the next move is played; `prev` is the position before the
    // last move, which is where a "(" variation branches off.
    let cur = startFen;
    let prev = startFen;
    // Move tree of this game as written (not merged by position), only to count
    // leaves. Node 0 is the start; childCount[n] is how many moves follow node n.
    // curNode/prevNode mirror cur/prev.
    const childCount: number[] = [0];
    let curNode = 0;
    let prevNode = 0;
    const stack: { cur: string; prev: string; curNode: number; prevNode: number; broken: boolean }[] = [];
    let broken = false; // current line hit an illegal move; skip until it closes

    for (const raw of text.split(/\s+/)) {
      if (!raw) continue;
      if (RESULT.test(raw)) {
        cur = prev = startFen;
        curNode = prevNode = 0;
        stack.length = 0;
        broken = false;
        continue;
      }
      if (raw === "(") {
        stack.push({ cur, prev, curNode, prevNode, broken });
        cur = prev;
        curNode = prevNode;
        broken = false; // a variation branches from a valid position even if the line it follows broke
        continue;
      }
      if (raw === ")") {
        const top = stack.pop();
        if (top) ({ cur, prev, curNode, prevNode, broken } = top);
        continue;
      }
      if (broken) continue;

      const san = raw.replace(/[?!]+$/, "").replace(/^0-0-0$/, "O-O-O").replace(/^0-0$/, "O-O");
      if (!san) continue;
      let next: string;
      try {
        const chess = new Chess(cur);
        const move = chess.move(san);
        next = chess.fen();
        // Whose move it was decides whether this is "mine" or an expected reply; keyed by position either way.
        add(cur, move.san);
      } catch {
        if (errors.length < MAX_ERRORS) errors.push(`${label}: illegal or unreadable move "${raw}"`);
        broken = true;
        prev = cur;
        prevNode = curNode; // an alternative "( ... )" after the bad move branches from where it was tried
        continue;
      }
      prev = cur;
      cur = next;
      prevNode = curNode;
      childCount[curNode]++;
      curNode = childCount.push(0) - 1;
    }
    for (let n = 1; n < childCount.length; n++) if (childCount[n] === 0) lines++;
  });

  return { index, lines, positions: index.size, errors };
}

/** How a played move relates to the repertoire. */
export type BookStatus = "book" | "off" | "unknown";

/**
 * `book`: the repertoire plays/expects this move here. `off`: the repertoire
 * covers this position but not this move. `unknown`: the repertoire never
 * reaches this position.
 */
export function bookStatus(index: RepertoireIndex | null, color: RepertoireColor, fen: string, san: string): BookStatus {
  const set = index?.get(positionKey(color, fen));
  if (!set) return "unknown";
  return set.has(san) ? "book" : "off";
}

/** Moves the repertoire has at a position. */
export function repertoireMovesAt(index: RepertoireIndex | null, color: RepertoireColor, fen: string): string[] {
  return [...(index?.get(positionKey(color, fen)) ?? [])];
}

export interface RepertoireMiss {
  key: string;
  lineSan: string[];
  fen: string;
  /** What you (or your opponent) actually played. */
  san: string;
  /** What the repertoire has here. */
  expected: string[];
  games: number;
  /** Your score (0..1) in games that went this way. */
  score: number;
  gameIds: string[];
}

export interface RepertoireComparison {
  /** You left your own repertoire. */
  deviations: RepertoireMiss[];
  /** Your opponent left your repertoire (a reply you hadn't prepared). */
  outOfPrep: RepertoireMiss[];
}

/**
 * Walk the opening tree and list where games stepped outside the repertoire,
 * most frequent first. Only positions the repertoire actually covers count;
 * positions it never reaches are not "deviations".
 */
export function compareToRepertoire(tree: OpeningTree, index: RepertoireIndex, color: RepertoireColor): RepertoireComparison {
  const deviations: RepertoireMiss[] = [];
  const outOfPrep: RepertoireMiss[] = [];
  for (const node of tree.nodes.values()) {
    if (node.color !== color) continue;
    const set = index.get(node.key);
    if (!set) continue;
    for (const m of node.moves.values()) {
      if (set.has(m.san)) continue;
      const miss: RepertoireMiss = {
        key: node.key,
        lineSan: node.lineSan,
        fen: node.fen,
        san: m.san,
        expected: [...set],
        games: m.games,
        score: m.games ? (m.wins + m.draws * 0.5) / m.games : 0,
        gameIds: m.gameIds,
      };
      (m.by === "me" ? deviations : outOfPrep).push(miss);
    }
  }
  const rank = (a: RepertoireMiss, b: RepertoireMiss) => b.games - a.games || a.lineSan.length - b.lineSan.length;
  return { deviations: deviations.sort(rank), outOfPrep: outOfPrep.sort(rank) };
}

// ---- Persistence (this browser; optionally mirrored to the user's own Supabase project) ----

const KEY = "omnichess_repertoire_v1";
/** Where a local repertoire is parked when a cloud copy replaces text that had no timestamp (see repertoireSync). */
const BACKUP_KEY = "omnichess_repertoire_backup_v1";
/** Guard against pasting something huge; localStorage is ~5 MB per origin. Mirrors the cloud table's check. */
export const MAX_REPERTOIRE_CHARS = 1_500_000;

export type StoredRepertoire = { w: string; b: string };

/**
 * What is stored under KEY. `wAt`/`bAt` (ms since epoch of the last change per
 * color) were added later: data saved before then is just `{w, b}`, which still
 * loads and reads as "never stamped" (0). The key is NOT bumped so an older app
 * build still reads the same data; it simply ignores the extra fields.
 */
export type StampedRepertoire = StoredRepertoire & { wAt: number; bAt: number };

const EMPTY: StampedRepertoire = { w: "", b: "", wAt: 0, bAt: 0 };

const stamp = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

export function loadRepertoireStamped(): StampedRepertoire {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<StampedRepertoire> | null;
    return {
      w: typeof raw?.w === "string" ? raw.w : "",
      b: typeof raw?.b === "string" ? raw.b : "",
      wAt: stamp(raw?.wAt),
      bAt: stamp(raw?.bAt),
    };
  } catch {
    return { ...EMPTY };
  }
}

export function loadRepertoire(): StoredRepertoire {
  const { w, b } = loadRepertoireStamped();
  return { w, b };
}

const listeners = new Set<() => void>();

/** Called after the stored repertoire changes (saved here, or replaced by a cloud copy). */
export function subscribeRepertoire(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Store one color with an explicit change time. Returns an error message, or null on success. */
export function saveRepertoireAt(color: RepertoireColor, pgn: string, at: number): string | null {
  if (pgn.length > MAX_REPERTOIRE_CHARS) return "That PGN is too large to store in the browser (about 1.5 MB max).";
  try {
    const all = loadRepertoireStamped();
    all[color] = pgn;
    all[color === "w" ? "wAt" : "bAt"] = at;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    return "Couldn't save to browser storage (it may be full or disabled).";
  }
  listeners.forEach((fn) => fn());
  return null;
}

/** Returns an error message, or null on success. */
export function saveRepertoire(color: RepertoireColor, pgn: string): string | null {
  return saveRepertoireAt(color, pgn, Date.now());
}

/** Keep text that a cloud copy is about to replace, so a first sync can never silently destroy it. */
export function backupRepertoire(color: RepertoireColor, pgn: string): void {
  try {
    const prev = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? "{}") as Record<string, string>;
    localStorage.setItem(BACKUP_KEY, JSON.stringify({ ...prev, [color]: pgn }));
  } catch {
    /* best effort */
  }
}
