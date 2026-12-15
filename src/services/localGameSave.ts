/**
 * Side-effecting half of saving games vs the engine: store + cloud queue + background analysis.
 * Pure parts (record, guards, idempotence) live in localGames.ts.
 */
import { cloudSync } from "./cloudSync";
import { gameStore } from "./gameStore";
import { buildLocalGameRecord, saveLocalGameOnce, shouldAutosaveGame, withAnalysis, type AutosaveGuard, type LocalGameInput } from "./localGames";
import { syncService } from "./syncService";
import type { GameAnalysisReport } from "../types/chess";

/** Saves a finished game vs the engine once. Returns its id when it is (or already was) saved, else null. */
export async function autosaveLocalGame(guard: AutosaveGuard, input: LocalGameInput): Promise<string | null> {
  if (!shouldAutosaveGame(guard)) return null;
  const record = buildLocalGameRecord(input);
  try {
    if (await saveLocalGameOnce(gameStore, record)) {
      cloudSync.queuePush([record]);
      void syncService.analyzePending(); // low priority, own engine; a live game pauses it
    }
    return record.id;
  } catch (e) {
    console.warn("Could not save the game:", e);
    return null;
  }
}

/** "Add to training plan" for a game that was saved automatically: attach the analysis to the same record. */
export async function attachAnalysisToSavedGame(id: string, report: GameAnalysisReport): Promise<boolean> {
  const existing = await gameStore.get(id);
  if (!existing) return false;
  const updated = withAnalysis(existing, report);
  await gameStore.put(updated);
  cloudSync.queuePush([updated]);
  return true;
}
