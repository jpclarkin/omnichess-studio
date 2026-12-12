import type { SyncStatus } from "./syncService";

export type InlineStatusKind = "busy" | "error" | "ok";

/** How long a transient result ("No new games.", "Found N new games.") stays before it fades to "Last sync ...". */
export const TRANSIENT_STATUS_MS = 15_000;

/** "just now", "24 min ago", "3 h ago", "2 d ago" ("never" without a time). */
export function relativeTimeAgo(t: number | null, now: number): string {
  if (!t) return "never";
  const mins = Math.round((now - t) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

/**
 * The short status shown on the My Improvement title row (one line, truncated, so it never moves the page).
 * Returns null when there is nothing to say. While analyzing, the longer progress text replaces the short message.
 */
export function inlineSyncStatus(
  status: Pick<SyncStatus, "phase" | "message"> & Partial<Pick<SyncStatus, "messageAt" | "lastSyncAt">>,
  hasAccounts: boolean,
  /** Long progress text to show instead of the short message while an analysis runs. */
  analysisText?: string,
  now: number = Date.now(),
): { kind: InlineStatusKind; text: string; neutral?: boolean } | null {
  if (!hasAccounts) return null;
  const busy = status.phase === "fetching" || status.phase === "analyzing";
  if (!busy && !status.message) return null;
  const kind: InlineStatusKind = busy ? "busy" : status.phase === "error" ? "error" : "ok";
  // A finished result is only news for a few seconds; after that the line settles to a neutral "Last sync ..." so it
  // can't claim "No new games." half an hour later. Same single line, so nothing moves.
  if (kind === "ok" && status.messageAt != null && now - status.messageAt >= TRANSIENT_STATUS_MS) {
    return status.lastSyncAt ? { kind, text: `Last sync ${relativeTimeAgo(status.lastSyncAt, now)}`, neutral: true } : null;
  }
  return { kind, text: (status.phase === "analyzing" && analysisText) || status.message || (status.phase === "analyzing" ? "Analyzing…" : "Checking for new games…") };
}

/** Long progress line for a running analysis: what is done, speed and time left. */
export function analysisProgressText(p: {
  done: number;
  total: number;
  analyzedCount: number;
  gameCount: number;
  perMin: number | null;
  etaLabel: string | null;
}): string {
  return (
    `Analyzed ${p.done} of ${p.total} queued · ${p.analyzedCount} of ${p.gameCount} stored games done` +
    (p.perMin ? ` · ${p.perMin.toFixed(p.perMin < 10 ? 1 : 0)} games/min` : "") +
    (p.etaLabel ? ` · about ${p.etaLabel} left` : "")
  );
}

/** The "N stored games aren't analyzed yet" sentence that follows the sync line ("" when nothing waits). */
export function queueNote(pendingCount: number, paused: boolean): string {
  if (pendingCount > 0) {
    return `${paused ? "analysis paused · " : ""}${pendingCount} ${pendingCount === 1 ? "game isn't" : "games aren't"} analyzed yet`;
  }
  return paused ? "analysis paused" : "";
}
