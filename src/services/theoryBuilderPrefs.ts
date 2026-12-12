/** One-shot flag: open the Opening Explorer's My games with the theory builder expanded. Same pattern as lineRecorderPrefs. */
export const OPEN_THEORY_BUILDER_KEY = "omnichess_open_theory_builder_v1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const session = (): Store | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};

export function requestOpenTheoryBuilder(store: Store | null = session()): void {
  try {
    store?.setItem(OPEN_THEORY_BUILDER_KEY, "1");
  } catch {
    /* best effort */
  }
}

/** True when the flag is set, without clearing it (so the page can choose the right tab first). */
export function peekOpenTheoryBuilder(store: Store | null = session()): boolean {
  try {
    return store?.getItem(OPEN_THEORY_BUILDER_KEY) === "1";
  } catch {
    return false;
  }
}

/** One-shot: true once if the flag was set, and clears it. */
export function consumeOpenTheoryBuilder(store: Store | null = session()): boolean {
  try {
    if (store?.getItem(OPEN_THEORY_BUILDER_KEY) !== "1") return false;
    store.removeItem(OPEN_THEORY_BUILDER_KEY);
    return true;
  } catch {
    return false;
  }
}
