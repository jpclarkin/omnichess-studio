/**
 * Optional cloud copy of the game archive (Supabase). When the user connects a
 * project and signs in:
 *  - their usernames go to `sync_accounts`, so a scheduled server job keeps
 *    fetching new games even while the app is closed;
 *  - games the server (or another device) added are pulled into IndexedDB;
 *  - games and Stockfish analysis from this browser are pushed up.
 * Without a connection the app works exactly as before, browser only.
 */
import { friendlyCloudError } from "./cloudErrors";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { gameStore, type GameRecord } from "./gameStore";
import { supabaseRepertoireCloud, syncRepertoire } from "./repertoireSync";
import { browserCursor, supabasePracticeCloud, syncPractice } from "./practiceSync";
import { supabasePrefsCloud, syncCoachingPrefs } from "./coachingPrefsSync";
import { practiceLog } from "./practiceLog";
import { loadPracticeLastSync, savePracticeLastSync } from "./practiceStatus";
import { moveNotes } from "./moveNotes";
import { browserNotesCursor, isMissingNotesTable, supabaseNotesCloud, syncMoveNotes } from "./moveNotesSync";
import { subscribeCoachingPrefs } from "./coachingPrefs";
import { afterCursorFilter, fromCloudRow, parseDbTime, mergeRemoteGame, pullStart, toCloudRow, type CloudGameRow, type PullCursor } from "./cloudRecord";

export interface CloudConfig {
  /** Project URL, e.g. https://abcd.supabase.co */
  url: string;
  /** Publishable (anon) key. Safe for browsers; row-level security protects the data. */
  publishableKey: string;
}

export interface CloudState {
  configured: boolean;
  user: { id: string; email: string | null } | null;
  /** Server job status from `sync_accounts`. */
  serverLastSyncAt: number | null;
  serverError: string | null;
  /** Last repertoire sync problem (the local repertoire is untouched), or null. */
  repertoireError: string | null;
  /** Practice log and coaching preferences sync: last problem (local data is untouched), last success, events waiting to upload. */
  practiceError: string | null;
  practiceLastSyncAt: number | null;
  practiceUnsent: number;
  /** Move notes sync: last problem (notes stay local), and notes waiting to upload. */
  notesError: string | null;
  notesUnsent: number;
}

const CONFIG_KEY = "omnichess_cloud_v1";
/** Pull cursor, per signed-in user: `${PULLED_PREFIX}${userId}`. */
const PULLED_PREFIX = "omnichess_cloud_pulled_v2_";
/** Ids of games still to upload; survives reloads so a closed tab or failed upload is retried. */
const PENDING_KEY = "omnichess_cloud_pending_v1";
const PAGE = 500;

/** Checks a project URL; throws a readable error instead of letting the client throw later. */
export function normalizeProjectUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("Project URL should look like https://xxxx.supabase.co");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Project URL must start with https://");
  return url.origin;
}

function readPending(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

function readConfig(): CloudConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    const c = raw ? (JSON.parse(raw) as CloudConfig) : null;
    return c?.url && c.publishableKey ? c : null;
  } catch {
    return null;
  }
}

class CloudSync {
  private config: CloudConfig | null = readConfig();
  private client: SupabaseClient | null = null;
  private user: User | null = null;
  private serverLastSyncAt: number | null = null;
  private serverError: string | null = null;
  private repertoireError: string | null = null;
  private repertoireRun: Promise<void> | null = null;
  private repertoireAgain = false;
  private practiceError: string | null = null;
  private practiceLastSyncAt: number | null = null;
  private practiceUnsent = 0;
  private practiceRun: Promise<void> | null = null;
  private practiceAgain = false;
  private practiceTimer: ReturnType<typeof setTimeout> | null = null;
  private notesError: string | null = null;
  private notesUnsent = 0;
  private notesRun: Promise<void> | null = null;
  private notesAgain = false;
  private notesTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(s: CloudState) => void>();
  private ready: Promise<void>;
  private pending: Set<string> = readPending();
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> | null = null;
  /** Bumped each time an id is queued, so an upload of an older copy doesn't clear a newer request. */
  private queuedVersion = new Map<string, number>();
  private queuedWhileFlushing = false;

  constructor() {
    // New local practice events and preference edits are uploaded a little later, in one batch. Changes that
    // arrived from the cloud itself must not trigger another upload.
    const later = (origin: "local" | "cloud") => origin === "local" && this.schedulePractice();
    practiceLog.subscribe(later);
    subscribeCoachingPrefs(later);
    moveNotes.subscribe((origin) => origin === "local" && this.scheduleNotes());
    this.ready = this.connect().catch((e) => {
      // A broken saved config must never stop local sync; show it and stay offline.
      console.warn("[cloud] could not connect", e);
      this.client = null;
      this.user = null;
      this.emit();
    });
  }

