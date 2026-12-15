/**
 * Build a starter repertoire from THEORY for an opening family the player already plays:
 * the user's moves come from the Lichess MASTERS database (restricted to the family by the ECO
 * table), the opponent's replies from club-level Lichess games. The user's own games are never
 * an input here (they are only used elsewhere to say WHICH family to build). Pure orchestration:
 * the explorer and the engine are injected, so tests use fakes.
 */
import { Chess } from "chess.js";
import type { BookDatabase, BookMove, BookResult } from "./cloudOpeningService";
import { familyAllowsAt, roleOfSan, shortFamily, systemMoves, type Colour, type FamilyTrie, type SystemMove } from "./openingFamilies";
import { MAX_REPERTOIRE_CHARS } from "./repertoire";
import { toPgn, type RecNode } from "./lineRecorder";

export type FetchBook = (fen: string, database: BookDatabase, opts?: { ratings?: number[]; speeds?: string[] }) => Promise<BookResult>;

export interface SoundnessFlag {
  reasons: ("engine" | "explorer")[];
  /** Centipawns worse than the engine's best move (mover POV), when the engine flagged it. */
  lossCp?: number;
  bestSan?: string;
}

export interface TheoryNode {
  san: string;
  uci: string;
  /** Move number ply (1 = White's first move). */
  ply: number;
  by: "me" | "opponent";
  games: number;
  /** Score of the user's colour in the source database, percent. */
  scorePct: number;
  source: BookDatabase;
  children: TheoryNode[];
  /** Why this branch ends here, when it is not simply the depth limit. */
  stop?: string;
  flag?: SoundnessFlag;
  /** Set when, out of the family's book, no system move was a master move and the most popular move was taken instead. */
  leftSystem?: { usual?: string };
}

export interface TheoryTree {
  colour: Colour;
  family: string;
  children: TheoryNode[];
}

export type PartialReason = "node-cap" | "request-cap" | "rate-limited" | "cancelled" | "offline" | "unavailable" | "needs-token";

export interface TheoryProgress {
  nodes: number;
  requests: number;
}

export interface BuildOptions {
  colour: Colour;
  family: string;
  fetchBook: FetchBook;
  /** Family constraint from the ECO table; null = unconstrained. */
  trie?: FamilyTrie | null;
  depthPlies?: number;
  /** Database for the user's moves. */
  userDatabase?: BookDatabase;
  /** Database for opponent replies; 'lichess' falls back to masters without a token. */
  replyDatabase?: BookDatabase;
  ratings?: number[];
  speeds?: string[];
  minGames?: number;
  deepMinGames?: number;
  /** From this ply on the smaller `deepMinGames` applies to the user's moves. */
  deepFromPly?: number;
  minShare?: number;
  /** Share needed for a move the family allows when nothing else passes (theory is rarely common among masters). */
  familyMinShare?: number;
  popularShare?: number;
  replyMinGames?: number;
  replyMinShare?: number;
  maxReplies?: number;
  /** A position reached by fewer games than this is not expanded. */
  minNodeGames?: number;
  maxNodes?: number;
  maxRequests?: number;
  gapMs?: number;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
  onProgress?: (p: TheoryProgress) => void;
  now?: () => number;
}

export interface TheoryResult {
  tree: TheoryTree;
  partial: boolean;
  reason: PartialReason | null;
  message: string | null;
  /** e.g. "Lichess 1400-1800" or "masters (no Lichess token)". */
  replySource: string;
  sources: { userMoves: string; replies: string };
  nodes: number;
  requests: number;
  builtAt: number;
}

export const DEFAULT_SPEEDS = ["blitz", "rapid", "classical"];
export const MIN_DEPTH_PLIES = 12;
export const MAX_DEPTH_PLIES = 40;
export const DEFAULT_DEPTH_PLIES = 24;

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export const clampDepth = (d: number) => Math.max(MIN_DEPTH_PLIES, Math.min(MAX_DEPTH_PLIES, Math.round(Number.isFinite(d) ? d : DEFAULT_DEPTH_PLIES)));

/** Expected score (0..1) of `colour` over the games where this move was played. */
export function moveExpectedScore(m: Pick<BookMove, "white" | "draws" | "black" | "games">, colour: Colour): number {
  if (!m.games) return 0;
  return ((colour === "w" ? m.white : m.black) + m.draws / 2) / m.games;
}

