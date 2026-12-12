/**
 * One-shot "open this panel" request carried across a tab switch (sessionStorage).
 * Stored as JSON `{panel, at}`. The panel PEEKS on mount (pure, safe under StrictMode
 * and Suspense re-runs) and clears the request itself only after it has opened and
 * scrolled into view. Requests expire after OPEN_REQUEST_TTL_MS.
 */
export type OpenPanel = "recorder" | "builder";
export const OPEN_REQUEST_TTL_MS = 60_000;

export type RequestStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function sessionStore(): RequestStore | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function requestPanel(key: string, panel: OpenPanel, store: RequestStore | null = sessionStore(), now = Date.now()): void {
  try {
    store?.setItem(key, JSON.stringify({ panel, at: now }));
  } catch {
    /* best effort */
  }
}

/** True when a fresh request for this panel exists. Never clears it (so double reads agree). */
export function peekPanel(key: string, panel: OpenPanel, store: RequestStore | null = sessionStore(), now = Date.now()): boolean {
  try {
    const raw = store?.getItem(key);
    if (!raw) return false;
    const v = JSON.parse(raw) as { panel?: unknown; at?: unknown };
    if (v.panel !== panel || typeof v.at !== "number") return false;
    const age = now - v.at;
    return age >= 0 && age <= OPEN_REQUEST_TTL_MS;
  } catch {
    return false;
  }
}

export function clearPanel(key: string, store: RequestStore | null = sessionStore()): void {
  try {
    store?.removeItem(key);
  } catch {
    /* best effort */
  }
}
