/**
 * Optional cloud copy of the game archive (Supabase). When the user connects a
 * project and signs in:
 *  - their usernames go to `sync_accounts`, so a scheduled server job keeps
 *    fetching new games even while the app is closed;
 *  - games the server (or another device) added are pulled into IndexedDB;
 *  - games and Stockfish analysis from this browser are pushed up.
 * Without a connection the app works exactly as before, browser only.
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { gameStore, type GameRecord } from "./gameStore";
import { fromCloudRow, mergeRemoteGame, toCloudRow, type CloudGameRow } from "./cloudRecord";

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
}

const CONFIG_KEY = "omnichess_cloud_v1";
const PULLED_KEY = "omnichess_cloud_pulled_v1";
const PAGE = 500;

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
  private listeners = new Set<(s: CloudState) => void>();
  private ready: Promise<void>;
  private pushQueue = new Map<string, GameRecord>();
  private pushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.ready = this.connect();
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

  /** Signed in and ready to sync. */
  async active(): Promise<boolean> {
    await this.ready;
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
    });
    this.emit();
  }

  async setConfig(config: CloudConfig | null): Promise<void> {
    if (this.client) await this.client.auth.signOut().catch(() => undefined);
    this.config = config ? { url: config.url.trim().replace(/\/+$/, ""), publishableKey: config.publishableKey.trim() } : null;
    if (this.config) localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
    else localStorage.removeItem(CONFIG_KEY);
    localStorage.removeItem(PULLED_KEY);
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
    localStorage.removeItem(PULLED_KEY);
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

  /** Read the server job's last run, for the status line. */
  async refreshServerStatus(): Promise<void> {
    if (!(await this.active())) return;
    const { data } = await this.client!.from("sync_accounts").select("last_synced_at, last_error").maybeSingle();
    this.serverLastSyncAt = data?.last_synced_at ? Date.parse(data.last_synced_at) : null;
    this.serverError = data?.last_error ?? null;
    this.emit();
  }

  /** Pull games changed in the cloud since the last pull. Returns how many were added or updated locally. */
  async pull(): Promise<number> {
    if (!(await this.active())) return 0;
    const since = localStorage.getItem(PULLED_KEY);
    let cursor = since ?? "1970-01-01T00:00:00Z";
    let changed = 0;
    for (;;) {
      const { data, error } = await this.client!
        .from("games")
        .select("id, platform, end_time, record, analysis, analysis_error, updated_at, user_id")
        .gt("updated_at", cursor)
        .order("updated_at", { ascending: true })
        .limit(PAGE);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as CloudGameRow[];
      if (!rows.length) break;
      const toStore: GameRecord[] = [];
      for (const row of rows) {
        const merged = mergeRemoteGame(await gameStore.get(row.id), fromCloudRow(row));
        if (merged) toStore.push(merged);
      }
      await gameStore.putMany(toStore);
      changed += toStore.length;
      cursor = rows[rows.length - 1].updated_at!;
      localStorage.setItem(PULLED_KEY, cursor);
      if (rows.length < PAGE) break;
    }
    return changed;
  }

  /** Upload every local game (used once after signing in, so the cloud has the existing archive and analysis). */
  async pushAll(): Promise<void> {
    if (!(await this.active())) return;
    await this.upload(await gameStore.all());
  }

  /** Queue games to upload; flushed after a short pause so analysis runs batch their writes. */
  queuePush(games: GameRecord[]) {
    if (!this.user) return;
    games.forEach((g) => this.pushQueue.set(g.id, g));
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      const batch = [...this.pushQueue.values()];
      this.pushQueue.clear();
      this.upload(batch).catch((e) => console.warn("[cloud] upload failed", e));
    }, 2000);
  }

  private async upload(games: GameRecord[]): Promise<void> {
    if (!(await this.active()) || !games.length) return;
    const userId = this.user!.id;
    for (let i = 0; i < games.length; i += 200) {
      const rows = games.slice(i, i + 200).map((g) => toCloudRow(g, userId));
      const { error } = await this.client!.from("games").upsert(rows, { onConflict: "user_id,id" });
      if (error) throw new Error(error.message);
    }
  }
}

export const cloudSync = new CloudSync();
