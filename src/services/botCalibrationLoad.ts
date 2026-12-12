/** Reads the archive and returns the user's calibration (side-effecting half; the maths is in botCalibration.ts). */
import { gameStore } from "./gameStore";
import { botResults, estimateOffset, type BotResult, type OffsetEstimate } from "./botCalibration";
import { latestRatingsByClass } from "./playItOut";

export interface CalibrationData {
  results: BotResult[];
  offset: OffsetEstimate | null;
}

export async function loadCalibration(): Promise<CalibrationData> {
  try {
    const games = await gameStore.all();
    const results = botResults(games);
    return { results, offset: estimateOffset(results, latestRatingsByClass(games)) };
  } catch {
    return { results: [], offset: null };
  }
}
