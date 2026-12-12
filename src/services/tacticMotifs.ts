/**
 * Tactical motif tagging for the engine's better move in a mistake.
 *
 * Pure analysis of data already stored: the position before the mistake and the engine's best
 * line (SAN). The line is replayed with chess.js (at most MAX_PLIES plies, no engine calls) and
 * each small detector checks one motif. Detectors are deliberately conservative: a motif is only
 * tagged when the line really contains it AND wins material (or mates). When nothing is detected
 * the result is empty (no motif is shown) except for the generic "other tactic" fallback, which
 * is used when material is won but no named pattern is found.
 */
import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import { materialBalance } from "../engine/grading";

export type MotifId =
  | "smotheredMate"
  | "backRankMate"
  | "doubleCheck"
  | "discoveredCheck"
  | "fork"
  | "pin"
  | "skewer"
  | "discoveredAttack"
  | "deflection"
  | "removeDefender"
  | "trappedPiece"
  | "mate"
  | "hangingPiece"
  | "promotion"
  | "other";

/** Priority order: the first detected motif is the primary one. */
export const MOTIF_ORDER: readonly MotifId[] = [
  "smotheredMate", "backRankMate", "doubleCheck", "discoveredCheck", "fork", "pin", "skewer",
  "discoveredAttack", "deflection", "removeDefender", "trappedPiece", "mate", "hangingPiece", "promotion", "other",
];

export const MOTIF_LABELS: Record<MotifId, string> = {
  smotheredMate: "Smothered mate",
  backRankMate: "Back-rank mate",
  doubleCheck: "Double check",
  discoveredCheck: "Discovered check",
  fork: "Fork",
  pin: "Pin",
  skewer: "Skewer",
  discoveredAttack: "Discovered attack",
  deflection: "Deflection",
  removeDefender: "Removing the defender",
  trappedPiece: "Trapped piece",
  mate: "Checkmate",
  hangingPiece: "Hanging piece",
  promotion: "Promotion",
  other: "Other tactic",
};

/** Plural / count-style labels for the Insights card ("Forks 7"). */
export const MOTIF_PLURALS: Record<MotifId, string> = {
  smotheredMate: "Smothered mates",
  backRankMate: "Back-rank mates",
  doubleCheck: "Double checks",
  discoveredCheck: "Discovered checks",
  fork: "Forks",
  pin: "Pins",
  skewer: "Skewers",
  discoveredAttack: "Discovered attacks",
  deflection: "Deflections",
  removeDefender: "Removing the defender",
  trappedPiece: "Trapped pieces",
  mate: "Checkmates",
  hangingPiece: "Hanging pieces",
  promotion: "Promotions",
  other: "Other tactics",
};

/** Lichess puzzle theme (lichess.org/training/<theme>) per motif, themes the app uses plus the link-only ones. */
export const MOTIF_LICHESS_THEME: Partial<Record<MotifId, string>> = {
  smotheredMate: "smotheredMate",
  backRankMate: "backRankMate",
  doubleCheck: "doubleCheck",
  discoveredCheck: "discoveredAttack",
  fork: "fork",
  pin: "pin",
  skewer: "skewer",
  discoveredAttack: "discoveredAttack",
  deflection: "deflection",
  trappedPiece: "trappedPiece",
  mate: "mate",
  hangingPiece: "hangingPiece",
  removeDefender: "capturingDefender",
  promotion: "promotion",
};

/**
 * Lichess themes that are only linked for "More puzzles", not bank/fetch themes. They are deliberately not in
 * THEME_INFO: that list is the puzzle bank's theme set (see puzzles.test.ts) and feeds the theme picker.
 */
export const LINK_ONLY_LICHESS_THEMES: readonly string[] = ["capturingDefender", "promotion"];

export function motifPuzzleUrl(id: MotifId): string | null {
  const theme = MOTIF_LICHESS_THEME[id];
  return theme ? `https://lichess.org/training/${theme}` : null;
}

export function isMotifId(v: unknown): v is MotifId {
  return typeof v === "string" && (MOTIF_ORDER as readonly string[]).includes(v);
}

export interface MotifResult {
  /** Detected motifs, most specific first. Empty when nothing was found. */
  motifs: MotifId[];
  primary: MotifId | null;
}

export interface MotifOptions {
  /** Used when `bestLineSan` is missing or empty. */
  bestSan?: string;
  /** Plies replayed (default and cap: MAX_PLIES). */
  maxPlies?: number;
}

