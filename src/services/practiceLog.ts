/**
 * Practice log: an append-only, local record of what the user practised (drill and
 * puzzle attempts, plan tasks ticked, bot games, plan builds, difficulty feedback).
 * Later phases read it to adapt the coaching; today it only records.
 *
 * Stored in IndexedDB (its own database, so the games archive's schema is untouched);
 * falls back to memory when IndexedDB is unavailable. Optionally mirrored to the user's
 * own Supabase project by practiceSync.ts. Recording never throws and never blocks.
 */

export interface DrillAttemptPayload { drillId: string; correct: boolean; firstTry: boolean; hintsUsed: number; ms: number; revealed: boolean; /** Set for repertoire drills (ids start `rep:`). */ source?: "repertoire" }
export interface TaskDonePayload { taskId: string; done: boolean; weekKey: string; kind: string; focusId: string }
export interface BotGamePayload { botId: string; elo?: number; result: "win" | "loss" | "draw"; plies: number; timeControl: string; source?: "play_it_out"; startFen?: string; drillId?: string;
  /** The user ended an endgame practice game by claiming a tablebase-proven win/draw (not played out to the end). */
  claimed?: true }
export interface PuzzleAttemptPayload { puzzleId: string; correct: boolean; hintsUsed: number; ms: number; theme: string; rating: number }
export interface EngineMatchPayload { matched: boolean; strict: boolean; goal: number; streak: number; source: "game" | "puzzle" | "opening"; phase: "opening" | "middlegame" | "endgame"; ms: number; /** 1-based position in the Engine match sequence. */ seqIndex?: number; /** Side to move for this guess. */ side?: "w" | "b"; /** "calc": one submitted Calculate-the-line round (one event per line). */ mode?: "calc"; /** Calculate the line: plies entered. */ len?: number; /** Calculate the line: unbroken run of matched plies from ply 1. */ run?: number }
export interface EvalGuessPayload {
  mode: "quick" | "precise";
  /** Actual band, -3 (Black winning) .. 3 (White winning). */
  band?: number;
  guessedBand?: number;
  /** Precise mode: the guess in pawns, White's view. */
  guessPawns?: number;
  /** Engine eval in pawns, White's view (mates clamped to +-10). */
  truthPawns: number;
  result: "correct" | "close" | "off" | "hit" | "miss";
  streak: number;
  source: "game" | "puzzle" | "opening";
  phase: "opening" | "middlegame" | "endgame";
  ms: number;
}
export interface PlanBuiltPayload { weekKey: string; focusIds: string[] }
export interface FeedbackPayload { target: "drill" | "task"; id: string; value: "too_easy" | "too_hard" | "ok" }

export interface PracticePayloads {
  drill_attempt: DrillAttemptPayload;
  task_done: TaskDonePayload;
  bot_game: BotGamePayload;
  puzzle_attempt: PuzzleAttemptPayload;
  engine_match: EngineMatchPayload;
  eval_guess: EvalGuessPayload;
  plan_built: PlanBuiltPayload;
  feedback: FeedbackPayload;
}
export type PracticeKind = keyof PracticePayloads;
export const PRACTICE_KINDS: PracticeKind[] = ["drill_attempt", "task_done", "bot_game", "puzzle_attempt", "engine_match", "eval_guess", "plan_built", "feedback"];

export interface PracticeEvent<K extends PracticeKind = PracticeKind> {
  /** Client-generated; also the primary key in the cloud, so uploads are idempotent. */
  id: string;
  kind: K;
  /** ms since epoch when it happened. */
  at: number;
  payload: PracticePayloads[K];
}

/** An event as kept locally: `sent` once the cloud has it (or it came from the cloud). */
export type StoredPracticeEvent = PracticeEvent & { sent?: boolean };

/** Local cap on stored events; the oldest already-uploaded ones go first. */
export const MAX_LOCAL_EVENTS = 20000;
const COMPACT_TO = 0.9;
const MAX_TEXT = 200;
const MAX_MS = 60 * 60 * 1000;

