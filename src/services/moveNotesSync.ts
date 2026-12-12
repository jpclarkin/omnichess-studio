/**
 * Optional cloud copy of move notes (Supabase table `move_notes`). The local store stays primary and
 * works alone; everything here takes the cloud and the store as arguments so it runs (and is tested)
 * without a network.
 *
 * Last write wins per note by `updatedAt` (a ms time stamped on the device; the server clamps it to its
 * own clock). Deletes travel as tombstones (`deleted: true`). Pull first, so a newer remote edit is
 * merged before we upload and never overwritten by an older local copy; then upload what is still
 * unsent, in batches. Failures throw; whatever already succeeded stays done, and the notes stay local
 * and unsent for the next run (this includes the table not being migrated yet).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MoveNotes, StoredNote } from "./moveNotes";
import { chunk, type CursorStore } from "./practiceSync";

export const NOTES_UPLOAD_BATCH = 100;
export const NOTES_PULL_PAGE = 500;
/**
 * Pull this far before the saved cursor. A device uploads its edit with the time of the edit, which can
 * be older than the cursor of a device that already pulled; re-reading a day is cheap (notes are tiny)
 * and merging by updatedAt makes the overlap harmless.
 */
export const NOTES_PULL_OVERLAP_MS = 24 * 3600 * 1000;
const CURSOR_PREFIX = "omnichess_notes_pulled_v1_";

export interface CloudNoteRow {
  id: string;
  note: unknown;
  deleted: boolean;
  /** ISO time; server-side, clamped to the server's clock. */
  updated_at?: string;
}

export function toCloudNoteRow(n: StoredNote): CloudNoteRow {
  const { deleted, sent: _sent, ...note } = n;
  void _sent;
  return { id: n.id, note, deleted: !!deleted, updated_at: new Date(n.updatedAt).toISOString() };
}

export interface NotesCloud {
  /** Insert or replace by id. */
  upsert(rows: CloudNoteRow[]): Promise<void>;
  /** Rows whose updated_at is at or after `sinceIso` (null = all), oldest first, at most `limit`. */
  fetchSince(sinceIso: string | null, limit: number): Promise<CloudNoteRow[]>;
}

export function notesPullStartIso(cursor: string | null): string | null {
  if (!cursor) return null;
  const t = Date.parse(cursor);
  return Number.isFinite(t) ? new Date(Math.max(0, t - NOTES_PULL_OVERLAP_MS)).toISOString() : null;
}

export function browserNotesCursor(userId: string): CursorStore {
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

export interface NotesSyncResult {
  uploaded: number;
  downloaded: number;
}

export async function syncMoveNotes(cloud: NotesCloud, notes: MoveNotes, cursor: CursorStore): Promise<NotesSyncResult> {
  const result: NotesSyncResult = { uploaded: 0, downloaded: 0 };

  let since = notesPullStartIso(cursor.get());
  for (;;) {
    const rows = await cloud.fetchSince(since, NOTES_PULL_PAGE);
    if (!rows.length) break;
    result.downloaded += await notes.mergeRemote(rows.map((r) => ({ note: r.note, deleted: r.deleted === true })));
    const last = rows[rows.length - 1].updated_at;
    if (!last || Number.isNaN(Date.parse(last))) break;
    const saved = cursor.get();
    if (!saved || Date.parse(last) > Date.parse(saved)) cursor.set(last);
    if (rows.length < NOTES_PULL_PAGE || since === last) break;
    since = last;
  }

  for (const batch of chunk(await notes.unsent(), NOTES_UPLOAD_BATCH)) {
    await cloud.upsert(batch.map(toCloudNoteRow));
    await notes.markSent(batch.map((n) => ({ id: n.id, updatedAt: n.updatedAt })));
    result.uploaded += batch.length;
  }
  return result;
}

/** Supabase implementation of NotesCloud for the signed-in user (RLS scopes rows to them). */
export function supabaseNotesCloud(client: SupabaseClient, userId: string): NotesCloud {
  return {
    async upsert(rows) {
      const { error } = await client.from("move_notes").upsert(
        rows.map((r) => ({ user_id: userId, id: r.id, note: r.note, deleted: r.deleted, updated_at: r.updated_at })),
        { onConflict: "user_id,id" },
      );
      if (error) throw new Error(error.message);
    },
    async fetchSince(sinceIso, limit) {
      let q = client.from("move_notes").select("id, note, deleted, updated_at");
      if (sinceIso) q = q.gte("updated_at", sinceIso);
      const { data, error } = await q.order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(limit);
      if (error) throw new Error(error.message);
      return (data ?? []) as CloudNoteRow[];
    },
  };
}

/** True when an error message means the table is not migrated yet. */
export const isMissingNotesTable = (message: string) => /relation .*move_notes|schema cache|does not exist|Could not find the table/i.test(message);

/** "Notes: N waiting" (empty when nothing waits and nothing is wrong). */
export function notesStatusText(s: { notesError: string | null; notesUnsent: number }): string {
  const n = Math.max(0, Math.floor(s.notesUnsent || 0));
  if (s.notesError) return `Notes: ${s.notesError}${n ? ` · ${n} waiting` : ""}`;
  return n ? `Notes: ${n} waiting` : "";
}