/** Replay cap: enough for mate in 3 (5 plies). Material is judged over the first MATERIAL_PLIES. */
export const MAX_PLIES = 5;
const MATERIAL_PLIES = 4;
const MIN_GAIN = 2;

const VAL: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

interface Ctx {
  us: Color;
  them: Color;
  /** Our / their moves in line order; index 0 is ours. */
  moves: Move[];
  /** pos[i] is the position before moves[i]; pos[moves.length] is the last position. */
  pos: Chess[];
  /** Material won by us over the first MATERIAL_PLIES plies (pawn units, grading.ts piece values). */
  gain: number;
  /** Index of our move that checkmates, or -1. */
  mateAt: number;
}

const other = (c: Color): Color => (c === "w" ? "b" : "w");
const fileOf = (s: string) => s.charCodeAt(0) - 97;
const rankOf = (s: string) => Number(s[1]);
const sq = (f: number, r: number): Square | null => (f < 0 || f > 7 || r < 1 || r > 8 ? null : (`${String.fromCharCode(97 + f)}${r}` as Square));

function kingSquare(g: Chess, color: Color): Square | null {
  for (const row of g.board()) for (const p of row) if (p && p.type === "k" && p.color === color) return p.square;
  return null;
}

function piecesOf(g: Chess, color: Color): { square: Square; type: PieceSymbol }[] {
  const out: { square: Square; type: PieceSymbol }[] = [];
  for (const row of g.board()) for (const p of row) if (p && p.color === color) out.push({ square: p.square, type: p.type });
  return out;
}

const movedType = (m: Move): PieceSymbol => m.promotion ?? m.piece;

/** Replay the line; stops quietly at the first move that is illegal in the position. */
function replay(fen: string, line: string[], cap: number): { moves: Move[]; fens: string[] } | null {
  let g: Chess;
  try {
    g = new Chess(fen);
  } catch {
    return null;
  }
  const moves: Move[] = [];
  const fens = [fen];
  for (const san of line.slice(0, cap)) {
    try {
      moves.push(g.move(san));
    } catch {
      break;
    }
    fens.push(g.fen());
  }
  return { moves, fens };
}

// ---------------------------------------------------------------- detectors

/** Our moves are the even indices of the line. */
const ourIdx = (c: Ctx): number[] => c.moves.map((_, i) => i).filter((i) => i % 2 === 0);

/** Does `from` (a square) of ours attack enemy `target` in position g? */
const attacks = (g: Chess, from: Square, target: Square, color: Color) => g.attackers(target, color).includes(from);

/** Fork: the moved piece attacks two or more worthwhile targets (a king counts) and the line wins material. */
function detectFork(c: Ctx): boolean {
  for (const i of ourIdx(c)) {
    if (i > 2) break;
    const m = c.moves[i];
    const g = c.pos[i + 1];
    const reply = c.moves[i + 1];
    if (reply && reply.to === m.to) continue; // forker is simply taken
    const forker = VAL[movedType(m)];
    let targets = 0;
    const ksq = kingSquare(g, c.them);
    if (ksq && attacks(g, m.to, ksq, c.us)) targets++;
    for (const p of piecesOf(g, c.them)) {
      if (p.type === "k" || VAL[p.type] < 3 || !attacks(g, m.to, p.square, c.us)) continue;
      const undefended = g.attackers(p.square, c.them).length === 0;
      if (VAL[p.type] > forker || undefended) targets++;
    }
    if (targets >= 2) return true;
  }
  return false;
}

const DIRS: Record<"b" | "r" | "q", [number, number][]> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  q: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]],
};