const scorePctOf = (m: BookMove, colour: Colour) => Math.round(moveExpectedScore(m, colour) * 100);

/** Order candidates: popular moves (share >= popularShare) first, then by expected score, then by games. */
export function rankUserCandidates<T extends BookMove>(moves: readonly T[], total: number, colour: Colour, popularShare = 0.2): T[] {
  const share = (m: BookMove) => (total ? m.games / total : 0);
  return [...moves].sort(
    (a, b) =>
      Number(share(b) >= popularShare) - Number(share(a) >= popularShare) ||
      moveExpectedScore(b, colour) - moveExpectedScore(a, colour) ||
      b.games - a.games
  );
}

export const bandLabel = (ratings: readonly number[]) => (ratings.length ? `${Math.min(...ratings)}-${Math.max(...ratings)}` : "all ratings");

interface Item {
  fen: string;
  ply: number;
  /** Where children of this position go. */
  into: TheoryNode[];
  parent: TheoryNode | null;
  /** Games that reached this position (Infinity for the start). */
  games: number;
  /** Roles (piece->square) the user has already played on this line. */
  played: ReadonlySet<string>;
}

const MESSAGES: Record<PartialReason, string> = {
  "node-cap": "Stopped at the position limit; the tree covers the most-played lines first.",
  "request-cap": "Stopped at the request limit; the tree covers the most-played lines first.",
  "rate-limited": "Lichess asked us to slow down (rate limit). Showing what was fetched; try again in about a minute for the rest.",
  cancelled: "Cancelled. Showing what was fetched so far.",
  offline: "Lost the connection to the Lichess explorer. Showing what was fetched so far.",
  unavailable: "The Lichess explorer is unavailable right now. Showing what was fetched so far.",
  "needs-token": "The explorer needs a Lichess token (Accounts). Showing what was fetched so far.",
};

