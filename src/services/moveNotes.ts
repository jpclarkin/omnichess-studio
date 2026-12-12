/**
 * Notes on a move: a short note the user attaches to a position in Game Review, shown again when
 * that position comes back as a drill. One note per position, editable.
 *
 * Stored in IndexedDB (its own database `omnichess_notes`, store `notes`); falls back to memory when
 * IndexedDB is unavailable. A cache is kept in memory so the UI and the coach can read synchronously.
 * Optionally mirrored to the user's own Supabase project by moveNotesSync.ts (deletes are kept as
 * tombstones until then). Nothing here ever throws into the UI.
 *
 * Key: `${gameId}#${ply}` for stored games (same id as a MistakeExample), otherwise `h:` + a hash of
 * the position before the move plus the move's SAN (engine games, pasted games), with gameId null.
 */

export const MAX_NOTE_CHARS = 1000;

export interface MoveNote {
  /** The note key; see noteKey. */
  id: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  /** Position before the move. */
  fen: string;
  san: string;
  /** Stored game id, or null for notes on engine, live or pasted games. */
  gameId: string | null;
  ply?: number;
}

/** A note as kept locally: `deleted` is a tombstone (so the delete can sync), `sent` once the cloud has this version. */
export type StoredNote = MoveNote & { deleted?: boolean; sent?: boolean };

export interface NoteTarget {
  gameId?: string | null;
  ply?: number;
  /** Position before the move. */
  fen: string;
  san: string;
}

/** 53-bit string hash (cyrb53); stable across sessions, not cryptographic. */
function hash53(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Position part of a FEN (board, side, castling, en passant): move clocks do not identify a position. */
const positionOf = (fen: string) => fen.trim().split(/\s+/).slice(0, 4).join(" ");

export function noteKey(t: NoteTarget): string {
  if (t.gameId && typeof t.ply === "number" && Number.isInteger(t.ply) && t.ply >= 0) return `${t.gameId}#${t.ply}`;
  return `h:${hash53(`${positionOf(t.fen)}|${t.san}`)}`;
}

/** Clean note text: trimmed, at most MAX_NOTE_CHARS. */
export function cleanNoteText(v: unknown): string {
  return typeof v === "string" ? v.trim().slice(0, MAX_NOTE_CHARS) : "";
}

const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Check a stored or cloud note (unknown shape) and return a clean copy, or null. Empty text is allowed (tombstones). */
export function parseNote(raw: unknown): MoveNote | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || r.id.length > 120) return null;
  if (typeof r.fen !== "string" || !r.fen || r.fen.length > 120) return null;
  if (typeof r.san !== "string" || !r.san || r.san.length > 16) return null;
  const createdAt = time(r.createdAt);
  const updatedAt = time(r.updatedAt);
  if (!createdAt || !updatedAt) return null;
  const note: MoveNote = {
    id: r.id,
    text: cleanNoteText(r.text),
    createdAt,
    updatedAt,
    fen: r.fen,
    san: r.san,
    gameId: typeof r.gameId === "string" && r.gameId && r.gameId.length <= 100 ? r.gameId : null,
  };
  if (typeof r.ply === "number" && Number.isInteger(r.ply) && r.ply >= 0 && r.ply < 10000) note.ply = r.ply;
  return note;
}

/** Check a locally stored row, keeping its tombstone and sent flags. */
export function parseStoredNote(raw: unknown): StoredNote | null {
  const n = parseNote(raw);
  if (!n) return null;
  const r = raw as Record<string, unknown>;
  const out: StoredNote = n;
  if (r.deleted === true) {
    out.deleted = true;
    out.text = "";
  }
  if (r.sent === true) out.sent = true;
  return out;
}

// ---- Storage backends ----

export interface NoteStore {
  all(): Promise<StoredNote[]>;
  putMany(rows: StoredNote[]): Promise<void>;
}

export function memoryNoteStore(): NoteStore {
  const m = new Map<string, StoredNote>();
  return {
    async all() {
      return [...m.values()].map((n) => ({ ...n }));
    },
    async putMany(rows) {
      rows.forEach((n) => m.set(n.id, { ...n }));
    },
  };
}

