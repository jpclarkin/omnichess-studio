/**
 * Record-a-line model: a tree of moves (with variations) built by playing them on a
 * board, turned into ONE PGN game per chapter and appended to the stored repertoire
 * text for a colour. Pure; the repertoire format stays plain PGN (see repertoire.ts),
 * so nothing here changes a stored shape. Nothing here reads or writes games.
 */
import { Chess } from "chess.js";
import { MAX_REPERTOIRE_CHARS } from "./repertoire";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const IMPORTED_CHAPTER = "Imported lines";

export interface RecNode {
  san: string;
  /** children[0] is the main continuation; the rest are variations. */
  children: RecNode[];
  comment?: string;
}

export interface RecTree {
  /** null = the standard starting position. */
  startFen: string | null;
  children: RecNode[];
}

/** Child indices from the root; [] is the start position. */
export type Path = number[];

export type MoveInput = string | { from: string; to: string; promotion?: string };

export const createTree = (startFen: string | null = null): RecTree => ({ startFen, children: [] });

export function isValidFen(fen: string): boolean {
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}

const kidsAt = (tree: RecTree, path: Path): RecNode[] | null => {
  let kids = tree.children;
  for (const i of path) {
    const n = kids[i];
    if (!n) return null;
    kids = n.children;
  }
  return kids;
};

/** The node at `path` (null for the root or an invalid path). */
export function nodeAt(tree: RecTree, path: Path): RecNode | null {
  if (!path.length) return null;
  const kids = kidsAt(tree, path.slice(0, -1));
  return kids?.[path[path.length - 1]] ?? null;
}

export const isValidPath = (tree: RecTree, path: Path) => path.length === 0 || nodeAt(tree, path) !== null;

export const samePath = (a: Path, b: Path) => a.length === b.length && a.every((v, i) => v === b[i]);

/** SAN moves from the start to `path`. */
export function sansAlong(tree: RecTree, path: Path): string[] {
  const out: string[] = [];
  let kids = tree.children;
  for (const i of path) {
    const n = kids[i];
    if (!n) break;
    out.push(n.san);
    kids = n.children;
  }
  return out;
}

export const DEFAULT_NAME_PLIES = 6;

/**
 * Name used when the Line name field is empty: the opening's name when one is known, else
 * "Line: 1.e4 e5 2.Nf3" (the first 6 plies of the main line). Empty when fewer than 2 plies exist.
 */
export function defaultLineName(tree: RecTree, openingName?: string | null): string {
  const sans = sansAlong(tree, endOfLine(tree, []));
  if (sans.length < 2) return "";
  if (openingName && !tree.startFen) return openingName;
  let moveNo = 1;
  let white = true;
  if (tree.startFen) {
    const f = tree.startFen.split(" ");
    white = f[1] !== "b";
    moveNo = Number(f[5]) || 1;
  }
  const parts: string[] = [];
  sans.slice(0, DEFAULT_NAME_PLIES).forEach((san, i) => {
    if (white) parts.push(`${moveNo}.${san}`);
    else parts.push(i === 0 ? `${moveNo}...${san}` : san);
    if (!white) moveNo++;
    white = !white;
  });
  return `Line: ${parts.join(" ")}`;
}

/** Position after the moves along `path`. */
export function fenAt(tree: RecTree, path: Path): string {
  const chess = new Chess(tree.startFen ?? undefined);
  for (const san of sansAlong(tree, path)) chess.move(san);
  return chess.fen();
}

/** The last move (from/to squares) along `path`, for highlighting. */
export function lastMoveAt(tree: RecTree, path: Path): { from: string; to: string } | null {
  const sans = sansAlong(tree, path);
  if (!sans.length) return null;
  const chess = new Chess(tree.startFen ?? undefined);
  let m: { from: string; to: string } | null = null;
  for (const san of sans) {
    const mv = chess.move(san);
    m = { from: mv.from, to: mv.to };
  }
  return m;
}

/** Replace the children list at `parentPath` immutably. */
function withKids(tree: RecTree, parentPath: Path, fn: (kids: RecNode[]) => RecNode[]): RecTree {
  const rec = (kids: RecNode[], depth: number): RecNode[] => {
    if (depth === parentPath.length) return fn(kids);
    const i = parentPath[depth];
    return kids.map((n, j) => (j === i ? { ...n, children: rec(n.children, depth + 1) } : n));
  };
  return { ...tree, children: rec(tree.children, 0) };
}

