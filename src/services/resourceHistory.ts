/**
 * Memory of which resource the weekly plan picked for each focus area, so the same article or video does
 * not come back week after week. Pure helpers plus a small localStorage wrapper (all reads are defensive).
 * Keyed by focus id and generic: any string focus id works, including future pattern-based ones.
 */
export const RESOURCE_HISTORY_KEY = "omnichess_resource_history_v1";
export const RESOURCE_HISTORY_CAP = 60;
/** Number of earlier weeks whose picks are avoided for a focus area. */
export const RESOURCE_AVOID_WEEKS = 6;

export interface ResourceHistoryEntry {
  /** weekKey of the plan the pick belongs to (sortable "YYYY-MM-DD" Monday). */
  week: string;
  focus: string;
  resourceId: string;
}

/** Parses stored JSON into valid entries; anything malformed is dropped. Never throws. */
export function parseHistory(raw: string | null | undefined): ResourceHistoryEntry[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: ResourceHistoryEntry[] = [];
  for (const e of data) {
    if (!e || typeof e !== "object") continue;
    const { week, focus, resourceId } = e as Record<string, unknown>;
    if (typeof week !== "string" || typeof focus !== "string" || typeof resourceId !== "string") continue;
    if (!week || !focus || !resourceId) continue;
    const k = `${week}|${focus}`;
    if (seen.has(k)) continue; // first record for a week+focus wins
    seen.add(k);
    out.push({ week, focus, resourceId });
  }
  return out.slice(-RESOURCE_HISTORY_CAP);
}

/** The id already picked for this week and focus, if any. */
export function recordedPick(history: readonly ResourceHistoryEntry[], week: string, focus: string): string | undefined {
  return history.find((e) => e.week === week && e.focus === focus)?.resourceId;
}

/** Adds a pick unless this week+focus already has one (the first pick sticks). Newest entries are kept past the cap. */
export function recordPick(history: readonly ResourceHistoryEntry[], week: string, focus: string, resourceId: string): ResourceHistoryEntry[] {
  if (recordedPick(history, week, focus)) return [...history];
  return [...history, { week, focus, resourceId }].slice(-RESOURCE_HISTORY_CAP);
}

/**
 * Ids picked for `focus` in the last `weeks` earlier weeks, oldest first, so position doubles as recency.
 * Entries from `week` itself or later are ignored, which keeps a past week's choice independent of the future.
 */
export function priorPicks(history: readonly ResourceHistoryEntry[], week: string, focus: string, weeks = RESOURCE_AVOID_WEEKS): string[] {
  return history
    .filter((e) => e.focus === focus && e.week < week)
    .sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : 0))
    .slice(-weeks)
    .map((e) => e.resourceId);
}

export function loadResourceHistory(): ResourceHistoryEntry[] {
  try {
    return parseHistory(localStorage.getItem(RESOURCE_HISTORY_KEY));
  } catch {
    return [];
  }
}

export function saveResourceHistory(history: readonly ResourceHistoryEntry[]): void {
  try {
    localStorage.setItem(RESOURCE_HISTORY_KEY, JSON.stringify(history.slice(-RESOURCE_HISTORY_CAP)));
  } catch {
    /* storage unavailable or full: rotation just falls back to the deterministic pick */
  }
}
