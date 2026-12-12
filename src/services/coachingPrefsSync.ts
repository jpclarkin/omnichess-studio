/**
 * Optional cloud copy of the coaching preferences (Supabase table `coaching_prefs`,
 * one row per user). Same rule as the repertoire: last write wins by the time of the
 * edit (stamped on the device). Local preferences are kept as a backup before a cloud
 * copy replaces ones that were saved without a timestamp.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  backupCoachingPrefs,
  loadCoachingPrefs,
  parsePrefs,
  samePrefs,
  saveCoachingPrefsAt,
  type CoachingPrefs,
} from "./coachingPrefs";

export type PrefsMergeAction =
  | { kind: "none"; adoptAt?: number }
  | { kind: "upload" }
  | { kind: "download"; backupLocal: boolean };

/**
 * Decide what to do. No cloud row: upload local unless it was never saved (defaults).
 * Same content: nothing (adopt the cloud time so comparing stops). Otherwise the newer
 * edit wins; on a tie the cloud wins. Never-saved local preferences (at 0) are the oldest.
 */
export function mergePrefs(local: CoachingPrefs, remote: { prefs: CoachingPrefs; at: number } | null): PrefsMergeAction {
  if (!remote) return local.updatedAt > 0 ? { kind: "upload" } : { kind: "none" };
  if (samePrefs(local, remote.prefs)) return { kind: "none", adoptAt: local.updatedAt === remote.at ? undefined : remote.at };
  if (local.updatedAt > remote.at) return { kind: "upload" };
  // Saved local edits are parked first, so a cloud copy never silently destroys them.
  return { kind: "download", backupLocal: local.updatedAt > 0 };
}

export interface CloudPrefsRow {
  prefs: unknown;
  /** ms since epoch */
  at: number;
}

export interface PrefsCloud {
  fetch(): Promise<CloudPrefsRow | null>;
  /** Writes the row and returns it as stored (the server may clamp the time). */
  upsert(row: CloudPrefsRow): Promise<CloudPrefsRow>;
}

export interface PrefsLocal {
  load(): CoachingPrefs;
  save(prefs: CoachingPrefs, at: number): string | null;
  backup(prefs: CoachingPrefs): void;
}

export const browserPrefs: PrefsLocal = {
  load: loadCoachingPrefs,
  save: (p, at) => saveCoachingPrefsAt(p, at, "cloud"),
  backup: backupCoachingPrefs,
};

export type PrefsSyncResult = "uploaded" | "downloaded" | "unchanged";

export async function syncCoachingPrefs(
  cloud: PrefsCloud,
  local: PrefsLocal = browserPrefs,
  now: () => number = Date.now,
): Promise<PrefsSyncResult> {
  const row = await cloud.fetch();
  const mine = local.load();
  const remote = row ? { prefs: parsePrefs(row.prefs), at: row.at } : null;
  const action = mergePrefs(mine, remote);
  if (action.kind === "download") {
    if (action.backupLocal) local.backup(mine);
    const err = local.save(remote!.prefs, remote!.at);
    if (err) throw new Error(err);
    return "downloaded";
  }
  if (action.kind === "upload") {
    const at = mine.updatedAt || now();
    const saved = await cloud.upsert({ prefs: { ...mine, updatedAt: at }, at });
    const err = local.save(mine, saved.at);
    if (err) throw new Error(err);
    return "uploaded";
  }
  if (action.adoptAt !== undefined) {
    const err = local.save(mine, action.adoptAt);
    if (err) throw new Error(err);
  }
  return "unchanged";
}

/** Supabase implementation of PrefsCloud for the signed-in user (RLS scopes rows to them). */
export function supabasePrefsCloud(client: SupabaseClient, userId: string): PrefsCloud {
  const toRow = (r: { prefs: unknown; updated_at: string }): CloudPrefsRow => ({ prefs: r.prefs, at: Date.parse(r.updated_at) });
  return {
    async fetch() {
      const { data, error } = await client.from("coaching_prefs").select("prefs, updated_at").maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      const row = toRow(data);
      return Number.isFinite(row.at) ? row : null;
    },
    async upsert(row) {
      const { data, error } = await client
        .from("coaching_prefs")
        .upsert({ user_id: userId, prefs: row.prefs, updated_at: new Date(row.at).toISOString() }, { onConflict: "user_id" })
        .select("prefs, updated_at")
        .single();
      if (error) throw new Error(error.message);
      return toRow(data);
    },
  };
}