/** Two enemy pieces on a line from our moved slider; kind says which way round they sit. */
function lineUp(c: Ctx, kind: "pin" | "skewer"): boolean {
  for (const i of ourIdx(c)) {
    if (i > 2) break;
    const m = c.moves[i];
    const t = movedType(m);
    if (t !== "b" && t !== "r" && t !== "q") continue;
    const g = c.pos[i + 1];
    if (c.moves[i + 1]?.to === m.to) continue;
    const next = c.moves[i + 2];
    if (!next?.captured) continue; // the pin/skewer must actually be cashed in by our next move
    for (const [df, dr] of DIRS[t]) {
      const seen: { square: Square; type: PieceSymbol; color: Color }[] = [];
      for (let k = 1; seen.length < 2; k++) {
        const s = sq(fileOf(m.to) + df * k, rankOf(m.to) + dr * k);
        if (!s) break;
        const p = g.get(s);
        if (p) seen.push({ square: s, type: p.type, color: p.color });
      }
      if (seen.length < 2) continue;
      const [a, b] = seen;
      if (a.color !== c.them || b.color !== c.them || a.type === "k") continue;
      const cashed = next.to === a.square || next.to === b.square;
      if (!cashed) continue;
      if (kind === "pin" && (b.type === "k" || (VAL[b.type] > VAL[a.type] && VAL[a.type] >= 1))) return true;
      if (kind === "skewer" && b.type !== "k" && VAL[a.type] > VAL[b.type] && VAL[b.type] >= 3) return true;
    }
    // Skewer through a king: the front piece is the king.
    if (kind === "skewer") {
      for (const [df, dr] of DIRS[t]) {
        const seen: { square: Square; type: PieceSymbol; color: Color }[] = [];
        for (let k = 1; seen.length < 2; k++) {
          const s = sq(fileOf(m.to) + df * k, rankOf(m.to) + dr * k);
          if (!s) break;
          const p = g.get(s);
          if (p) seen.push({ square: s, type: p.type, color: p.color });
        }
        if (seen.length === 2 && seen[0].type === "k" && seen[0].color === c.them && seen[1].color === c.them && VAL[seen[1].type] >= 3 && next.to === seen[1].square) return true;
      }
    }
  }
  return false;
}

/** Number of checkers after our move i, and whether a piece other than the mover gives check (discovered). */
function checkInfo(c: Ctx, i: number): { checkers: Square[]; discovered: boolean } {
  const g = c.pos[i + 1];
  const ksq = kingSquare(g, c.them);
  if (!ksq || !g.inCheck()) return { checkers: [], discovered: false };
  const checkers = g.attackers(ksq, c.us);
  return { checkers, discovered: checkers.some((s) => s !== c.moves[i].to) };
}

function detectDoubleCheck(c: Ctx): boolean {
  return ourIdx(c).some((i) => i <= 2 && checkInfo(c, i).checkers.length >= 2);
}

function detectDiscoveredCheck(c: Ctx): boolean {
  return ourIdx(c).some((i) => {
    if (i > 2) return false;
    const info = checkInfo(c, i);
    return info.discovered && info.checkers.length === 1;
  });
}

/** A slider uncovered by the move newly attacks a valuable piece, and we win a piece next. */
function detectDiscoveredAttack(c: Ctx): boolean {
  for (const i of ourIdx(c)) {
    if (i > 2) break;
    const m = c.moves[i];
    const next = c.moves[i + 2];
    if (!next?.captured || VAL[next.captured] < 3) continue;
    const before = c.pos[i];
    const after = c.pos[i + 1];
    for (const s of piecesOf(after, c.us)) {
      if ((s.type !== "b" && s.type !== "r" && s.type !== "q") || s.square === m.to) continue;
      for (const t of piecesOf(after, c.them)) {
        if (t.type === "k" || VAL[t.type] < 3 || !attacks(after, s.square, t.square, c.us) || attacks(before, s.square, t.square, c.us)) continue;
        if (VAL[t.type] > VAL[s.type] || after.attackers(t.square, c.them).length === 0) return true;
      }
    }
  }
  return false;
}

function kingNeighbours(ksq: Square): Square[] {
  const out: Square[] = [];
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
    if (!df && !dr) continue;
    const s = sq(fileOf(ksq) + df, rankOf(ksq) + dr);
    if (s) out.push(s);
  }
  return out;
}

function detectSmothered(c: Ctx): boolean {
  if (c.mateAt < 0) return false;
  const m = c.moves[c.mateAt];
  const g = c.pos[c.mateAt + 1];
  const ksq = kingSquare(g, c.them);
  if (!ksq || movedType(m) !== "n") return false;
  return kingNeighbours(ksq).every((s) => g.get(s)?.color === c.them);
}

function detectBackRank(c: Ctx): boolean {
  if (c.mateAt < 0) return false;
  const g = c.pos[c.mateAt + 1];
  const ksq = kingSquare(g, c.them);
  if (!ksq) return false;
  const home = c.them === "b" ? 8 : 1;
  if (rankOf(ksq) !== home) return false;
  const checkers = g.attackers(ksq, c.us);
  if (!checkers.length || !checkers.every((s) => rankOf(s) === home && (g.get(s)?.type === "r" || g.get(s)?.type === "q"))) return false;
  const fwd = home + (c.them === "b" ? -1 : 1);
  for (let df = -1; df <= 1; df++) {
    const s = sq(fileOf(ksq) + df, fwd);
    if (s && g.get(s)?.color !== c.them) return false; // an open flight square: not a back-rank mate
  }
  return true;
}