export interface PlayResult {
  tree: RecTree;
  path: Path;
  /** Set when the move was illegal; tree and path are unchanged. */
  error: string | null;
}

/**
 * Play a legal move at the cursor. If the cursor is at a leaf this continues the
 * line; otherwise it becomes a variation (or, if the same move already follows
 * the cursor, the cursor just moves onto it).
 */
export function playMove(tree: RecTree, path: Path, move: MoveInput): PlayResult {
  if (!isValidPath(tree, path)) return { tree, path, error: "That position is no longer in the line." };
  let san: string;
  try {
    const chess = new Chess(fenAt(tree, path));
    san = chess.move(move).san;
  } catch {
    return { tree, path, error: "Illegal move." };
  }
  const kids = kidsAt(tree, path) ?? [];
  const existing = kids.findIndex((k) => k.san === san);
  if (existing >= 0) return { tree, path: [...path, existing], error: null };
  return { tree: withKids(tree, path, (k) => [...k, { san, children: [] }]), path: [...path, kids.length], error: null };
}

/** Remove the move at the cursor and everything after it ("delete from here"). Cursor moves to the parent. */
export function deleteFromHere(tree: RecTree, path: Path): { tree: RecTree; path: Path } {
  if (!path.length || !nodeAt(tree, path)) return { tree, path };
  const parent = path.slice(0, -1);
  const idx = path[path.length - 1];
  return { tree: withKids(tree, parent, (k) => k.filter((_, i) => i !== idx)), path: parent };
}

/** Follow the main line from `path` to its end. */
export function endOfLine(tree: RecTree, path: Path): Path {
  const p = [...path];
  for (;;) {
    const kids = kidsAt(tree, p);
    if (!kids || !kids.length) return p;
    p.push(0);
  }
}

/** Undo the last move of the line the cursor is on: removes the leaf at the end of its main continuation. */
export function undoLast(tree: RecTree, path: Path): { tree: RecTree; path: Path } {
  const end = endOfLine(tree, isValidPath(tree, path) ? path : []);
  const r = deleteFromHere(tree, end);
  // Keep the cursor where it was if it is still valid (it is a prefix of `end`).
  return { tree: r.tree, path: isValidPath(r.tree, path) ? path : r.path };
}

export const goTo = (tree: RecTree, path: Path): Path => (isValidPath(tree, path) ? path : []);
export const pathPrev = (path: Path): Path => path.slice(0, -1);
export const pathNext = (tree: RecTree, path: Path): Path => ((kidsAt(tree, path)?.length ?? 0) > 0 ? [...path, 0] : path);

/** Make the variation at `path` the main continuation of its parent. */
export function promoteVariation(tree: RecTree, path: Path): { tree: RecTree; path: Path } {
  if (!path.length || !nodeAt(tree, path)) return { tree, path };
  const idx = path[path.length - 1];
  if (idx === 0) return { tree, path };
  const parent = path.slice(0, -1);
  return {
    tree: withKids(tree, parent, (k) => [k[idx], ...k.filter((_, i) => i !== idx)]),
    path: [...parent, 0],
  };
}

export function setComment(tree: RecTree, path: Path, comment: string): RecTree {
  if (!path.length || !nodeAt(tree, path)) return tree;
  const parent = path.slice(0, -1);
  const idx = path[path.length - 1];
  const text = comment.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
  return withKids(tree, parent, (k) =>
    k.map((n, i) => {
      if (i !== idx) return n;
      const { comment: _old, ...rest } = n;
      void _old;
      return text ? { ...rest, comment: text } : rest;
    }),
  );
}

/** Number of recorded moves (plies) in the whole tree. */
export function countMoves(tree: RecTree): number {
  const rec = (kids: RecNode[]): number => kids.reduce((s, n) => s + 1 + rec(n.children), 0);
  return rec(tree.children);
}

/** Every distinct line, root to leaf, as SAN lists. */
export function leafLines(tree: RecTree): string[][] {
  const out: string[][] = [];
  const rec = (kids: RecNode[], acc: string[]) => {
    for (const n of kids) {
      const next = [...acc, n.san];
      if (n.children.length) rec(n.children, next);
      else out.push(next);
    }
  };
  rec(tree.children, []);
  return out;
}

