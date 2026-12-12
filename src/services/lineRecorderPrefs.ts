/** Small per-browser conveniences for the line recorder. Storage is injectable for tests; every access is guarded. */
export const COURSE_KEY = "omnichess_record_line_course_v1";
export const OPEN_RECORDER_KEY = "omnichess_open_recorder_v1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const local = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
const session = (): Store | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};

export function loadCourse(store: Store | null = local()): string {
  try {
    return store?.getItem(COURSE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveCourse(course: string, store: Store | null = local()): void {
  try {
    store?.setItem(COURSE_KEY, course);
  } catch {
    /* best effort */
  }
}

/** Ask the next mount of the Opening Explorer's My games to open the recorder. */
export function requestOpenRecorder(store: Store | null = session()): void {
  try {
    store?.setItem(OPEN_RECORDER_KEY, "1");
  } catch {
    /* best effort */
  }
}

/** True when the flag is set, without clearing it (so the page can choose the right tab first). */
export function peekOpenRecorder(store: Store | null = session()): boolean {
  try {
    return store?.getItem(OPEN_RECORDER_KEY) === "1";
  } catch {
    return false;
  }
}

/** One-shot: true once if the flag was set, and clears it. */
export function consumeOpenRecorder(store: Store | null = session()): boolean {
  try {
    if (store?.getItem(OPEN_RECORDER_KEY) !== "1") return false;
    store.removeItem(OPEN_RECORDER_KEY);
    return true;
  } catch {
    return false;
  }
}
