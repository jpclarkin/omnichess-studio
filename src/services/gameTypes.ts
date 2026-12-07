/**
 * Game record types, kept free of browser APIs and runtime imports so the
 * `sync-games` Edge Function (Deno) can type-check against them too.
 */
import type { GameAnalysisReport } from "../types/chess.ts";

export type Platform = "chess.com" | "lichess" | "local";
export type Outcome = "win" | "loss" | "draw";
export type TimeClass = "bullet" | "blitz" | "rapid" | "classical" | "daily" | "unknown";

export interface GameRecord {
  /** `${platform}:${platformId}` */
  id: string;
  platform: Platform;
  url: string;
  /** Unix ms when the game ended. */
  endTime: number;
  timeClass: TimeClass;
  /** Initial clock in seconds (if known), e.g. 600 for 10+0. */
  initialSeconds: number | null;
  rated: boolean;
  white: { name: string; rating: number | null };
  black: { name: string; rating: number | null };
  playerColor: "w" | "b";
  outcome: Outcome;
  /** How the game ended, e.g. "resigned", "timeout", "checkmated". */
  termination: string;
  eco: string | null;
  openingName: string | null;
  pgn: string;
  analysis: GameAnalysisReport | null;
  analysisError?: string | null;
}