// ---- PGN out ----

export interface PgnMeta {
  event: string;
  colour: "w" | "b";
  course?: string;
  chapter?: string;
  site?: string;
}

const hdr = (k: string, v: string) => `[${k} "${v.replace(/[\r\n]+/g, " ").replace(/\\/g, "").replace(/"/g, "'").trim()}"]`;

export function toPgn(tree: RecTree, meta: PgnMeta): string {
  const startTurn = new Chess(tree.startFen ?? undefined).turn();
  const startNum = Number((tree.startFen ?? START_FEN).split(/\s+/)[5]) || 1;
  const offset = startTurn === "b" ? 1 : 0;

  const token = (san: string, ply: number, force: boolean) => {
    const p = ply + offset;
    const num = startNum + Math.floor(p / 2);
    if (p % 2 === 0) return `${num}. ${san}`;
    return force ? `${num}... ${san}` : san;
  };
  const line = (kids: RecNode[], ply: number, force: boolean): string[] => {
    if (!kids.length) return [];
    const [main, ...alts] = kids;
    const t = [token(main.san, ply, force)];
    if (main.comment) t.push(`{${main.comment.replace(/[{}]/g, "")}}`);
    for (const alt of alts) t.push(`(${line([alt], ply, true).join(" ")})`);
    t.push(...line(main.children, ply + 1, alts.length > 0 || !!main.comment));
    return t;
  };

  const me = "Repertoire";
  const headers = [
    hdr("Event", meta.event || meta.chapter || "Recorded line"),
    hdr("Site", meta.site || "OmniChess Studio"),
    hdr("White", meta.colour === "w" ? me : "Opponent"),
    hdr("Black", meta.colour === "b" ? me : "Opponent"),
    ...(meta.course?.trim() ? [hdr("Annotator", meta.course)] : []),
    ...(meta.chapter?.trim() ? [hdr("Round", meta.chapter)] : []),
    hdr("Result", "*"),
    ...(tree.startFen ? [hdr("SetUp", "1"), hdr("FEN", tree.startFen)] : []),
  ];
  return `${headers.join("\n")}\n\n${[...line(tree.children, 0, true), "*"].join(" ")}\n`;
}

// ---- PGN in ----

export interface FromPgn {
  tree: RecTree;
  event: string;
  course: string;
  errors: string[];
}

const header = (src: string, name: string) => new RegExp(`^\\s*\\[${name}\\s+"([^"]*)"\\s*\\]`, "im").exec(src)?.[1] ?? "";

/** Read ONE game (the first in `text`) back into a tree, with the same variation rules as parseRepertoire. */
export function fromPgn(text: string): FromPgn {
  const src = splitChunks(text)[0]?.text ?? text;
  const errors: string[] = [];
  const fenHeader = header(src, "FEN");
  let startFen: string | null = null;
  if (fenHeader) {
    if (isValidFen(fenHeader)) startFen = fenHeader;
    else errors.push("Unreadable [FEN] header.");
  }
  let tree = createTree(startFen);
  const body = src.replace(/^\s*\[.*\]\s*$/gm, " ").replace(/;[^\n]*/g, " ");
  const tokens = body.match(/\{[^}]*\}|\(|\)|[^\s(){}]+/g) ?? [];

  let cur: Path = [];
  let prev: Path = []; // where the last move was played from: a "(" branches off here
  const stack: { cur: Path; prev: Path; broken: boolean }[] = [];
  let broken = false;
  for (const raw of tokens) {
    if (raw.startsWith("{")) {
      if (!broken && cur.length) tree = setComment(tree, cur, raw.slice(1, -1));
      continue;
    }
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(raw)) {
      cur = prev = [];
      stack.length = 0;
      broken = false;
      continue;
    }
    if (raw === "(") {
      stack.push({ cur, prev, broken });
      cur = prev;
      broken = false;
      continue;
    }
    if (raw === ")") {
      const top = stack.pop();
      if (top) ({ cur, prev, broken } = top);
      continue;
    }
    if (broken || raw.startsWith("$")) continue;
    const san = raw
      .replace(/^\d+\.+/, "")
      .replace(/[?!]+$/, "")
      .replace(/^0-0-0$/, "O-O-O")
      .replace(/^0-0$/, "O-O");
    if (!san) continue;
    const r = playMove(tree, cur, san);
    if (r.error) {
      if (errors.length < 10) errors.push(`Illegal or unreadable move "${raw}"`);
      broken = true;
      prev = cur;
      continue;
    }
    tree = r.tree;
    prev = cur;
    cur = r.path;
  }
  return { tree, event: header(src, "Event"), course: header(src, "Annotator"), errors };
}

