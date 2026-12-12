/**
 * Status line for the cloud practice log: when it last synced (kept per user, so it survives a reload) and how
 * many local events are still waiting to upload. Pure helpers; the storage is injected so tests need no browser.
 */

const LAST_SYNC_PREFIX = "omnichess_practice_last_sync_v1_";

export interface MiniStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): MiniStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The saved last-sync time for this user, or null when missing, unreadable or not a sensible time. */
export function loadPracticeLastSync(userId: string, storage: MiniStorage | null = browserStorage()): number | null {
  try {
    const raw = storage?.getItem(LAST_SYNC_PREFIX + userId);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 && n <= Date.now() + 86_400_000 ? Math.floor(n) : null;
  } catch {
    return null;
  }
}

export function savePracticeLastSync(userId: string, at: number, storage: MiniStorage | null = browserStorage()): void {
  try {
    storage?.setItem(LAST_SYNC_PREFIX + userId, String(Math.floor(at)));
  } catch {
    /* a lost timestamp only means the status reads "not synced yet" after a reload */
  }
}

export interface PracticeStatusInput {
  practiceError: string | null;
  practiceLastSyncAt: number | null;
  practiceUnsent: number;
}

/** "synced <time>, N waiting to upload". The waiting count always shows, including "0 waiting". An error replaces the first part but keeps the count. */
export function practiceStatusText(s: PracticeStatusInput, formatTime: (t: number) => string = (t) => new Date(t).toLocaleString()): string {
  const n = Math.max(0, Math.floor(s.practiceUnsent || 0));
  if (s.practiceError) return `${s.practiceError} · ${n} waiting to upload`;
  const synced = s.practiceLastSyncAt ? `synced ${formatTime(s.practiceLastSyncAt)}` : "not synced yet";
  return `${synced}, ${n} waiting to upload`;
}
