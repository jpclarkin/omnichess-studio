/**
 * Optional cloud copy of the opening repertoire (Supabase table `repertoires`,
 * one PGN per user and color). localStorage stays the primary store and the only
 * one when cloud sync is off. Everything here takes the cloud client and the
 * local store as arguments so it runs (and is tested) without a network.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  backupRepertoire,
  loadRepertoireStamped,
  MAX_REPERTOIRE_CHARS,
  saveRepertoireAt,
  type RepertoireColor,
  type StampedRepertoire,
} from "./repertoire";

/** One color's text and the time (ms) it last changed. at 0 = never stamped (saved before timestamps existed). */
export interface RepertoireSide {
  text: string;
  at: number;
}

export type MergeAction =
  | { kind: "none"; adoptAt?: number }
  | { kind: "upload" }
  /** `backupLocal`: the local text had no timestamp and is about to be replaced; keep a copy. */
  | { kind: "download"; backupLocal: boolean };

/**
 * Decide what to do for one color. Last write wins by time:
 *  - no cloud row: upload local text (nothing to do if local is empty);
 *  - same text: nothing (just adopt the cloud time so we stop comparing);
 *  - otherwise the newer side wins, and empty text with a newer time is a
 *    deliberate removal that propagates. On a tie the cloud wins.
 * Local text that was never stamped (at 0) counts as oldest, so cloud data
 * replaces it, but a backup is kept first.
 */
export function mergeRepertoireSide(local: RepertoireSide, remote: RepertoireSide | null): MergeAction {
  if (!remote) return local.text ? { kind: "upload" } : { kind: "none" };
  if (local.text === remote.text) return { kind: "none", adoptAt: local.at === remote.at ? undefined : remote.at };
  if (local.at > remote.at) return { kind: "upload" };
  return { kind: "download", backupLocal: local.at === 0 && local.text !== "" };
}

export interface CloudRepertoireRow {
  color: RepertoireColor;
  pgn: string;
  /** ms since epoch */
  at: number;
}

/** The only things the sync needs from the cloud; the Supabase adapter below implements it. */
export interface RepertoireCloud {
  fetch(): Promise<CloudRepertoireRow[]>;
  /** Writes rows and returns them as stored (the server may clamp the time). */
  upsert(rows: CloudRepertoireRow[]): Promise<CloudRepertoireRow[]>;
}

export interface RepertoireLocal {
  load(): StampedRepertoire;
  /** Returns an error message, or null. */
  save(color: RepertoireColor, pgn: string, at: number): string | null;
  backup(color: RepertoireColor, pgn: string): void;
}

export const browserRepertoire: RepertoireLocal = {
  load: loadRepertoireStamped,
  save: saveRepertoireAt,
  backup: backupRepertoire,
};

export interface RepertoireSyncResult {
  uploaded: RepertoireColor[];
  downloaded: RepertoireColor[];
}

const COLORS: RepertoireColor[] = ["w", "b"];

/**
 * Reconcile local and cloud. Local data is never lost on failure: the cloud is
 * only read first, local writes happen only for colors the cloud wins, and any
 * thrown error leaves local storage as it was (upload errors happen after local
 * is unchanged). `now` is injectable for tests.
 */
export async function syncRepertoire(
  cloud: RepertoireCloud,
  local: RepertoireLocal = browserRepertoire,
  now: () => number = Date.now,
): Promise<RepertoireSyncResult> {
  const remoteRows = await cloud.fetch();
  const stored = local.load();
  const result: RepertoireSyncResult = { uploaded: [], downloaded: [] };
  const toUpload: CloudRepertoireRow[] = [];
  const adopt: { color: RepertoireColor; pgn: string; at: number }[] = [];

  for (const color of COLORS) {
    const side: RepertoireSide = { text: stored[color], at: color === "w" ? stored.wAt : stored.bAt };
    const row = remoteRows.find((r) => r.color === color);
    const remote = row ? { text: row.pgn, at: row.at } : null;
    const action = mergeRepertoireSide(side, remote);
    if (action.kind === "upload") {
      if (side.text.length > MAX_REPERTOIRE_CHARS) throw new Error("Repertoire is too large to sync (about 1.5 MB max).");
      // Unstamped data (saved before timestamps) is stamped now; it has never been compared with the cloud.
      toUpload.push({ color, pgn: side.text, at: side.at || now() });
    } else if (action.kind === "download") {
      if (action.backupLocal) local.backup(color, side.text);
      adopt.push({ color, pgn: remote!.text, at: remote!.at });
    } else if (action.adoptAt !== undefined) {
      adopt.push({ color, pgn: side.text, at: action.adoptAt });
    }
  }

  for (const a of adopt) {
    const err = local.save(a.color, a.pgn, a.at);
    if (err) throw new Error(err);
    if (a.pgn !== stored[a.color]) result.downloaded.push(a.color);
  }
  if (toUpload.length) {
    const saved = await cloud.upsert(toUpload);
    for (const row of toUpload) {
      result.uploaded.push(row.color);
      // Keep the time the server stored (it may clamp), so both sides compare equal next time.
      const at = saved.find((r) => r.color === row.color)?.at ?? row.at;
      const err = local.save(row.color, row.pgn, at);
      if (err) throw new Error(err);
    }
  }
  return result;
}

/** Supabase implementation of RepertoireCloud for the signed-in user (RLS scopes rows to them). */
export function supabaseRepertoireCloud(client: SupabaseClient, userId: string): RepertoireCloud {
  const toRow = (r: { color: string; pgn: string; updated_at: string }): CloudRepertoireRow => ({
    color: r.color as RepertoireColor,
    pgn: r.pgn,
    at: Date.parse(r.updated_at),
  });
  return {
    async fetch() {
      const { data, error } = await client.from("repertoires").select("color, pgn, updated_at");
      if (error) throw new Error(error.message);
      return (data ?? []).map(toRow).filter((r) => (r.color === "w" || r.color === "b") && Number.isFinite(r.at));
    },
    async upsert(rows) {
      const { data, error } = await client
        .from("repertoires")
        .upsert(
          rows.map((r) => ({ user_id: userId, color: r.color, pgn: r.pgn, updated_at: new Date(r.at).toISOString() })),
          { onConflict: "user_id,color" },
        )
        .select("color, pgn, updated_at");
      if (error) throw new Error(error.message);
      return (data ?? []).map(toRow);
    },
  };
}
