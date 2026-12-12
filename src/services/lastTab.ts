import type { GameMode } from "../types/chess";

export const LAST_TAB_KEY = "omnichess_last_tab_v1";

/** Tabs that are safe to reopen on reload. Review ("analysis") needs a game, so it is never restored. */
const RESTORABLE: readonly GameMode[] = ["training", "puzzles", "engine-match", "openings", "pass-play"];

/** The tab to start on: the saved one if it is restorable, otherwise Play (vs-computer). */
export function parseLastTab(raw: string | null | undefined): GameMode {
  return RESTORABLE.includes(raw as GameMode) ? (raw as GameMode) : "vs-computer";
}

export function readLastTab(): GameMode {
  try {
    return parseLastTab(localStorage.getItem(LAST_TAB_KEY));
  } catch {
    return "vs-computer";
  }
}

/** Remember the tab. Review is stored as Play so a reload never lands in it. */
export function saveLastTab(mode: GameMode): void {
  try {
    localStorage.setItem(LAST_TAB_KEY, mode === "analysis" ? "vs-computer" : mode);
  } catch {
    /* storage unavailable */
  }
}