const text = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.slice(0, max) : "");
const bool = (v: unknown) => v === true;
const count = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0);
const RESULTS = ["win", "loss", "draw"] as const;
const MATCH_SOURCES = ["game", "puzzle", "opening"] as const;
const MATCH_PHASES = ["opening", "middlegame", "endgame"] as const;
const EVAL_RESULTS = ["correct", "close", "off", "hit", "miss"] as const;
const signed = (v: unknown, max: number, dp: number) => (typeof v === "number" && Number.isFinite(v) ? Math.round(Math.max(-max, Math.min(max, v)) * 10 ** dp) / 10 ** dp : null);
const FEEDBACK = ["too_easy", "too_hard", "ok"] as const;

/**
 * Clean a payload for its kind: strings trimmed to length, numbers clamped, unknown fields dropped.
 * Returns null when a required identifier is missing, so junk is never stored.
 */
export function shapePayload<K extends PracticeKind>(kind: K, raw: PracticePayloads[K]): PracticePayloads[K] | null {
  const p = raw as unknown as Record<string, unknown>;
  const out = (v: unknown) => v as PracticePayloads[K];
  switch (kind) {
    case "drill_attempt": {
      const drillId = text(p.drillId);
      if (!drillId) return null;
      const body: DrillAttemptPayload = { drillId, correct: bool(p.correct), firstTry: bool(p.firstTry), hintsUsed: count(p.hintsUsed, 3), ms: count(p.ms, MAX_MS), revealed: bool(p.revealed) };
      if (p.source === "repertoire") body.source = "repertoire";
      return out(body);
    }
    case "task_done": {
      const taskId = text(p.taskId);
      if (!taskId) return null;
      return out({ taskId, done: bool(p.done), weekKey: text(p.weekKey, 20), kind: text(p.kind, 40), focusId: text(p.focusId, 60) });
    }
    case "bot_game": {
      const botId = text(p.botId);
      const result = RESULTS.find((r) => r === p.result);
      if (!botId || !result) return null;
      const body: BotGamePayload = { botId, result, plies: count(p.plies, 1000), timeControl: text(p.timeControl, 40) };
      if (typeof p.elo === "number" && Number.isFinite(p.elo)) body.elo = count(p.elo, 4000);
      if (p.claimed === true) body.claimed = true;
      if (p.source === "play_it_out") {
        body.source = "play_it_out";
        const startFen = text(p.startFen, 16);
        const drillId = text(p.drillId, 200);
        if (startFen) body.startFen = startFen;
        if (drillId) body.drillId = drillId;
      }
      return out(body);
    }
    case "puzzle_attempt": {
      const puzzleId = text(p.puzzleId);
      if (!puzzleId) return null;
      return out({ puzzleId, correct: bool(p.correct), hintsUsed: count(p.hintsUsed, 3), ms: count(p.ms, MAX_MS), theme: text(p.theme, 80), rating: count(p.rating, 4000) });
    }
    case "engine_match": {
      const source = MATCH_SOURCES.find((v) => v === p.source);
      const phase = MATCH_PHASES.find((v) => v === p.phase);
      if (!source || !phase) return null;
      const body: EngineMatchPayload = { matched: bool(p.matched), strict: bool(p.strict), goal: count(p.goal, 10), streak: count(p.streak, 1000), source, phase, ms: count(p.ms, MAX_MS) };
      if (typeof p.seqIndex === "number" && Number.isFinite(p.seqIndex)) body.seqIndex = Math.max(1, count(p.seqIndex, 99));
      if (p.side === "w" || p.side === "b") body.side = p.side;
      if (p.mode === "calc") {
        body.mode = "calc";
        if (typeof p.len === "number" && Number.isFinite(p.len)) body.len = Math.max(1, count(p.len, 7));
        if (typeof p.run === "number" && Number.isFinite(p.run)) body.run = count(p.run, 7);
      }
      return out(body);
    }
    case "eval_guess": {
      const source = MATCH_SOURCES.find((v) => v === p.source);
      const phase = MATCH_PHASES.find((v) => v === p.phase);
      const result = EVAL_RESULTS.find((v) => v === p.result);
      const truthPawns = signed(p.truthPawns, 10, 2);
      if (!source || !phase || !result || truthPawns === null) return null;
      const body: EvalGuessPayload = { mode: p.mode === "precise" ? "precise" : "quick", truthPawns, result, streak: count(p.streak, 1000), source, phase, ms: count(p.ms, MAX_MS) };
      const band = signed(p.band, 3, 0);
      const guessedBand = signed(p.guessedBand, 3, 0);
      const guessPawns = signed(p.guessPawns, 8, 1);
      if (band !== null) body.band = band;
      if (guessedBand !== null) body.guessedBand = guessedBand;
      if (guessPawns !== null) body.guessPawns = guessPawns;
      return out(body);
    }
    case "plan_built": {
      const weekKey = text(p.weekKey, 20);
      if (!weekKey) return null;
      const focusIds = Array.isArray(p.focusIds) ? p.focusIds.slice(0, 10).map((f) => text(f, 60)).filter(Boolean) : [];
      return out({ weekKey, focusIds });
    }
    case "feedback": {
      const id = text(p.id);
      const value = FEEDBACK.find((v) => v === p.value);
      const target = p.target === "task" ? "task" : p.target === "drill" ? "drill" : null;
      if (!id || !value || !target) return null;
      return out({ target, id, value });
    }
    default:
      return null;
  }
}