/** Hanging piece: our first move takes a piece worth 3+ that cannot be recaptured. */
function detectHanging(c: Ctx): boolean {
  const m = c.moves[0];
  if (!m?.captured || VAL[m.captured] < 3) return false;
  return !c.pos[1].isAttacked(m.to, c.them);
}

/** Capture of a defender (move 0), then we capture the piece it defended (move 2). */
function detectRemoveDefender(c: Ctx): boolean {
  const [m0, , m2] = c.moves;
  if (!m0?.captured || !m2?.captured || VAL[m2.captured] < 3 || m2.to === m0.to) return false;
  const target = c.pos[0].get(m2.to);
  if (!target || target.color !== c.them || target.type !== m2.captured) return false;
  return c.pos[0].attackers(m2.to, c.them).includes(m0.to) && c.pos[0].attackers(m2.to, c.us).length > 0;
}

/** A forced reply (capture or answer to check) pulls a defender away; then we take what it guarded. */
function detectDeflection(c: Ctx): boolean {
  const [m0, m1, m2] = c.moves;
  if (!m0 || !m1 || !m2?.captured || VAL[m2.captured] < 3 || m2.to === m1.to) return false;
  if (m0.captured && c.pos[0].attackers(m2.to, c.them).includes(m0.to)) return false; // that is removal, not deflection
  if (!m1.captured && !c.pos[1].inCheck()) return false; // the reply was not forced
  const t = c.pos[0].get(m2.to);
  if (!t || t.color !== c.them || t.type !== m2.captured) return false;
  const guards = c.pos[1].attackers(m2.to, c.them);
  if (!guards.includes(m1.from)) return false;
  return c.pos[2].attackers(m2.to, c.them).length < guards.length && c.pos[2].attackers(m2.to, c.us).length > 0;
}

/** A quiet move leaves an attacked enemy piece with no safe square, and we win it. */
function detectTrapped(c: Ctx): boolean {
  const [m0, m1, m2] = c.moves;
  if (!m0 || !m1 || !m2?.captured || VAL[m2.captured] < 3 || m0.captured || c.pos[1].inCheck()) return false;
  if (m1.from === m2.to || m1.to === m2.to) return false; // it moved or was defended
  const g = c.pos[1];
  const p = g.get(m2.to);
  if (!p || p.color !== c.them || p.type === "k" || p.type === "p" || p.type !== m2.captured) return false;
  const attackers = g.attackers(m2.to, c.us);
  if (!attackers.length) return false;
  const lowest = Math.min(...attackers.map((s) => VAL[g.get(s)!.type]));
  if (!(g.attackers(m2.to, c.them).length === 0 || lowest < VAL[p.type])) return false;
  const escapes = g.moves({ square: m2.to, verbose: true });
  // A pinned piece has no legal moves at all; that is a pin, not a trapped piece.
  return escapes.length > 0 && escapes.every((e) => g.attackers(e.to, c.us).length > 0 && !(e.captured && VAL[e.captured] >= VAL[p.type]));
}

function detectPromotion(c: Ctx): boolean {
  return ourIdx(c).some((i) => i <= 2 && !!c.moves[i].promotion);
}

const DETECTORS: Record<Exclude<MotifId, "mate" | "other">, (c: Ctx) => boolean> = {
  smotheredMate: detectSmothered,
  backRankMate: detectBackRank,
  doubleCheck: detectDoubleCheck,
  discoveredCheck: detectDiscoveredCheck,
  fork: detectFork,
  pin: (c) => lineUp(c, "pin"),
  skewer: (c) => lineUp(c, "skewer"),
  discoveredAttack: detectDiscoveredAttack,
  deflection: detectDeflection,
  removeDefender: detectRemoveDefender,
  trappedPiece: detectTrapped,
  hangingPiece: detectHanging,
  promotion: detectPromotion,
};

// ------------------------------------------------------------------ public

/**
 * Motifs in the engine's better move for the side to move in `fen`. Deterministic, no engine.
 * Pass `bestLineSan` (engine line from `fen`); if empty, `opts.bestSan` is used as a one-move line.
 */