export async function buildTheoryRepertoire(opts: BuildOptions): Promise<TheoryResult> {
  const { colour, family, fetchBook, trie = null } = opts;
  const depth = clampDepth(opts.depthPlies ?? DEFAULT_DEPTH_PLIES);
  const userDb = opts.userDatabase ?? "masters";
  const ratings = opts.ratings ?? [1400, 1600, 1800];
  const speeds = opts.speeds ?? DEFAULT_SPEEDS;
  const minGames = opts.minGames ?? 30;
  const deepMin = opts.deepMinGames ?? 10;
  const deepFrom = opts.deepFromPly ?? 12;
  const minShare = opts.minShare ?? 0.05;
  const familyMinShare = opts.familyMinShare ?? 0.01;
  const popular = opts.popularShare ?? 0.2;
  const replyMin = opts.replyMinGames ?? 30;
  const replyShare = opts.replyMinShare ?? 0.05;
  const maxReplies = opts.maxReplies ?? 4;
  const minNode = opts.minNodeGames ?? 20;
  const maxNodes = opts.maxNodes ?? 400;
  const maxRequests = opts.maxRequests ?? 700;
  const gap = opts.gapMs ?? 250;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;

  let replyDb: BookDatabase = opts.replyDatabase ?? "lichess";
  let replySource = replyDb === "lichess" ? `Lichess ${bandLabel(ratings)}` : "masters";
  const replyLabel = () => (replyDb === "lichess" ? `Lichess ${bandLabel(ratings)}` : "masters");
  let usedFallback = false;

  const root: TheoryNode[] = [];
  const queue: Item[] = [{ fen: START_FEN, ply: 0, into: root, parent: null, games: Infinity, played: new Set() }];
  let nodes = 0;
  let requests = 0;
  let reason: PartialReason | null = null;

  const mark = (r: PartialReason) => {
    reason ??= r;
  };

  while (queue.length) {
    if (opts.signal?.aborted) {
      mark("cancelled");
      break;
    }
    if (nodes >= maxNodes) {
      mark("node-cap");
      break;
    }
    if (requests >= maxRequests) {
      mark("request-cap");
      break;
    }
    const item = queue.shift()!;
    const userTurn = item.fen.split(" ")[1] === colour;
    const db = userTurn ? userDb : replyDb;

    if (requests > 0 && gap > 0) await sleep(gap);
    if (opts.signal?.aborted) {
      mark("cancelled");
      break;
    }
    const res = await fetchBook(item.fen, db, db === "lichess" ? { ratings, speeds } : undefined);
    requests++;
    opts.onProgress?.({ nodes, requests });

    if (res.status === "error") {
      if (res.reason === "needs-token" && db === "lichess") {
        // No (valid) Lichess token: club-level replies are unavailable, use masters for replies.
        replyDb = "masters";
        usedFallback = true;
        replySource = "masters (no Lichess token)";
        queue.unshift(item);
        continue;
      }
      mark(res.reason === "bad-position" ? "unavailable" : res.reason);
      break;
    }
    if (res.status === "empty") {
      if (item.parent) item.parent.stop = "no games in the database";
      continue;
    }

    const book = res.data;
    const total = book.totalGames;
    const fenNow = item.fen;
    const make = (m: BookMove, by: "me" | "opponent", source: BookDatabase): TheoryNode => ({
      san: m.san,
      uci: m.uci,
      ply: item.ply + 1,
      by,
      games: m.games,
      scorePct: scorePctOf(m, colour),
      source,
      children: [],
    });
    const chosen: TheoryNode[] = [];

    if (userTurn) {
      const need = item.ply >= deepFrom ? deepMin : minGames;
      const enough = book.moves.filter((m) => m.games >= need);
      const constrained = !!trie && (trie.nodes.get(fenNow.split(" ").slice(0, 4).join(" "))?.moves.size ?? 0) > 0;
      const allowed = (m: BookMove) => !trie || familyAllowsAt(trie, fenNow, m.san);
      let pool = enough.filter((m) => total > 0 && m.games / total >= minShare && allowed(m));
      if (!pool.length && constrained) pool = enough.filter((m) => m.games / total >= familyMinShare && allowed(m));
      const sys: readonly SystemMove[] = trie && !constrained ? systemMoves(trie, colour) : [];
      const legal = (san: string) => {
        try {
          new Chess(fenNow).move(san);
          return true;
        } catch {
          return false;
        }
      };
      const sysRoles = new Set(sys.map((s) => s.role));
      // Out of the family's book: stay in the system by preferring its own kinds of move.
      const sysPool = sys.length
        ? enough.filter((m) => total > 0 && m.games / total >= familyMinShare && sysRoles.has(roleOfSan(m.san)) && !item.played.has(roleOfSan(m.san)) && legal(m.san))
        : [];
      if (sysPool.length) {
        // Prefer the best-ranked system move (the family's priority list, then frequency); ties by the usual master ranking.
        const rank = (m: BookMove) => sys.findIndex((x) => x.role === roleOfSan(m.san));
        const best = Math.min(...sysPool.map(rank));
        chosen.push(make(rankUserCandidates(sysPool.filter((m) => rank(m) === best), total, colour, popular)[0], "me", book.source));
      } else if (pool.length) {
        const node = make(rankUserCandidates(pool, total, colour, popular)[0], "me", book.source);
        if (sys.length) {
          const usual = sys.find((s) => !item.played.has(s.role) && legal(s.san));
          node.leftSystem = { usual: usual?.san };
        }
        chosen.push(node);
      } else if (item.parent) {
        item.parent.stop = enough.length && constrained ? "out of family" : "too few master games";
      } else if (!enough.length) {
        // nothing at the start position at all
      }
    } else {
      const gate = item.ply === 0 && colour === "b" && trie; // Black's repertoire starts from the family's first move
      const rows = book.moves
        .filter((m) => m.games >= replyMin && total > 0 && m.games / total >= replyShare)
        .filter((m) => !gate || familyAllowsAt(trie, fenNow, m.san))
        .slice(0, maxReplies);
      for (const m of rows) chosen.push(make(m, "opponent", book.source));
      if (!rows.length && item.parent) item.parent.stop = "too few games for replies";
    }

    for (const node of chosen) {
      if (nodes >= maxNodes) {
        mark("node-cap");
        break;
      }
      item.into.push(node);
      nodes++;
      if (node.ply < depth && node.games >= minNode) {
        const c = new Chess(fenNow);
        c.move({ from: node.uci.slice(0, 2), to: node.uci.slice(2, 4), promotion: node.uci.slice(4) || undefined });
        const played = node.by === "me" ? new Set([...item.played, roleOfSan(node.san)]) : item.played;
        queue.push({ fen: c.fen(), ply: node.ply, into: node.children, parent: node, games: node.games, played });
      } else if (node.ply < depth) {
        node.stop = "few games";
      }
    }
    opts.onProgress?.({ nodes, requests });
  }

  const message = reason
    ? MESSAGES[reason]
    : usedFallback
      ? "No Lichess token: opponent replies come from masters games. Add a token in Accounts for club-level replies."
      : null;
  return {
    tree: { colour, family, children: root },
    partial: reason !== null,
    reason,
    message: reason && usedFallback ? `${MESSAGES[reason]} (Replies from masters: no Lichess token.)` : message,
    replySource,
    sources: { userMoves: userDb === "masters" ? "masters" : "Lichess", replies: replyLabel() },
    nodes,
    requests,
    builtAt: now(),
  };
}