/** Build an event with a fresh id and timestamp. Null when the payload is unusable. */
export function makeEvent<K extends PracticeKind>(
  kind: K,
  payload: PracticePayloads[K],
  now: number = Date.now(),
  id: string = newEventId(),
): PracticeEvent<K> | null {
  if (!PRACTICE_KINDS.includes(kind)) return null;
  const shaped = shapePayload(kind, payload);
  return shaped ? { id, kind, at: now, payload: shaped } : null;
}

/** Check a stored or cloud event (unknown shape) and return a clean copy, or null. */
export function parseEvent(raw: unknown): PracticeEvent | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const kind = PRACTICE_KINDS.find((k) => k === r.kind);
  if (!kind || typeof r.id !== "string" || !r.id || r.id.length > 64) return null;
  if (typeof r.at !== "number" || !Number.isFinite(r.at) || r.at <= 0) return null;
  const payload = shapePayload(kind, r.payload as never);
  return payload ? ({ id: r.id, kind, at: r.at, payload } as PracticeEvent) : null;
}

export function newEventId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  // Fallback: a v4-shaped id from Math.random (the cloud column is a uuid).
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Rolling compaction: when over `cap`, drop the oldest events until about 90% of the cap
 * remain. Events the cloud has not received yet are dropped only after every uploaded one.
 * Returns the ids to delete (empty when under the cap).
 */
export function compactionIds(events: { id: string; at: number; sent?: boolean }[], cap: number = MAX_LOCAL_EVENTS): string[] {
  if (events.length <= cap) return [];
  const target = Math.floor(cap * COMPACT_TO);
  const drop = events.length - target;
  const oldestFirst = [...events].sort((a, b) => Number(!!b.sent) - Number(!!a.sent) || a.at - b.at || (a.id < b.id ? -1 : 1));
  return oldestFirst.slice(0, drop).map((e) => e.id);
}

// ---- Storage backends ----

export interface PracticeStore {
  all(): Promise<StoredPracticeEvent[]>;
  putMany(events: StoredPracticeEvent[]): Promise<void>;
  deleteMany(ids: string[]): Promise<void>;
}

export function memoryStore(): PracticeStore {
  const m = new Map<string, StoredPracticeEvent>();
  return {
    async all() {
      return [...m.values()].map((e) => ({ ...e }));
    },
    async putMany(events) {
      events.forEach((e) => m.set(e.id, { ...e }));
    },
    async deleteMany(ids) {
      ids.forEach((id) => m.delete(id));
    },
  };
}

const DB_NAME = "omnichess_practice";
const STORE = "events";