// ---- Chapters inside stored repertoire text ----

interface Chunk {
  text: string;
  start: number;
  end: number;
}

/** Split exactly like parseRepertoire's splitGames (at each `[Event` header line), keeping offsets. */
function splitChunks(stored: string): Chunk[] {
  const starts = [...stored.matchAll(/^\[Event\s/gm)].map((m) => m.index ?? 0);
  const cuts = starts.length ? (starts[0] > 0 ? [0, ...starts] : starts) : [0];
  const chunks: Chunk[] = [];
  cuts.forEach((s, i) => {
    const e = i + 1 < cuts.length ? cuts[i + 1] : stored.length;
    const text = stored.slice(s, e);
    if (text.trim()) chunks.push({ text: text.trim(), start: s, end: e });
  });
  return chunks;
}

export interface Chapter {
  index: number;
  event: string;
  course: string;
  moves: number;
  lines: number;
  startOffset: number;
  endOffset: number;
}

export function listChapters(stored: string): Chapter[] {
  return splitChunks(stored).map((c, index) => {
    const g = fromPgn(c.text);
    return {
      index,
      event: g.event || IMPORTED_CHAPTER,
      course: g.course,
      moves: countMoves(g.tree),
      lines: leafLines(g.tree).length,
      startOffset: c.start,
      endOffset: c.end,
    };
  });
}

/** Movetext with headers, comments and whitespace removed: two chapters with the same value are the same lines. */
export function movetextKey(pgn: string): string {
  return pgn
    .replace(/^\s*\[.*\]\s*$/gm, " ")
    .replace(/\{[^}]*\}/g, " ")
    .replace(/\$\d+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface ChapterEdit {
  /** The new stored text (the old text, unchanged, if `error` is set or a duplicate was found). */
  text: string;
  error: string | null;
  /** Index of an existing chapter with identical movetext (nothing was added unless allowDuplicate). */
  duplicate: number | null;
}

const TOO_BIG = "That would make the repertoire too large to store in the browser (about 1.5 MB max).";

const join = (parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join("\n\n") + (parts.some((p) => p.trim()) ? "\n" : "");

export function appendChapter(stored: string, chapterPgn: string, opts: { allowDuplicate?: boolean } = {}): ChapterEdit {
  const chapter = chapterPgn.trim();
  if (!chapter) return { text: stored, error: "Nothing to save.", duplicate: null };
  const key = movetextKey(chapter);
  const dup = splitChunks(stored).findIndex((c) => movetextKey(c.text) === key);
  if (dup >= 0 && !opts.allowDuplicate) return { text: stored, error: null, duplicate: dup };
  const text = stored.trim() ? `${stored.trimEnd()}\n\n${chapter}\n` : `${chapter}\n`;
  if (text.length > MAX_REPERTOIRE_CHARS) return { text: stored, error: TOO_BIG, duplicate: null };
  return { text, error: null, duplicate: dup >= 0 ? dup : null };
}

export function removeChapter(stored: string, index: number): ChapterEdit {
  const chunks = splitChunks(stored);
  if (!chunks[index]) return { text: stored, error: "That chapter no longer exists.", duplicate: null };
  return { text: join(chunks.filter((_, i) => i !== index).map((c) => c.text)), error: null, duplicate: null };
}

export function replaceChapter(stored: string, index: number, chapterPgn: string): ChapterEdit {
  const chunks = splitChunks(stored);
  if (!chunks[index]) return { text: stored, error: "That chapter no longer exists.", duplicate: null };
  if (!chapterPgn.trim()) return { text: stored, error: "Nothing to save.", duplicate: null };
  const text = join(chunks.map((c, i) => (i === index ? chapterPgn : c.text)));
  if (text.length > MAX_REPERTOIRE_CHARS) return { text: stored, error: TOO_BIG, duplicate: null };
  return { text, error: null, duplicate: null };
}

/** The saved text of chapter `index` (for Edit). */
export function chapterText(stored: string, index: number): string | null {
  return splitChunks(stored)[index]?.text ?? null;
}