// ---- Soundness check ----

export interface EngineLineEval {
  uci: string;
  /** White-POV centipawns (mates clamped). */
  cp: number;
}
export type AnalyzeFn = (fen: string, o: { depth: number; multipv: number }) => Promise<EngineLineEval[] | null>;

export interface SoundnessOptions {
  depth?: number;
  multipv?: number;
  engineLossCp?: number;
  explorerMaxScorePct?: number;
  explorerMinGames?: number;
  signal?: AbortSignal;
  /** True while a live game is in progress: the check stops (nothing is flagged for unchecked moves). */
  shouldPause?: () => boolean;
  onProgress?: (done: number, total: number) => void;
}

export interface SoundnessResult {
  tree: TheoryTree;
  checked: number;
  total: number;
  /** Why the engine part stopped early, if it did. */
  stoppedBecause: "engine-unavailable" | "cancelled" | "live-game" | null;
  flagged: number;
}

const fenAfter = (fen: string, uci: string): string => {
  const c = new Chess(fen);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4) || undefined });
  return c.fen();
};

function sanOfUci(fen: string, uci: string): string | undefined {
  try {
    const c = new Chess(fen);
    return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4) || undefined }).san;
  } catch {
    return undefined;
  }
}

const cloneNode = (n: TheoryNode): TheoryNode => ({ ...n, children: n.children.map(cloneNode) });

/** Flags the user's moves the engine or the explorer's results do not support. Returns a copy of the tree. */
export async function checkSoundness(tree: TheoryTree, analyze: AnalyzeFn, o: SoundnessOptions = {}): Promise<SoundnessResult> {
  const depth = o.depth ?? 12;
  const multipv = o.multipv ?? 3;
  const lossLimit = o.engineLossCp ?? 50;
  const copy: TheoryTree = { ...tree, children: tree.children.map(cloneNode) };
  const items: { node: TheoryNode; fen: string }[] = [];
  const walk = (kids: TheoryNode[], fen: string) => {
    for (const n of kids) {
      if (n.by === "me") items.push({ node: n, fen });
      walk(n.children, fenAfter(fen, n.uci));
    }
  };
  walk(copy.children, START_FEN);

  const cache = new Map<string, Promise<EngineLineEval[] | null>>();
  const run = (fen: string, mpv: number) => {
    const key = `${fen.split(" ").slice(0, 4).join(" ")}|${depth}|${mpv}`;
    let p = cache.get(key);
    if (!p) cache.set(key, (p = analyze(fen, { depth, multipv: mpv })));
    return p;
  };

  let checked = 0;
  let stoppedBecause: SoundnessResult["stoppedBecause"] = null;
  for (const { node, fen } of items) {
    // Explorer evidence needs no engine, so it is applied to every move first.
    if (node.scorePct < (o.explorerMaxScorePct ?? 40) && node.games >= (o.explorerMinGames ?? 200)) {
      node.flag = { reasons: ["explorer"] };
    }
    if (stoppedBecause) continue;
    if (o.signal?.aborted) {
      stoppedBecause = "cancelled";
      continue;
    }
    if (o.shouldPause?.()) {
      stoppedBecause = "live-game";
      continue;
    }
    const sign = fen.split(" ")[1] === "w" ? 1 : -1;
    const top = await run(fen, multipv);
    if (!top || !top.length) {
      stoppedBecause = "engine-unavailable";
      continue;
    }
    let mine = top.find((l) => l.uci === node.uci)?.cp;
    if (mine === undefined) {
      const after = await run(fenAfter(fen, node.uci), 1);
      if (!after || !after.length) {
        stoppedBecause = "engine-unavailable";
        continue;
      }
      mine = after[0].cp;
    }
    const best = Math.max(...top.map((l) => sign * l.cp));
    const loss = Math.round(best - sign * mine);
    checked++;
    o.onProgress?.(checked, items.length);
    if (loss > lossLimit) {
      const bestLine = top.find((l) => sign * l.cp === best);
      node.flag = {
        reasons: node.flag ? ["engine", "explorer"] : ["engine"],
        lossCp: loss,
        bestSan: bestLine ? sanOfUci(fen, bestLine.uci) : undefined,
      };
    }
  }
  return { tree: copy, checked, total: items.length, stoppedBecause, flagged: items.filter((i) => i.node.flag).length };
}

