/**
 * Mistake confirmation: a deeper re-search of positions the user is about to drill.
 *
 * Stored analysis (depth 12, MultiPV 2) is NEVER changed by this module, and nothing here feeds the
 * grading, the performance model or the rating estimate. Results live in their own IndexedDB
 * database (`omnichess_confirm`) and only affect which drills are shown and what the drill and the
 * coach say about the engine's best line.
 *
 * Pure parts: `gradeConfirmed`, `classifyConfirm`, `buildConfirmResult`. The search itself
 * (`confirmMistake`) takes an injected `analyze`, so tests never need the real engine.
 */
import { Chess } from "chess.js";
import { gradeMove, type Score } from "../engine/grading";
import type { SearchOptions, SearchResult } from "../engine/stockfishService";
import type { MoveGrade } from "../types/chess";

export const CONFIRM_DEPTH = 18;
export const CONFIRM_MULTIPV = 3;
/** Per-position time cap: a search ends at depth 18 or after this long, whichever comes first. */
export const CONFIRM_MOVETIME_MS = 1500;
/** A search that stopped shallower than this (time cap on a slow device) is not "deeper" than the stored depth 12, so it is not used. */
export const MIN_CONFIRM_DEPTH = 14;
/** Drop below this on the deeper search means the original flag was noise. */
export const SOFTENED_BELOW = 0.05;
/** The played move counts as "the engine's choice" when top-1, or top-2 and within this win-chance of the best. */
export const REVERSED_WITHIN = 0.02;

export type ConfirmStatus = "confirmed" | "softened" | "reversed";
/** `unchecked` is simply the absence of a stored result. */
export type ConfirmState = ConfirmStatus | "unchecked";

export interface ConfirmResult {
  /** `${gameId}#${ply}`, the same id a drill has. */
  id: string;
  gameId: string;
  ply: number;
  /** Position BEFORE the played move. */
  fen: string;
  depth: number;
  bestUci: string;
  bestSan: string;
  bestLineSan: string[];
  /** White POV. */
  bestScore: Score;
  playedScore: Score;
  /** 1-based rank of the played move among the deeper top lines; null when it was not in them (after-search used). */
  playedRank: number | null;
  /** Mover's win-chance drop on the deeper search (0..1). */
  confirmedDrop: number;
  confirmedGrade: MoveGrade;
  status: ConfirmStatus;
  /** Engine version string, e.g. "Stockfish 19 Lite WASM". */
  engine: string;
  checkedAt: number;
}

export interface ConfirmTarget {
  id: string;
  gameId: string;
  ply: number;
  fen: string;
  color: "w" | "b";
  playedSan: string;
}

/** Confirmed grade from the deeper scores, with the same thresholds as grading.ts (mistake 0.10, blunder 0.15, missed_win rule). */
export function gradeConfirmed(color: "w" | "b", best: Score, played: Score, playedBest: boolean): { grade: MoveGrade; drop: number } {
  const { grade, drop } = gradeMove({ color, before: best, after: played, playedBest, materialBefore: 0 });
  return { grade, drop };
}

/** reversed: the engine itself picks the played move. softened: drop < 0.05. Otherwise confirmed. */
export function classifyConfirm(drop: number, playedRank: number | null): ConfirmStatus {
  if (playedRank === 1 || (playedRank !== null && playedRank <= 2 && drop <= REVERSED_WITHIN)) return "reversed";
  if (drop < SOFTENED_BELOW) return "softened";
  return "confirmed";
}

/** The played move in UCI, from the position before it. Null when the SAN is not legal there. */
export function playedUciFromSan(fen: string, san: string): string | null {
  try {
    const m = new Chess(fen).move(san);
    return m.from + m.to + (m.promotion ?? "");
  } catch {
    return null;
  }
}

function fenAfterMove(fen: string, san: string): string | null {
  try {
    const g = new Chess(fen);
    g.move(san);
    return g.fen();
  } catch {
    return null;
  }
}

/** Assemble a result from the deeper searches. Pure. Null when the searches carry no usable lines. */
export function buildConfirmResult(
  target: ConfirmTarget,
  before: Pick<SearchResult, "lines" | "bestMoveUci" | "bestMoveSan" | "depth">,
  playedUci: string,
  afterScore: Score | null,
  engine: string,
  checkedAt: number,
): ConfirmResult | null {
  const top = before.lines[0];
  if (!top) return null;
  const idx = before.lines.findIndex((l) => l.pvUci[0] === playedUci);
  const playedRank = idx >= 0 ? idx + 1 : null;
  const playedScore = idx >= 0 ? before.lines[idx].score : afterScore;
  if (!playedScore) return null;
  const { grade, drop } = gradeConfirmed(target.color, top.score, playedScore, playedRank === 1);
  return {
    id: target.id,
    gameId: target.gameId,
    ply: target.ply,
    fen: target.fen,
    depth: Math.min(before.depth || CONFIRM_DEPTH, CONFIRM_DEPTH),
    bestUci: top.pvUci[0] ?? before.bestMoveUci,
    bestSan: top.pvSan[0] ?? before.bestMoveSan,
    bestLineSan: top.pvSan.slice(0, 8),
    bestScore: top.score,
    playedScore,
    playedRank,
    confirmedDrop: drop,
    confirmedGrade: grade,
    status: classifyConfirm(drop, playedRank),
    engine,
    checkedAt,
  };
}