  getConfig(): CloudConfig | null {
    return this.config ? { ...this.config } : null;
  }

  getState(): CloudState {
    return {
      configured: !!this.config,
      user: this.user ? { id: this.user.id, email: this.user.email ?? null } : null,
      serverLastSyncAt: this.serverLastSyncAt,
      serverError: this.serverError,
      repertoireError: this.repertoireError,
      practiceError: this.practiceError,
      practiceLastSyncAt: this.practiceLastSyncAt,
      practiceUnsent: this.practiceUnsent,
      notesError: this.notesError,
      notesUnsent: this.notesUnsent,
    };
  }

  subscribe(fn: (s: CloudState) => void): () => void {
    this.listeners.add(fn);
    fn(this.getState());
    return () => this.listeners.delete(fn);
  }

  private emit() {
    const s = this.getState();
    this.listeners.forEach((fn) => fn(s));
  }

  /** Signed in and ready to sync. Never throws. */
  async active(): Promise<boolean> {
    try {
      await this.ready;
    } catch {
      return false;
    }
    return !!(this.client && this.user);
  }

  private async connect(): Promise<void> {
    this.client = null;
    this.user = null;
    if (!this.config) return this.emit();
    // Loaded only when a project is connected, so the browser-only app doesn't pay for it.
    const { createClient } = await import("@supabase/supabase-js");
    this.client = createClient(this.config.url, this.config.publishableKey);
    const { data } = await this.client.auth.getSession();
    this.user = data.session?.user ?? null;
    this.client.auth.onAuthStateChange((_event, session) => {
      this.user = session?.user ?? null;
      this.emit();
      if (this.user && this.pending.size) this.schedulePush();
    });
    this.emit();
  }

  /** Save and connect a project, or disconnect with null. Validates first, so a bad entry is never stored. */
  async setConfig(config: CloudConfig | null): Promise<void> {
    let next: CloudConfig | null = null;
    if (config) {
      const url = normalizeProjectUrl(config.url);
      const publishableKey = config.publishableKey.trim();
      if (!publishableKey) throw new Error("Paste the publishable key.");
      const { createClient } = await import("@supabase/supabase-js");
      createClient(url, publishableKey); // throws on anything the client won't accept
      next = { url, publishableKey };
    }
    if (this.client) await this.client.auth.signOut().catch(() => undefined);
    this.config = next;
    if (next) localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
    else localStorage.removeItem(CONFIG_KEY);
    this.ready = this.connect();
    await this.ready;
  }

  private requireClient(): SupabaseClient {
    if (!this.client) throw new Error("Connect a Supabase project first.");
    return this.client;
  }

  async signIn(email: string, password: string): Promise<void> {
    const { error } = await this.requireClient().auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
  }

  /** Returns true when the project wants the email address confirmed first. */
  async signUp(email: string, password: string): Promise<boolean> {
    const { data, error } = await this.requireClient().auth.signUp({ email, password });
    if (error) throw new Error(error.message);
    return !data.session;
  }

  async signOut(): Promise<void> {
    await this.requireClient().auth.signOut();
  }

  /** Tell the server job which accounts to sync. */
  async pushAccounts(accounts: { chesscomUsername: string; lichessUsername: string; initialGames: number }): Promise<void> {
    if (!(await this.active())) return;
    const { error } = await this.client!.from("sync_accounts").upsert({
      user_id: this.user!.id,
      chesscom_username: accounts.chesscomUsername.trim() || null,
      lichess_username: accounts.lichessUsername.trim() || null,
      initial_games: Math.min(500, Math.max(1, accounts.initialGames)),
    });
    if (error) throw new Error(error.message);
  }

  /**
   * Reconcile the opening repertoire with the cloud copy (last write wins per color).
   * Never throws and never blocks the UI: on failure the local repertoire is kept and
   * `repertoireError` is set for a non-blocking message. A call made during a run
   * triggers one more run after it, so a save mid-sync is not skipped.
   */
  syncRepertoire(): Promise<void> {
    if (this.repertoireRun) {
      this.repertoireAgain = true;
      return this.repertoireRun;
    }
    this.repertoireRun = (async () => {
      try {
        if (!(await this.active())) return;
        await syncRepertoire(supabaseRepertoireCloud(this.client!, this.user!.id));
        this.repertoireError = null;
      } catch (e) {
        const msg = (e as Error).message;
        this.repertoireError = /relation .*repertoires|schema cache|does not exist/i.test(msg)
          ? "The cloud repertoire table is missing. Apply the newest file in supabase/migrations to your project."
          : friendlyCloudError(e);
        console.warn("[cloud] repertoire sync failed; keeping the local copy", e);
      }
      this.emit();
    })().finally(() => {
      this.repertoireRun = null;
      if (this.repertoireAgain) {
        this.repertoireAgain = false;
        void this.syncRepertoire();
      }
    });
    return this.repertoireRun;
  }

