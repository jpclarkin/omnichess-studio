import { describe, expect, it } from "vitest";
import { fromCloudRow, mergeRemoteGame, toCloudRow } from "../services/cloudRecord";
import type { GameRecord } from "../services/gameStore";
import type { GameAnalysisReport } from "../types/chess";

const game: GameRecord = {
  id: "lichess:abc123",
  platform: "lichess",
  url: "https://lichess.org/abc123",
  endTime: Date.UTC(2026, 11, 6, 20, 0, 0),
  timeClass: "blitz",
  initialSeconds: 300,
  rated: true,
  white: { name: "me", rating: 1264 },
  black: { name: "them", rating: 1250 },
  playerColor: "w",
  outcome: "win",
  termination: "resign",
  eco: "C50",
  openingName: "Italian Game",
  pgn: "1. e4 e5 *",
  analysis: null,
  analysisError: null,
};
const report = { moves: [] } as unknown as GameAnalysisReport;

describe("cloud game rows", () => {
  it("round-trips a game and keeps analysis out of the record", () => {
    const analyzed = { ...game, analysis: report };
    const row = toCloudRow(analyzed, "user-1");
    expect(row.user_id).toBe("user-1");
    expect(row.end_time).toBe("2026-12-06T20:00:00.000Z");
    expect("analysis" in row.record).toBe(false);
    expect("analysisError" in row.record).toBe(false);
    expect(row.analysis).toBe(report);
    expect(fromCloudRow(row)).toEqual(analyzed);
  });

  it("leaves analysis columns out when asked, so an upsert can't clear them", () => {
    const row = toCloudRow(game, "user-1", false);
    expect("analysis" in row).toBe(false);
    expect("analysis_error" in row).toBe(false);
  });

  it("only lets a remote copy add analysis the local copy lacks", () => {
    const remoteAnalyzed = { ...game, analysis: report };
    expect(mergeRemoteGame(undefined, game)).toEqual(game);
    expect(mergeRemoteGame(game, remoteAnalyzed)?.analysis).toBe(report);
    expect(mergeRemoteGame(remoteAnalyzed, game)).toBeNull();
    expect(mergeRemoteGame(game, game)).toBeNull();
  });
});
