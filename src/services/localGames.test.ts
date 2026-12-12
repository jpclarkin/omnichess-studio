import { describe, it, expect } from "vitest";
import {
  buildLocalGameRecord, localGameId, outcomeFromResultText, terminationKind, shouldAutosaveGame, saveLocalGameOnce, withAnalysis,
  statsGames, loadIncludeLocal, saveIncludeLocal, INCLUDE_LOCAL_KEY, pendingGames, timeClassFor, type LocalGameInput,
} from "./localGames";
import { selectAnalysisQueue } from "./syncService";
import { computeInsights } from "./insights";
import { filterByTimeControl, timeControlOptions } from "./timeControlFilter";
import { suggestGoal } from "./timeControlGoal";
import type { GameRecord } from "./gameTypes";

const input = (o: Partial<LocalGameInput> = {}): LocalGameInput => ({
  startedAt: 1_700_000_000_000, endedAt: 1_700_000_300_000, playerColor: "w", resultText: "Checkmate. White wins.",
  sans: ["e4", "e5", "Nf3", "Nc6", "Bb5"], botName: "Stockfish — Casual", botStrength: "Skill Level 4",
  timeCategory: "blitz", minutes: 5, increment: 2, openingName: "C60 Ruy Lopez", ...o,
});

describe("buildLocalGameRecord", () => {
  it("builds a stable local record", () => {
    const r = buildLocalGameRecord(input());
    expect(r.id).toBe("local:1700000000000");
    expect(r).toMatchObject({ platform: "local", url: "", timeClass: "blitz", initialSeconds: 300, rated: false, outcome: "win", termination: "checkmated", analysis: null, openingName: "C60 Ruy Lopez" });
    expect(r.white).toEqual({ name: "You", rating: null });
    expect(r.black).toEqual({ name: "Stockfish (Skill Level 4)", rating: null });
    expect(buildLocalGameRecord(input({ endedAt: 5 })).id).toBe(r.id);
  });
  it("untimed is unknown with no initial seconds", () => {
    const r = buildLocalGameRecord(input({ timeCategory: "unlimited", minutes: 0, increment: 0 }));
    expect(r.timeClass).toBe("unknown");
    expect(r.initialSeconds).toBeNull();
    expect(r.pgn).toContain('[TimeControl "-"]');
    expect(timeClassFor("rapid")).toBe("rapid");
  });
  it("maps outcomes and terminations", () => {
    expect(outcomeFromResultText("Checkmate. Black wins.", "w")).toBe("loss");
    expect(outcomeFromResultText("Player resigned. Black wins.", "b")).toBe("win");
    expect(outcomeFromResultText("Draw by Stalemate.", "w")).toBe("draw");
    expect(terminationKind("Player resigned. Black wins.")).toBe("resigned");
    expect(terminationKind("White flagged on time. Black wins on time.")).toBe("timeout");
    expect(terminationKind("Draw by Threefold Repetition.")).toBe("repetition");
    expect(terminationKind("Game concluded by mutual draw.")).toBe("agreed");
    expect(buildLocalGameRecord(input({ resultText: "White flagged on time. Black wins on time." })).outcome).toBe("loss");
  });
  it("writes PGN headers and clock comments", () => {
    const r = buildLocalGameRecord(input({ clocksAfterPly: { 1: { w: 301.5, b: 300 }, 2: { w: 301.5, b: 301 } } }));
    expect(r.pgn).toContain('[Event "OmniChess vs Stockfish"]');
    expect(r.pgn).toContain('[White "You"]');
    expect(r.pgn).toContain('[Black "Stockfish (Skill Level 4)"]');
    expect(r.pgn).toContain('[Result "1-0"]');
    expect(r.pgn).toContain('[TimeControl "300+2"]');
    expect(r.pgn).toContain("1. e4 {[%clk 0:05:01.5]} 1... e5 {[%clk 0:05:01]} 2. Nf3 Nc6");
  });
});