const DB_NAME = "omnichess_notes";
const STORE = "notes";

export function idbNoteStore(): NoteStore {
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
      return (await run<StoredNote[]>("readonly", (s) => s.getAll())) ?? [];
    },
    async putMany(rows) {
      if (!rows.length) return;
      await run("readwrite", (s) => {
        rows.forEach((n) => s.put(n));
      });
    },
  };
}

// ---- The notes ----

export type NotesChangeOrigin = "local" | "cloud";

export interface MoveNotesOptions {
  now?: () => number;
}

export function createMoveNotes(store: NoteStore, opts: MoveNotesOptions = {}) {
  const now = opts.now ?? Date.now;
  let cache = new Map<string, StoredNote>();
  const listeners = new Set<(origin: NotesChangeOrigin) => void>();
  const emit = (origin: NotesChangeOrigin) => listeners.forEach((fn) => fn(origin));
  let loaded: Promise<void> | null = null;

  /** Resolves once stored notes are in memory (a failed read leaves the cache as it is). */
  const ready = () => {
    loaded ??= store
      .all()
      .then((rows) => {
        const next = new Map(cache);
        for (const row of rows) {
          const n = parseStoredNote(row);
          const have = n && next.get(n.id);
          if (n && (!have || have.updatedAt < n.updatedAt)) next.set(n.id, n);
        }
        cache = next;
        emit("cloud"); // data appeared; UI refreshes but nothing needs uploading
      })
      .catch((e) => {
        console.warn("[notes] could not read stored notes", e);
      });
    return loaded;
  };

  const persist = (rows: StoredNote[]) =>
    store.putMany(rows).catch((e) => {
      console.warn("[notes] could not save notes", e);
    });

  const live = (n: StoredNote | undefined): MoveNote | undefined => {
    if (!n || n.deleted || !n.text) return undefined;
    const { deleted: _d, sent: _s, ...note } = n;
    void _d;
    void _s;
    return note;
  };

  return {
    ready,
    /** Synchronous read from memory (empty until `ready` resolves). */
    peek(id: string): MoveNote | undefined {
      return live(cache.get(id));
    },
    async get(id: string): Promise<MoveNote | undefined> {
      await ready();
      return live(cache.get(id));
    },
    /**
     * Save the note for a position. Empty text removes it. Returns the saved note, or null when it was
     * removed or the target is unusable. Never throws.
     */
    async put(target: NoteTarget, text: string): Promise<MoveNote | null> {
      await ready();
      const clean = cleanNoteText(text);
      const fen = typeof target.fen === "string" ? target.fen.trim() : "";
      const san = typeof target.san === "string" ? target.san.trim() : "";
      if (!fen || !san) return null;
      const id = noteKey({ ...target, fen, san });
      if (!clean) {
        await this.remove(id);
        return null;
      }
      const prev = cache.get(id);
      const at = Math.max(now(), (prev?.updatedAt ?? 0) + 1);
      const row: StoredNote = {
        id,
        text: clean,
        createdAt: prev && !prev.deleted ? prev.createdAt : at,
        updatedAt: at,
        fen,
        san,
        gameId: target.gameId || null,
      };
      if (typeof target.ply === "number" && Number.isInteger(target.ply) && target.ply >= 0) row.ply = target.ply;
      const checked = parseStoredNote(row);
      if (!checked) return null;
      cache = new Map(cache).set(id, checked);
      emit("local");
      await persist([checked]);
      return live(checked) ?? null;
    },
    /** Delete a note. Kept as a tombstone so the delete can sync. Returns the note that was removed (for Undo). */
    async remove(id: string): Promise<MoveNote | undefined> {
      await ready();
      const prev = cache.get(id);
      if (!prev || prev.deleted) return undefined;
      const removed = live(prev);
      const row: StoredNote = { ...prev, text: "", deleted: true, sent: undefined, updatedAt: Math.max(now(), prev.updatedAt + 1) };
      delete row.sent;
      cache = new Map(cache).set(id, row);
      emit("local");
      await persist([row]);
      return removed;
    },
    /**
     * Undo a delete: put the note back with its original createdAt. The row is newer than the tombstone
     * (so sync sees a fresh updatedAt and uploads it) and unsent. A note written in the meantime wins.
     */
    async restore(note: MoveNote): Promise<MoveNote | null> {
      await ready();
      const cur = cache.get(note.id);
      if (cur && !cur.deleted) return null;
      const row = parseStoredNote({ ...note, updatedAt: Math.max(now(), (cur?.updatedAt ?? 0) + 1) });
      if (!row || !row.text) return null;
      cache = new Map(cache).set(row.id, row);
      emit("local");
      await persist([row]);
      return live(row) ?? null;
    },
    /** All live notes, newest edit first. */
    async all(): Promise<MoveNote[]> {
      await ready();
      return this.list();
    },
    /** Synchronous `all`. */
    list(): MoveNote[] {
      return [...cache.values()].map(live).filter((n): n is MoveNote => !!n).sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
    },
    subscribe(fn: (origin: NotesChangeOrigin) => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    // ---- for moveNotesSync ----
    /** Notes and tombstones not yet uploaded. */
    async unsent(): Promise<StoredNote[]> {
      await ready();
      return [...cache.values()].filter((n) => !n.sent).sort((a, b) => a.updatedAt - b.updatedAt || (a.id < b.id ? -1 : 1));
    },
    /** Mark uploaded versions as sent; a note edited since the upload stays unsent. */
    async markSent(sent: { id: string; updatedAt: number }[]): Promise<void> {
      await ready();
      const rows: StoredNote[] = [];
      const next = new Map(cache);
      for (const s of sent) {
        const cur = next.get(s.id);
        if (cur && cur.updatedAt === s.updatedAt && !cur.sent) {
          const row = { ...cur, sent: true as const };
          next.set(s.id, row);
          rows.push(row);
        }
      }
      if (!rows.length) return;
      cache = next;
      await persist(rows);
    },
    /**
     * Merge notes from the cloud, last write wins by updatedAt (a tie keeps the local copy).
     * `deleted` rows become tombstones. Returns how many local rows changed.
     */
    async mergeRemote(rows: { note: unknown; deleted: boolean }[]): Promise<number> {
      await ready();
      const next = new Map(cache);
      const changed: StoredNote[] = [];
      for (const r of rows) {
        const n = parseNote(r.note);
        if (!n) continue;
        const cur = next.get(n.id);
        if (cur && cur.updatedAt >= n.updatedAt) continue;
        const row: StoredNote = r.deleted ? { ...n, text: "", deleted: true, sent: true } : { ...n, sent: true };
        if (!row.deleted && !row.text) continue;
        next.set(n.id, row);
        changed.push(row);
      }
      if (!changed.length) return 0;
      cache = next;
      await persist(changed);
      emit("cloud");
      return changed.length;
    },
  };
}

export type MoveNotes = ReturnType<typeof createMoveNotes>;

export const moveNotes: MoveNotes = createMoveNotes(typeof indexedDB !== "undefined" ? idbNoteStore() : memoryNoteStore());
void moveNotes.ready();

/** The note line for the coach, or null. Only the student's own words, in quotes; trimmed to keep the prompt small. */
export function coachNoteLine(note: MoveNote | undefined, max = 400): string | null {
  const t = note?.text.replace(/\s+/g, " ").trim();
  if (!t) return null;
  return `The student's own note about this position: "${t.length > max ? t.slice(0, max) + "…" : t}"`;
}

/** "vs Opponent, move 14. Nf3" (or "Move 14. Nf3" when the game is not in the archive). */
export function noteLabel(note: MoveNote, game?: { playerColor: "w" | "b"; white: { name: string }; black: { name: string } }): string {
  const num = note.ply ? `${Math.ceil(note.ply / 2)}${note.ply % 2 ? "." : "..."} ` : "";
  const move = `${num}${note.san}`;
  if (!game) return note.gameId ? `Move ${move}` : `Move ${move} (a game not in your archive)`;
  const opp = game.playerColor === "w" ? game.black.name : game.white.name;
  return `vs ${opp}, move ${move}`;
}
