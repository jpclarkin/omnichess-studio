import type { SyncStatus } from "./syncService";

export type InlineStatusKind = "busy" | "error" | "ok";

/**
 * The short status shown on the My Improvement title row (one line, truncated, so it never moves the page).
 * Returns null when there is nothing to say. While analyzing, the longer progress text replaces the short message.
 */
export function inlineSyncStatus(
  status: Pick<SyncStatus, "phase" | "message">,
  hasAccounts: boolean,
  /** Long progress text to show instead of the short message while an analysis runs. */
  analysisText?: string,
): { kind: InlineStatusKind; text: string } | null {
  if (!hasAccounts) return null;
  const busy = status.phase === "fetching" || status.phase === "analyzing";
  if (!busy && !status.message) return null;
  const kind: InlineStatusKind = busy ? "busy" : status.phase === "error" ? "error" : "ok";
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
