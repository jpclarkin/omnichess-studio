/** Which Engine Trainer exercise is open: remembered across reloads. */
export type TrainerMode = "match" | "eval";
export const TRAINER_MODE_KEY = "omnichess_engine_trainer_mode_v1";

export function parseTrainerMode(raw: string | null | undefined): TrainerMode {
  return raw === "eval" ? "eval" : "match";
}

export function loadTrainerMode(): TrainerMode {
  try {
    return parseTrainerMode(localStorage.getItem(TRAINER_MODE_KEY));
  } catch {
    return "match";
  }
}

export function saveTrainerMode(m: TrainerMode): void {
  try {
    localStorage.setItem(TRAINER_MODE_KEY, m);
  } catch {
    /* storage unavailable */
  }
}

/** Which Match-tab exercise is open: "calc" (Calculate the line, the default) or "step" (Step by step). */
export type MatchMode = "calc" | "step";
export const MATCH_MODE_KEY = "omnichess_match_mode_v1";

export const parseMatchMode = (raw: string | null | undefined): MatchMode => (raw === "step" ? "step" : "calc");

export function loadMatchMode(): MatchMode {
  try {
    return parseMatchMode(localStorage.getItem(MATCH_MODE_KEY));
  } catch {
    return "calc";
  }
}

export function saveMatchMode(m: MatchMode): void {
  try {
    localStorage.setItem(MATCH_MODE_KEY, m);
  } catch {
    /* storage unavailable */
  }
}
