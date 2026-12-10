/**
 * "Open the Accounts panel" request, shared between App (which switches to My Improvement) and SyncPanel
 * (which owns the form state). The request is remembered until a panel consumes it, because SyncPanel
 * is lazy-loaded and may not be mounted yet when the request is made.
 */
let pending = false;
const listeners = new Set<() => void>();

export const accountsRequest = {
  request(): void {
    pending = true;
    listeners.forEach((l) => l());
  },
  /** Returns true once per request. */
  consume(): boolean {
    const was = pending;
    pending = false;
    return was;
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
