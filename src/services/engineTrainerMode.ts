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
