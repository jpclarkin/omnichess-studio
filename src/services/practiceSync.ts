/**
 * Optional cloud copy of the practice log (Supabase table `practice_events`).
 * The local log stays primary and works alone. Everything here takes the cloud
 * and the log as arguments so it runs (and is tested) without a network.
 *
 * Upload: events not yet marked `sent` go up in batches, keyed by their client id
 * (duplicates are ignored server-side), and are marked sent only after a batch lands.
 * A failure leaves the rest unsent for the next run; no local event is ever deleted by sync.
 * Download: events the server stored after the last pull are merged by id.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PracticeLog, PracticeEvent } from "./practiceLog";

export const UPLOAD_BATCH = 200;
export const PULL_PAGE = 500;
/** Start each pull a little before the saved cursor, to catch rows that committed late. Merging by id makes the overlap harmless. */
export const PULL_OVERLAP_MS = 60_000;
const CURSOR_PREFIX = "omnichess_practice_pulled_v1_";

/** Kinds added after the first cloud schema. Their upload may be refused by an older table; see syncPractice. */
const OPTIONAL_KINDS: ReadonlySet<string> = new Set(["engine_match", "eval_guess"]);

/** A `practice_events` row as the app sends and receives it (user_id is added on upload). */
export interface CloudEventRow {
  id: string;
  kind: string;
  payload: unknown;
  /** ISO time */
  occurred_at: string;
  /** ISO time, server-set; only present on rows read back */
  created_at?: string;
}

export function toCloudEventRow(e: PracticeEvent): CloudEventRow {
  return { id: e.id, kind: e.kind, payload: e.payload, occurred_at: new Date(e.at).toISOString() };
}

/** Rebuild an app event from a cloud row; the log validates it again when merging. */
export function fromCloudEventRow(r: CloudEventRow): unknown {
  return { id: r.id, kind: r.kind, payload: r.payload, at: Date.parse(r.occurred_at) };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The ISO time to ask the server for rows after, given the saved cursor (null = from the beginning). */
export function pullStartIso(cursor: string | null): string | null {
  if (!cursor) return null;
  const t = Date.parse(cursor);
  return Number.isFinite(t) ? new Date(Math.max(0, t - PULL_OVERLAP_MS)).toISOString() : null;
}

export interface PracticeCloud {
  /** Idempotent: rows whose id already exists are left alone. */
  upload(rows: CloudEventRow[]): Promise<void>;
  /** Rows stored at or after `sinceIso` (null = all), oldest first by created_at, at most `limit`. */
  fetchSince(sinceIso: string | null, limit: number): Promise<CloudEventRow[]>;
}

export interface CursorStore {
  get(): string | null;
  set(iso: string): void;
}

export function browserCursor(userId: string): CursorStore {
  const key = CURSOR_PREFIX + userId;
  return {
    get() {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(iso) {
      try {
        localStorage.setItem(key, iso);
      } catch {
        /* a lost cursor only means re-reading some rows */
      }
    },
  };
}

export interface PracticeSyncResult {
  uploaded: number;
  downloaded: number;
}

/**
 * Upload unsent events, then pull and merge new ones. Throws on the first cloud error;
 * whatever already succeeded stays done (sent marks and merged events are kept).
 */
export async function syncPractice(cloud: PracticeCloud, log: PracticeLog, cursor: CursorStore): Promise<PracticeSyncResult> {
  const result: PracticeSyncResult = { uploaded: 0, downloaded: 0 };

  const unsent = await log.unsent();
  const core = unsent.filter((e) => !OPTIONAL_KINDS.has(e.kind));
  for (const batch of chunk(core, UPLOAD_BATCH)) {
    await cloud.upload(batch.map(toCloudEventRow));
    await log.markSent(batch.map((e) => e.id));
    result.uploaded += batch.length;
  }
  // Newer kinds go up last and on their own: a project whose `practice_events` check constraint
  // predates them (migration not applied yet) rejects them. That must never break sync, so the
  // events stay local and unsent, and the next sync tries again.
  // Each newer kind is tried on its own, so a table that knows `engine_match` but not `eval_guess` still takes the former.
  for (const kind of OPTIONAL_KINDS) {
    for (const batch of chunk(unsent.filter((e) => e.kind === kind), UPLOAD_BATCH)) {
      try {
        await cloud.upload(batch.map(toCloudEventRow));
      } catch (e) {
        console.warn(`[practice] cloud rejected newer event kind ${kind}; keeping it local`, e);
        break;
      }
      await log.markSent(batch.map((e) => e.id));
      result.uploaded += batch.length;
    }
  }

  let since = pullStartIso(cursor.get());
  for (;;) {
    const rows = await cloud.fetchSince(since, PULL_PAGE);
    if (!rows.length) break;
    result.downloaded += await log.mergeRemote(rows.map(fromCloudEventRow));
    const last = rows[rows.length - 1].created_at;
    if (!last || Number.isNaN(Date.parse(last))) break;
    // Never move the saved cursor backwards (the overlap re-reads older rows).
    const saved = cursor.get();
    if (!saved || Date.parse(last) > Date.parse(saved)) cursor.set(last);
    if (rows.length < PULL_PAGE) break;
    // Page on created_at; a row sharing the last time is re-read next page and deduped by id.
    if (since === last) break;
    since = last;
  }
  return result;
}

/** Supabase implementation of PracticeCloud for the signed-in user (RLS scopes rows to them). */
export function supabasePracticeCloud(client: SupabaseClient, userId: string): PracticeCloud {
  return {
    async upload(rows) {
      const { error } = await client
        .from("practice_events")
        .upsert(rows.map((r) => ({ ...r, user_id: userId })), { onConflict: "user_id,id", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    },
    async fetchSince(sinceIso, limit) {
      let q = client.from("practice_events").select("id, kind, payload, occurred_at, created_at");
      if (sinceIso) q = q.gte("created_at", sinceIso);
      const { data, error } = await q.order("created_at", { ascending: true }).order("id", { ascending: true }).limit(limit);
      if (error) throw new Error(error.message);
      return (data ?? []) as CloudEventRow[];
    },
  };
}