describe("shouldAutosaveGame", () => {
  const g = { liveMode: "vs-computer", mode: "vs-computer", storedGameId: null, positionGame: false, resultText: "Checkmate. White wins.", plies: 4 };
  it("saves finished engine games of 4+ plies", () => {
    expect(shouldAutosaveGame(g)).toBe(true);
    expect(shouldAutosaveGame({ ...g, plies: 3 })).toBe(false);
  });
  it("resign needs 10 plies", () => {
    const resign = { ...g, resultText: "Player resigned. Black wins." };
    expect(shouldAutosaveGame({ ...resign, plies: 9 })).toBe(false);
    expect(shouldAutosaveGame({ ...resign, plies: 10 })).toBe(true);
  });
  it("skips pass and play, stored, position and claimed games", () => {
    expect(shouldAutosaveGame({ ...g, liveMode: "pass-play", mode: "pass-play" })).toBe(false);
    expect(shouldAutosaveGame({ ...g, storedGameId: "x" })).toBe(false);
    expect(shouldAutosaveGame({ ...g, positionGame: true })).toBe(false);
    expect(shouldAutosaveGame({ ...g, resultText: "Claimed win: the tablebase confirms." })).toBe(false);
    expect(shouldAutosaveGame({ ...g, resultText: "Loaded game" })).toBe(false);
  });
});

describe("saveLocalGameOnce", () => {
  it("is idempotent and never overwrites analysis", async () => {
    const db = new Map<string, GameRecord>();
    const store = { has: async (id: string) => db.has(id), put: async (r: GameRecord) => void db.set(r.id, r) };
    const rec = buildLocalGameRecord(input());
    expect(await saveLocalGameOnce(store, rec)).toBe(true);
    db.set(rec.id, withAnalysis(db.get(rec.id)!, { moves: [] } as never));
    expect(await saveLocalGameOnce(store, rec)).toBe(false);
    expect(db.size).toBe(1);
    expect(db.get(rec.id)!.analysis).not.toBeNull();
    expect(localGameId(1)).toBe("local:1");
  });
});

describe("analysis queue", () => {
  it("picks up unanalysed local games like any other", () => {
    const local = buildLocalGameRecord(input());
    const done = { ...buildLocalGameRecord(input({ startedAt: 1 })), analysis: {} as never };
    expect(pendingGames([local, done])).toEqual([local]);
    expect(selectAnalysisQueue([local, done], { all: false, limit: 10 })).toEqual([local]);
  });
});

describe("preference", () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  it("defaults to true and round-trips", () => {
    const s = mem();
    expect(loadIncludeLocal(s)).toBe(true);
    saveIncludeLocal(false, s);
    expect(s.getItem(INCLUDE_LOCAL_KEY)).toBe("false");
    expect(loadIncludeLocal(s)).toBe(false);
    saveIncludeLocal(true, s);
    expect(loadIncludeLocal(s)).toBe(true);
  });
  it("statsGames drops local games only when excluded", () => {
    const l = buildLocalGameRecord(input());
    const o = { ...l, id: "lichess:1", platform: "lichess" as const };
    expect(statsGames([l, o], true)).toHaveLength(2);
    expect(statsGames([l, o], false)).toEqual([o]);
  });
});

function withMistake(g: GameRecord): GameRecord {
  const m = (ply: number, color: "w" | "b", grade: string) => ({
    ply, moveNumber: Math.ceil(ply / 2), color, san: "Qh5", grade, evalBefore: 50, evalAfter: -300, winDrop: 30, accuracy: 40,
    fenBefore: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", bestMoveSan: "e4", phase: "opening",
  });
  return { ...g, analysis: { moves: [m(1, "w", "blunder"), m(2, "b", "good")], whiteAccuracy: 60, blackAccuracy: 90, gradeCounts: { w: { blunder: 1, missed_win: 0 }, b: { blunder: 0, missed_win: 0 } } } as never };
}

describe("stats policy", () => {
  const local = withMistake({ ...buildLocalGameRecord(input()), endTime: 5000 });
  const online = withMistake({ ...local, id: "lichess:1", platform: "lichess", rated: true, endTime: 4000, white: { name: "me", rating: 1500 } });
  it("keeps local mistakes but not time-class or rating stats", () => {
    const ins = computeInsights([local, online]);
    expect(ins.mistakes.map((m) => m.gameId).sort()).toEqual(["lichess:1", "local:1700000000000"]);
    expect(ins.byTimeClass).toEqual([expect.objectContaining({ timeClass: "blitz", games: 1 })]);
    expect(ins.ratings.every((r) => r.platform !== "local")).toBe(true);
  });
  it("local games appear only under All in the time-control filter", () => {
    expect(filterByTimeControl([local, online], "blitz")).toEqual([online]);
    expect(filterByTimeControl([local, online], "all")).toHaveLength(2);
    expect(timeControlOptions([local, online]).find((o) => o.key === "blitz")!.games).toBe(1);
  });
  it("do not shape the suggested weekly goal", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...local, id: `local:${i}` }));
    expect(suggestGoal(many)).toBeNull();
  });
});
