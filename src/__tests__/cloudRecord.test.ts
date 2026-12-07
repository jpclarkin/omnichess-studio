import { describe, expect, it } from "vitest";
import { afterCursorFilter, fromCloudRow, mergeRemoteGame, parseDbTime, PULL_OVERLAP_MS, pullStart, toCloudRow } from "../services/cloudRecord";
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

describe("pull cursor", () => {
  it("starts from the beginning with no saved cursor", () => {
    expect(pullStart(null)).toEqual({ at: "1970-01-01T00:00:00.000Z", id: "" });
  });

  it("starts a little before the saved cursor to catch late writes", () => {
    const start = pullStart({ at: "2026-12-07T03:00:00.123456+00:00", id: "lichess:zzz" });
    expect(Date.parse("2026-12-07T03:00:00.123Z") - Date.parse(start.at)).toBe(PULL_OVERLAP_MS);
    expect(start.id).toBe("");
  });

  it("pages on (updated_at, id) so rows with the same timestamp aren't skipped", () => {
    expect(afterCursorFilter({ at: "2026-12-07T03:00:00.5+00:00", id: "lichess:abc" })).toBe(
      'updated_at.gt."2026-12-07T03:00:00.5+00:00",and(updated_at.eq."2026-12-07T03:00:00.5+00:00",id.gt."lichess:abc")',
    );
  });

  it("quotes ids with characters PostgREST treats specially", () => {
    expect(afterCursorFilter({ at: "t", id: 'a,b)"c' })).toContain('id.gt."a,b)\\"c"');
  });
});

describe("parseDbTime", () => {
  it("reads Postgres microsecond timestamps", () => {
    expect(parseDbTime("2026-12-07T03:00:00.123456+00:00")).toBe(Date.UTC(2026, 11, 7, 3, 0, 0, 123));
  });
  it("falls back to the start when a saved cursor is unreadable", () => {
    expect(pullStart({ at: "garbage", id: "x" }).at).toBe("1970-01-01T00:00:00.000Z");
  });
});
