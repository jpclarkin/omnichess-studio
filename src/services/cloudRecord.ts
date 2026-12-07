/**
 * Mapping between the app's GameRecord and a row in the cloud `games` table.
 * Shared by the browser app and the `sync-games` Edge Function, so it must stay
 * dependency-free (type imports with `.ts` extensions, from dependency-free files only).
 */
import type { GameAnalysisReport } from "../types/chess.ts";
import type { GameRecord } from "./gameTypes.ts";

export interface CloudGameRow {
  user_id: string;
  id: string;
  platform: string;
  /** ISO timestamp. */
  end_time: string;
  /** GameRecord without `analysis` / `analysisError`. */
  record: Omit<GameRecord, "analysis" | "analysisError">;
  analysis?: GameAnalysisReport | null;
  analysis_error?: string | null;
  updated_at?: string;
}

/** Row for the cloud table. `withAnalysis: false` leaves the analysis columns out, so an upsert won't touch them. */
export function toCloudRow(game: GameRecord, userId: string, withAnalysis = true): CloudGameRow {
  const record: Partial<GameRecord> = { ...game };
  delete record.analysis;
  delete record.analysisError;
  const row: CloudGameRow = {
    user_id: userId,
    id: game.id,
    platform: game.platform,
    end_time: new Date(game.endTime).toISOString(),
    record: record as CloudGameRow["record"],
  };
  if (withAnalysis) {
    row.analysis = game.analysis ?? null;
    row.analysis_error = game.analysisError ?? null;
  }
  return row;
}

export function fromCloudRow(row: CloudGameRow): GameRecord {
  return { ...row.record, analysis: row.analysis ?? null, analysisError: row.analysis_error ?? null };
}

/**
 * What to store locally for a game that came from the cloud, or null to keep
 * the local copy. Remote wins only when it adds an analysis the local copy lacks.
 */
export function mergeRemoteGame(local: GameRecord | undefined, remote: GameRecord): GameRecord | null {
  if (!local) return remote;
  if (!local.analysis && remote.analysis) return { ...local, analysis: remote.analysis, analysisError: null };
  return null;
}

export interface PullCursor {
  /** ISO `updated_at` of the last row read. */
  at: string;
  /** Its game id; rows share timestamps, so the cursor is the pair. */
  id: string;
}

/** How far before the saved cursor each pull starts, to catch writes that committed late. */
export const PULL_OVERLAP_MS = 10 * 60 * 1000;

/** Parses a Postgres timestamp, whose six-digit fractions aren't standard for Date.parse, as ms. */
export function parseDbTime(ts: string): number {
  return Date.parse(ts.replace(/(\.\d{3})\d+/, "$1"));
}

/** Where a pull should start: the saved cursor moved back by the overlap. */
export function pullStart(saved: PullCursor | null): PullCursor {
  const at = saved ? parseDbTime(saved.at) : NaN;
  if (!Number.isFinite(at)) return { at: "1970-01-01T00:00:00.000Z", id: "" };
  return { at: new Date(at - PULL_OVERLAP_MS).toISOString(), id: "" };
}

/** PostgREST filter for rows after `c` in (updated_at, id) order. */
export function afterCursorFilter(c: PullCursor): string {
  const q = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  return `updated_at.gt.${q(c.at)},and(updated_at.eq.${q(c.at)},id.gt.${q(c.id)})`;
}