  private schedulePractice() {
    if (!this.config || this.practiceTimer) return;
    this.practiceTimer = setTimeout(() => {
      this.practiceTimer = null;
      void this.syncPractice();
    }, 30_000);
  }

  /**
   * Upload unsent practice events and coaching preferences, and pull ones from other devices.
   * Never throws and never blocks the UI; on failure local data is untouched, the events stay
   * unsent for the next run, and `practiceError` is set. Only runs when signed in.
   */
  syncPractice(): Promise<void> {
    if (this.practiceRun) {
      this.practiceAgain = true;
      return this.practiceRun;
    }
    this.practiceRun = (async () => {
      try {
        if (!(await this.active())) return;
        const userId = this.user!.id;
        const errors: string[] = [];
        try {
          await syncPractice(supabasePracticeCloud(this.client!, userId), practiceLog, browserCursor(userId));
        } catch (e) {
          errors.push((e as Error).message);
          console.warn("[cloud] practice log sync failed; events stay queued", e);
        }
        try {
          await syncCoachingPrefs(supabasePrefsCloud(this.client!, userId));
        } catch (e) {
          errors.push((e as Error).message);
          console.warn("[cloud] coaching preferences sync failed; keeping the local copy", e);
        }
        this.practiceUnsent = (await practiceLog.unsent()).length;
        if (errors.length) {
          this.practiceError = errors.some((m) => /relation .*(practice_events|coaching_prefs)|schema cache|does not exist/i.test(m))
            ? "The cloud practice tables are missing. Apply the newest file in supabase/migrations to your project."
            : friendlyCloudError(errors[0]);
        } else {
          this.practiceError = null;
          this.practiceLastSyncAt = Date.now();
          savePracticeLastSync(userId, this.practiceLastSyncAt);
        }
      } catch (e) {
        console.warn("[cloud] practice sync failed", e);
      }
      this.emit();
    })().finally(() => {
      this.practiceRun = null;
      if (this.practiceAgain) {
        this.practiceAgain = false;
        void this.syncPractice();
      }
    });
    return this.practiceRun;
  }

  private scheduleNotes() {
    if (!this.config || this.notesTimer) return;
    this.notesTimer = setTimeout(() => {
      this.notesTimer = null;
      void this.syncNotes();
    }, 10_000);
  }

  /**
   * Upload unsent move notes and pull ones from other devices. Never throws; on failure (including a table
   * that is not migrated yet) the notes stay local and unsent for the next run. Only runs when signed in.
   */
  syncNotes(): Promise<void> {
    if (this.notesRun) {
      this.notesAgain = true;
      return this.notesRun;
    }
    this.notesRun = (async () => {
      try {
        if (!(await this.active())) return;
        const userId = this.user!.id;
        try {
          await syncMoveNotes(supabaseNotesCloud(this.client!, userId), moveNotes, browserNotesCursor(userId));
          this.notesError = null;
        } catch (e) {
          const msg = (e as Error).message;
          console.warn("[cloud] notes sync failed; notes stay local", e);
          this.notesError = isMissingNotesTable(msg) ? "cloud table missing (apply the newest migration)" : friendlyCloudError(e);
        }
        this.notesUnsent = (await moveNotes.unsent()).length;
      } catch (e) {
        console.warn("[cloud] notes sync failed", e);
      }
      this.emit();
    })().finally(() => {
      this.notesRun = null;
      if (this.notesAgain) {
        this.notesAgain = false;
        void this.syncNotes();
      }
    });
    return this.notesRun;
  }

  /** Load the saved last-sync time (kept across reloads) and the count of unsent events, for the status line. */
  async refreshPracticeStatus(): Promise<void> {
    if (!(await this.active())) return;
    if (this.practiceLastSyncAt == null) this.practiceLastSyncAt = loadPracticeLastSync(this.user!.id);
    try {
      this.practiceUnsent = (await practiceLog.unsent()).length;
      this.notesUnsent = (await moveNotes.unsent()).length;
    } catch (e) {
      console.warn("[cloud] could not count unsent practice events", e);
    }
    this.emit();
  }

  /** Read the server job's last run, for the status line. */
  async refreshServerStatus(): Promise<void> {
    if (!(await this.active())) return;
    const { data } = await this.client!.from("sync_accounts").select("last_synced_at, last_error").maybeSingle();
    this.serverLastSyncAt = data?.last_synced_at ? Date.parse(data.last_synced_at) : null;
    this.serverError = data?.last_error ?? null;
    this.emit();
  }

