/** One-shot flag: open the Opening Explorer's My games with the theory builder expanded. Same pattern as lineRecorderPrefs (see openPanelRequest). */
export const OPEN_THEORY_BUILDER_KEY = "omnichess_open_theory_builder_v1";

import { clearPanel, peekPanel, requestPanel } from "./openPanelRequest";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const session = (): Store | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};

export function requestOpenTheoryBuilder(store: Store | null = session(), now = Date.now()): void {
  requestPanel(OPEN_THEORY_BUILDER_KEY, "builder", store, now);
}

/** True while a fresh request exists. Does not clear it (the builder clears it once it is open and in view). */
export function peekOpenTheoryBuilder(store: Store | null = session(), now = Date.now()): boolean {
  return peekPanel(OPEN_THEORY_BUILDER_KEY, "builder", store, now);
}

export function clearOpenTheoryBuilder(store: Store | null = session()): void {
  clearPanel(OPEN_THEORY_BUILDER_KEY, store);
}