export type AnalyzeFn = (fen: string, opts: SearchOptions, o: { priority: "high" | "low"; key?: string }) => Promise<SearchResult>;

export const CONFIRM_KEY = "confirm-search";

/**
 * Re-search one mistake: the position before the move (MultiPV 3); if the played move is not among
 * the top 3, also the position after it. Both at low priority under one cancel key. Returns null
 * when the engine is unavailable or a search was cancelled; never falls back to another engine.
 */
export async function confirmMistake(analyze: AnalyzeFn, target: ConfirmTarget, engine: string, now: number): Promise<ConfirmResult | null> {
  const playedUci = playedUciFromSan(target.fen, target.playedSan);
  const afterFen = fenAfterMove(target.fen, target.playedSan);
  if (!playedUci || !afterFen) return null;
  const opts: SearchOptions = { depth: CONFIRM_DEPTH, movetime: CONFIRM_MOVETIME_MS, multipv: CONFIRM_MULTIPV };
  const before = await analyze(target.fen, opts, { priority: "low", key: CONFIRM_KEY });
  if (before.source !== "stockfish" || !before.lines.length || before.fen !== target.fen || before.depth < MIN_CONFIRM_DEPTH) return null;
  let afterScore: Score | null = null;
  if (!before.lines.some((l) => l.pvUci[0] === playedUci)) {
    const after = await analyze(afterFen, { ...opts, multipv: 1 }, { priority: "low", key: CONFIRM_KEY });
    if (after.source !== "stockfish" || !after.lines[0] || after.depth < MIN_CONFIRM_DEPTH - 1) return null;
    afterScore = after.lines[0].score;
  }
  return buildConfirmResult(target, before, playedUci, afterScore, engine, now);
}

/** Ids whose drills should be hidden by default (the deeper search says they are not real mistakes). */
export function hiddenIds(results: ReadonlyMap<string, ConfirmResult>): Set<string> {
  const out = new Set<string>();
  for (const r of results.values()) if (r.status === "softened" || r.status === "reversed") out.add(r.id);
  return out;
}

export const NOT_REALLY_A_MISTAKE = "Re-checked deeper: not really a mistake";

// ---- Storage ----

export interface ConfirmStore {
  all(): Promise<ConfirmResult[]>;
  put(r: ConfirmResult): Promise<void>;
}

export function memoryConfirmStore(): ConfirmStore {
  const m = new Map<string, ConfirmResult>();
  return {
    async all() {
      return [...m.values()].map((r) => ({ ...r }));
    },
    async put(r) {
      m.set(r.id, { ...r });
    },
  };
}

const DB_NAME = "omnichess_confirm";
const STORE = "results";

export function idbConfirmStore(): ConfirmStore {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = () => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
    return dbPromise;
  };
  const run = <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> =>
    open().then(
      (db) =>
        new Promise<T | undefined>((resolve, reject) => {
          const t = db.transaction(STORE, mode);
          const req = fn(t.objectStore(STORE));
          t.oncomplete = () => resolve(req ? req.result : undefined);
          t.onerror = () => reject(t.error);
          t.onabort = () => reject(t.error);
        }),
    );
  return {
    async all() {
      return (await run<ConfirmResult[]>("readonly", (s) => s.getAll())) ?? [];
    },
    async put(r) {
      await run("readwrite", (s) => {
        s.put(r);
      });
    },
  };
}

/** Check a stored row (unknown shape); null when it is not a usable result. */
export function parseConfirmResult(raw: unknown): ConfirmResult | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const status = r.status === "confirmed" || r.status === "softened" || r.status === "reversed" ? r.status : null;
  if (!status || typeof r.id !== "string" || !r.id || typeof r.fen !== "string" || typeof r.confirmedDrop !== "number") return null;
  if (typeof r.bestSan !== "string" || !Array.isArray(r.bestLineSan)) return null;
  return r as unknown as ConfirmResult;
}

export function createConfirmLog(store: ConfirmStore) {
  let cache: Map<string, ConfirmResult> = new Map();
  let loaded: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((fn) => fn());
  const load = () => {
    loaded ??= store
      .all()
      .then((rows) => {
        const next = new Map(cache);
        for (const row of rows) {
          const r = parseConfirmResult(row);
          if (r && !next.has(r.id)) next.set(r.id, r);
        }
        cache = next;
      })
      .catch((e) => {
        console.warn("[confirm] could not read stored results", e);
      });
    return loaded;
  };
  return {
    /** Resolves once stored results are in memory. */
    ready: load,
    /** Current results, synchronously (empty until `ready`). A new Map per change, so it is safe as a React dependency. */
    snapshot(): ReadonlyMap<string, ConfirmResult> {
      return cache;
    },
    async put(r: ConfirmResult): Promise<void> {
      await load();
      const next = new Map(cache);
      next.set(r.id, r);
      cache = next;
      emit();
      try {
        await store.put(r);
      } catch (e) {
        console.warn("[confirm] could not save result", e);
      }
    },
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export type ConfirmLog = ReturnType<typeof createConfirmLog>;

export const confirmLog: ConfirmLog = createConfirmLog(typeof indexedDB !== "undefined" ? idbConfirmStore() : memoryConfirmStore());