export function detectMotifs(fen: string, bestLineSan: readonly string[] | undefined, opts: MotifOptions = {}): MotifResult {
  const none: MotifResult = { motifs: [], primary: null };
  const line = bestLineSan?.length ? [...bestLineSan] : opts.bestSan ? [opts.bestSan] : [];
  if (!line.length) return none;
  const cap = Math.max(1, Math.min(opts.maxPlies ?? MAX_PLIES, MAX_PLIES));
  const r = replay(fen, line, cap);
  if (!r || !r.moves.length) return none;
  const us = r.moves[0].color;
  const n = Math.min(r.moves.length, MATERIAL_PLIES);
  const sign = us === "w" ? 1 : -1;
  const gain = sign * (materialBalance(r.fens[n]) - materialBalance(r.fens[0]));
  const pos = r.fens.map((f) => new Chess(f));
  let mateAt = -1;
  for (let i = 0; i < r.moves.length; i += 2) if (r.moves[i].san.endsWith("#")) { mateAt = i; break; }
  if (mateAt < 0 && gain < MIN_GAIN) return none;
  const ctx: Ctx = { us, them: other(us), moves: r.moves, pos, gain, mateAt };

  const found = new Set<MotifId>();
  for (const id of Object.keys(DETECTORS) as (keyof typeof DETECTORS)[]) {
    // Every motif must also win material in the line. Exceptions: mating patterns, and checks that
    // lead to mate (a double or discovered check inside a mating line).
    const mating = id === "smotheredMate" || id === "backRankMate";
    const checkInMate = (id === "doubleCheck" || id === "discoveredCheck") && mateAt >= 0;
    if (!mating && !checkInMate && ctx.gain < MIN_GAIN) continue;
    if (DETECTORS[id](ctx)) found.add(id);
  }
  if (mateAt >= 0 && !found.has("smotheredMate") && !found.has("backRankMate")) found.add("mate");
  if (!found.size && gain >= MIN_GAIN) found.add("other");
  const motifs = MOTIF_ORDER.filter((id) => found.has(id));
  return { motifs, primary: motifs[0] ?? null };
}

// ------------------------------------------------------- mistake tagging

/** Mistake types whose better move is a tactic worth tagging. */
export const TAGGED_TYPES: ReadonlySet<string> = new Set(["missed_tactic", "missed_mate", "hung_material"]);

const tagCache = new Map<string, MotifResult>();
const TAG_CACHE_MAX = 20000;

/**
 * Memoized `detectMotifs` keyed by mistake id (and the line, so a re-analysis refreshes it).
 * Returns undefined when nothing was detected, so callers leave `motif` unset.
 */
export function motifsForMistake(id: string, fen: string, bestLineSan: readonly string[] | undefined, bestSan?: string): MotifResult | undefined {
  const key = `${id}|${fen}|${bestLineSan?.join(" ") ?? bestSan ?? ""}`;
  let r = tagCache.get(key);
  if (!r) {
    r = detectMotifs(fen, bestLineSan, { bestSan });
    if (tagCache.size >= TAG_CACHE_MAX) tagCache.clear();
    tagCache.set(key, r);
  }
  return r.primary ? r : undefined;
}

/** Count tagged mistakes per primary motif, most frequent first (ties by motif order). */
export function countMotifs(list: readonly { motif?: MotifId }[]): { id: MotifId; count: number }[] {
  const counts = new Map<MotifId, number>();
  for (const m of list) if (m.motif) counts.set(m.motif, (counts.get(m.motif) ?? 0) + 1);
  return [...counts.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || MOTIF_ORDER.indexOf(a.id) - MOTIF_ORDER.indexOf(b.id));
}

/** The Insights card needs at least this many specifically tagged tactics (not "other"). */
export const MIN_TAGGED_FOR_CARD = 5;

export interface TacticRow {
  id: MotifId;
  count: number;
  label: string;
  /** Lichess puzzle theme page for more practice, when the app has a validated one. */
  url: string | null;
}

/**
 * Rows for the Insights "Tactics you miss" card: specifically tagged tactics only ("other tactic"
 * is not a pattern worth practising). Null when there are fewer than MIN_TAGGED_FOR_CARD of them.
 */
export function tacticsCardRows(list: readonly { motif?: MotifId }[]): TacticRow[] | null {
  const rows = countMotifs(list).filter((r) => r.id !== "other");
  if (rows.reduce((n, r) => n + r.count, 0) < MIN_TAGGED_FOR_CARD) return null;
  return rows.map((r) => ({ ...r, label: MOTIF_PLURALS[r.id], url: motifPuzzleUrl(r.id) }));
}

/** The Tactics card summary line: every row it shows, so the count and the list always agree with the rows. */
export function tacticsSummaryLine(rows: readonly { label: string; count: number }[]): string {
  return rows.map((r) => `${r.label} ${r.count}`).join(", ");
}