function idbStore(): PracticeStore {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = () => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" }).createIndex("at", "at");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => {
      dbPromise = null; // allow a later retry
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
      return (await run<StoredPracticeEvent[]>("readonly", (s) => s.getAll())) ?? [];
    },
    async putMany(events) {
      if (!events.length) return;
      await run("readwrite", (s) => {
        events.forEach((e) => s.put(e));
      });
    },
    async deleteMany(ids) {
      if (!ids.length) return;
      await run("readwrite", (s) => {
        ids.forEach((id) => s.delete(id));
      });
    },
  };
}

// ---- The log ----

export type PracticeChangeOrigin = "local" | "cloud";

export interface PracticeLogOptions {
  now?: () => number;
  newId?: () => string;
  cap?: number;
  /** Check the cap after this many recorded events. */
  compactEvery?: number;
}

export function createPracticeLog(store: PracticeStore, opts: PracticeLogOptions = {}) {
  const now = opts.now ?? Date.now;
  const newId = opts.newId ?? newEventId;
  const cap = opts.cap ?? MAX_LOCAL_EVENTS;
  const compactEvery = opts.compactEvery ?? 100;
  const listeners = new Set<(origin: PracticeChangeOrigin) => void>();
  let sinceCompact = 0;
  const emit = (origin: PracticeChangeOrigin) => listeners.forEach((fn) => fn(origin));

  async function compact(): Promise<void> {
    const ids = compactionIds(await store.all(), cap);
    if (ids.length) await store.deleteMany(ids);
  }

  return {
    /** Append an event. Resolves to it, or null if the payload was unusable or storage failed. Never throws. */
    async record<K extends PracticeKind>(kind: K, payload: PracticePayloads[K]): Promise<PracticeEvent<K> | null> {
      try {
        const ev = makeEvent(kind, payload, now(), newId());
        if (!ev) return null;
        await store.putMany([ev]);
        if (++sinceCompact >= compactEvery) {
          sinceCompact = 0;
          await compact();
        }
        emit("local");
        return ev;
      } catch (e) {
        console.warn("[practice] could not record event", e);
        return null;
      }
    },
    /** All events, oldest first. */
    async all(): Promise<StoredPracticeEvent[]> {
      return (await store.all()).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
    },
    async unsent(): Promise<StoredPracticeEvent[]> {
      return (await this.all()).filter((e) => !e.sent);
    },
    async markSent(ids: string[]): Promise<void> {
      if (!ids.length) return;
      const want = new Set(ids);
      const rows = (await store.all()).filter((e) => want.has(e.id) && !e.sent);
      await store.putMany(rows.map((e) => ({ ...e, sent: true })));
    },
    /** Add events that came from the cloud. Events already here (same id) are kept as they are. Returns how many were new. */
    async mergeRemote(events: unknown[]): Promise<number> {
      const clean = events.map(parseEvent).filter((e): e is PracticeEvent => !!e);
      if (!clean.length) return 0;
      const have = new Set((await store.all()).map((e) => e.id));
      const fresh: StoredPracticeEvent[] = [];
      for (const e of clean) {
        if (have.has(e.id)) continue;
        have.add(e.id);
        fresh.push({ ...e, sent: true });
      }
      if (fresh.length) {
        await store.putMany(fresh);
        emit("cloud");
      }
      return fresh.length;
    },
    async count(): Promise<number> {
      return (await store.all()).length;
    },
    subscribe(fn: (origin: PracticeChangeOrigin) => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export type PracticeLog = ReturnType<typeof createPracticeLog>;

export const practiceLog: PracticeLog = createPracticeLog(typeof indexedDB !== "undefined" ? idbStore() : memoryStore());

/** Fire-and-forget recording for UI code: never throws, never blocks. */
export function logPractice<K extends PracticeKind>(kind: K, payload: PracticePayloads[K]): void {
  try {
    void practiceLog.record(kind, payload).catch((e) => console.warn("[practice] could not record event", e));
  } catch (e) {
    console.warn("[practice] could not record event", e);
  }
}