// ---- Review helpers (pure) ----

export type NodePath = number[];
export const nodeId = (path: readonly number[]) => path.join(".");

/** A copy of the tree without the branches whose ids (see nodeId) are in `dropped`. Ids refer to the ORIGINAL tree. */
export function applyDrops(tree: TheoryTree, dropped: ReadonlySet<string>): TheoryTree {
  const rec = (kids: TheoryNode[], prefix: number[]): TheoryNode[] =>
    kids.flatMap((n, i) => {
      const path = [...prefix, i];
      if (dropped.has(nodeId(path))) return [];
      return [{ ...n, children: rec(n.children, path) }];
    });
  return { ...tree, children: rec(tree.children, []) };
}

/** Drops trailing opponent moves nobody answers: a line should end on the user's move. */
export function trimOpponentLeaves(kids: TheoryNode[]): TheoryNode[] {
  return kids.flatMap((n) => {
    const children = trimOpponentLeaves(n.children);
    if (n.by === "opponent" && children.length === 0) return [];
    return [{ ...n, children }];
  });
}

export interface ReviewSummary {
  userMoves: number;
  opponentMoves: number;
  lines: number;
  /** Distinct positions (transpositions merged). */
  positions: number;
  /** Markers shown in the review (see nodeMarkers) on the kept moves. Equals what the list renders. */
  flagged: number;
  /** Of `flagged`, how many are "leaves the system" markers. */
  leftSystem: number;
}

export interface NodeMarker {
  kind: "check" | "system";
  text: string;
}

/** The markers the review list shows for a node: soundness flag and/or "leaves the system". One source for the list and the count. */
export function nodeMarkers(n: TheoryNode, family: string): NodeMarker[] {
  const out: NodeMarker[] = [];
  if (n.flag) out.push({ kind: "check", text: flagText(n.flag) });
  if (n.leftSystem) out.push({ kind: "system", text: leftSystemText(family, n) });
  return out;
}

export function leftSystemText(family: string, n: Pick<TheoryNode, "san" | "leftSystem">): string {
  const fam = shortFamily(family);
  return n.leftSystem?.usual
    ? `Leaves the ${fam} here: the usual system move ${n.leftSystem.usual} wasn't a master move; chose ${n.san}`
    : `Leaves the ${fam} here: no system move was a master move; chose ${n.san}`;
}

export function reviewSummary(tree: TheoryTree): ReviewSummary {
  const kids = trimOpponentLeaves(tree.children);
  let userMoves = 0;
  let opponentMoves = 0;
  let lines = 0;
  let flagged = 0;
  let leftSystem = 0;
  const seen = new Set<string>();
  const rec = (ns: TheoryNode[], fen: string) => {
    for (const n of ns) {
      if (n.by === "me") userMoves++;
      else opponentMoves++;
      const markers = nodeMarkers(n, tree.family);
      flagged += markers.length;
      leftSystem += markers.filter((m) => m.kind === "system").length;
      const next = fenAfter(fen, n.uci);
      seen.add(next.split(" ").slice(0, 4).join(" "));
      if (!n.children.length) lines++;
      rec(n.children, next);
    }
  };
  rec(kids, START_FEN);
  return { userMoves, opponentMoves, lines, positions: seen.size, flagged, leftSystem };
}

export interface RenderedRow {
  node: TheoryNode;
  /** True when this node or an ancestor was unticked: it is shown dimmed and its markers are not shown or counted. */
  dropped: boolean;
  markers: NodeMarker[];
}

/** Every row the review list renders (all branches expanded), in order. */
export function renderedRows(tree: TheoryTree, dropped: ReadonlySet<string>): RenderedRow[] {
  const out: RenderedRow[] = [];
  const rec = (ns: TheoryNode[], prefix: number[], parentDropped: boolean) =>
    ns.forEach((n, i) => {
      const path = [...prefix, i];
      const d = parentDropped || dropped.has(nodeId(path));
      out.push({ node: n, dropped: d, markers: d ? [] : nodeMarkers(n, tree.family) });
      rec(n.children, path, d);
    });
  rec(tree.children, [], false);
  return out;
}

