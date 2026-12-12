/** Small per-browser conveniences for the line recorder. Storage is injectable for tests; every access is guarded. */
export const COURSE_KEY = "omnichess_record_line_course_v1";
export const OPEN_RECORDER_KEY = "omnichess_open_recorder_v1";

import { clearPanel, peekPanel, requestPanel } from "./openPanelRequest";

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
export function requestOpenRecorder(store: Store | null = session(), now = Date.now()): void {
  requestPanel(OPEN_RECORDER_KEY, "recorder", store, now);
}

/** True while a fresh request exists. Does not clear it (the recorder clears it once it is open and in view). */
export function peekOpenRecorder(store: Store | null = session(), now = Date.now()): boolean {
  return peekPanel(OPEN_RECORDER_KEY, "recorder", store, now);
}

export function clearOpenRecorder(store: Store | null = session()): void {
  clearPanel(OPEN_RECORDER_KEY, store);
}