  /**
   * Pull games changed in the cloud since the last pull. Pages on (updated_at, id), because
   * rows written together share a timestamp, and starts a little before the saved cursor to
   * catch writes that committed late. Returns how many games were new here and how many gained analysis.
   */
  async pull(): Promise<{ added: number; updated: number }> {
    let added = 0;
    let updated = 0;
    if (!(await this.active())) return { added, updated };
    const key = PULLED_PREFIX + this.user!.id;
    let saved: PullCursor | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(key) ?? "null") as PullCursor | null;
    } catch {
      saved = null;
    }
    let cursor = pullStart(saved);
    for (;;) {
      const { data, error } = await this.client!
        .from("games")
        .select("id, platform, end_time, record, analysis, analysis_error, updated_at, user_id")
        .or(afterCursorFilter(cursor))
        .order("updated_at", { ascending: true })
        .order("id", { ascending: true })
        .limit(PAGE);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as CloudGameRow[];
      if (!rows.length) break;
      const toStore: GameRecord[] = [];
      for (const row of rows) {
        const local = await gameStore.get(row.id);
        const merged = mergeRemoteGame(local, fromCloudRow(row));
        if (!merged) continue;
        toStore.push(merged);
        if (local) updated++;
        else added++;
      }
      await gameStore.putMany(toStore);
      const last = rows[rows.length - 1];
      cursor = { at: last.updated_at!, id: last.id };
      // Never move the saved cursor backwards (the overlap re-reads older rows).
      if (!saved || !(parseDbTime(cursor.at) < parseDbTime(saved.at))) {
        saved = cursor;
        localStorage.setItem(key, JSON.stringify(cursor));
      }
      if (rows.length < PAGE) break;
    }
    return { added, updated };
  }

  /**
   * Delete games from the cloud copy, and stop any queued upload of them so they are not sent back.
   * Throws if the cloud delete fails, so the caller can leave the local copies alone; nothing is half-done
   * that a retry cannot finish. Does nothing in the cloud when cloud sync is not set up or signed in.
   */
  async deleteGames(ids: string[]): Promise<void> {
    if (!ids.length) return;
    for (const id of ids) {
      this.pending.delete(id);
      this.queuedVersion.delete(id);
    }
    this.savePending();
    if (!(await this.active())) return;
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await this.client!.from("games").delete().in("id", ids.slice(i, i + 100));
      if (error) throw new Error(error.message);
    }
  }

  /** Queue every local game for upload (after signing in, so the cloud gets the existing archive and analysis). */
  async pushAll(): Promise<void> {
    if (!(await this.active())) return;
    this.queuePush(await gameStore.all());
    await this.flush();
  }

  /**
   * Mark games for upload. Only ids are kept: the upload reads each game from the
   * archive at that moment, so it sends the newest copy (e.g. after a pull added analysis).
   * Pending ids survive reloads and failed uploads, and wait while signed out.
   */
  queuePush(games: GameRecord[]) {
    if (!this.config || !games.length) return;
    if (this.flushing) this.queuedWhileFlushing = true;
    games.forEach((g) => {
      this.pending.add(g.id);
      this.queuedVersion.set(g.id, (this.queuedVersion.get(g.id) ?? 0) + 1);
    });
    this.savePending();
    this.schedulePush();
  }

  private savePending() {
    localStorage.setItem(PENDING_KEY, JSON.stringify([...this.pending]));
  }

  private schedulePush() {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      this.flush().catch((e) => console.warn("[cloud] upload failed; will retry on the next sync", e));
    }, 2000);
  }

  /** Upload pending games now. Ids stay pending if the upload fails. */
  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      if (!(await this.active())) return;
      const userId = this.user!.id;
      const ids = [...this.pending];
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        const versions = chunk.map((id) => this.queuedVersion.get(id));
        const games = (await Promise.all(chunk.map((id) => gameStore.get(id)))).filter((g): g is GameRecord => !!g);
        if (games.length) {
          // The database keeps an existing analysis when a row arrives without one (see migrations).
          const { error } = await this.client!.from("games").upsert(games.map((g) => toCloudRow(g, userId)), { onConflict: "user_id,id" });
          if (error) throw new Error(error.message);
        }
        // Keep an id that was queued again during the upload (e.g. analysis just finished).
        chunk.forEach((id, j) => {
          if (this.queuedVersion.get(id) === versions[j]) this.pending.delete(id);
        });
        this.savePending();
      }
    })().finally(() => {
      this.flushing = null;
      // Games queued mid-upload would otherwise wait for the next sync.
      if (this.queuedWhileFlushing) {
        this.queuedWhileFlushing = false;
        this.schedulePush();
      }
    });
    return this.flushing;
  }
}

export const cloudSync = new CloudSync();