const num = (n: number) => n.toLocaleString("en-US");

/** "Bf4 · masters 1,230 games · 58%" */
export function describeMove(n: TheoryNode): string {
  return `${n.san} · ${n.source === "masters" ? "masters" : "Lichess"} ${num(n.games)} games · ${n.scorePct}%`;
}

/** "1. d4" or "1... d5". */
export const plyLabel = (ply: number, san: string) => (ply % 2 === 1 ? `${(ply + 1) / 2}. ${san}` : `${ply / 2}... ${san}`);

export function flagText(f: SoundnessFlag): string {
  const parts: string[] = [];
  if (f.reasons.includes("engine")) parts.push(`engine prefers ${f.bestSan ?? "another move"} by ${((f.lossCp ?? 0) / 100).toFixed(1)}`);
  if (f.reasons.includes("explorer")) parts.push("scores under 40% for you in master games");
  return parts.join("; ");
}

// ---- PGN ----

export interface PgnOptions {
  family: string;
  colour: Colour;
  sources: { userMoves: string; replies: string };
  builtOn: Date | number;
  comments?: boolean;
  maxChars?: number;
}

export interface TheoryPgn {
  pgn: string;
  moves: number;
  truncated: boolean;
  /** Set when the chapter was cut to fit the storage limit (or could not be stored at all). */
  note: string | null;
}

export const chapterTitle = (family: string, colour: Colour) => `${family} (as ${colour === "w" ? "White" : "Black"}) - built from Lichess data`;
export const annotatorText = (s: { userMoves: string; replies: string }) => `Lichess explorer: ${s.userMoves} (your moves), ${s.replies} (replies)`;

function toRec(kids: TheoryNode[], comments: boolean): RecNode[] {
  return kids.map((n) => {
    const rec: RecNode = { san: n.san, children: toRec(n.children, comments) };
    if (comments && n.by === "me") {
      let comment = `${n.source === "masters" ? "masters" : "Lichess"}: ${num(n.games)} games, ${n.scorePct}%`;
      if (n.flag) comment += ` (check: ${flagText(n.flag)})`;
      rec.comment = comment;
    }
    return rec;
  });
}

const countRec = (kids: RecNode[]): number => kids.reduce((s, n) => s + 1 + countRec(n.children), 0);
const dateText = (d: Date | number) => new Date(d).toISOString().slice(0, 10);
const cutDepth = (kids: TheoryNode[], maxPly: number): TheoryNode[] =>
  kids.filter((n) => n.ply <= maxPly).map((n) => ({ ...n, children: cutDepth(n.children, maxPly) }));
const deepest = (ns: TheoryNode[]): number => ns.reduce((m, n) => Math.max(m, n.ply, deepest(n.children)), 0);

/**
 * One chapter (one PGN game) for the repertoire: user moves as the main line, opponent alternatives
 * as variations. Over the storage limit it is cut at a shallower depth (never throws).
 */
export function toRepertoirePgn(tree: TheoryTree, o: PgnOptions): TheoryPgn {
  const limit = o.maxChars ?? MAX_REPERTOIRE_CHARS;
  const meta = {
    event: chapterTitle(o.family, o.colour),
    colour: o.colour,
    course: annotatorText(o.sources),
    chapter: `Built ${dateText(o.builtOn)}`,
  };
  const full = trimOpponentLeaves(tree.children);
  const fullDepth = deepest(full);
  for (let maxPly = fullDepth; maxPly >= 2; maxPly -= maxPly === fullDepth ? 1 : 2) {
    const kids = maxPly === fullDepth ? full : trimOpponentLeaves(cutDepth(full, maxPly));
    const rec = toRec(kids, o.comments ?? true);
    const pgn = toPgn({ startFen: null, children: rec }, meta);
    if (pgn.length <= limit) {
      const truncated = maxPly < fullDepth;
      return {
        pgn,
        moves: countRec(rec),
        truncated,
        note: truncated ? `Partial: the full tree did not fit the repertoire storage limit, so lines are cut at move ${Math.ceil(maxPly / 2)}.` : null,
      };
    }
  }
  return { pgn: "", moves: 0, truncated: true, note: "Partial: even the shortest version does not fit the repertoire storage limit." };
}
