import { describe, expect, it } from "vitest";
import { defaultPrefs } from "../services/coachingPrefs";
import type { GameRecord } from "../services/gameTypes";
import {
  autoBotName,
  autoOptionLabel,
  backToSourceLabel,
  levelBasisText,
  botForLevel,
  buildPositionGame,
  canPlayItOut,
  canPlayItOutFromReview,
  hashFen,
  latestRatingsByClass,
  parseReturnTo,
  parseStoredReturnTo,
  pickPlayItOutElo,
  playItOutLabel,
  positionGamePayload,
  resolvePlayItOutBot,
  serializeReturnTo,
  RETURN_TO_TTL_MS,
} from "../services/playItOut";
import { shapePayload } from "../services/practiceLog";

const FEN = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";
const rec = (o: Partial<GameRecord>): GameRecord => ({
  id: "x", platform: "lichess", url: "", endTime: 1, timeClass: "blitz", initialSeconds: 300, rated: true,
  white: { name: "me", rating: 1500 }, black: { name: "o", rating: 1400 }, playerColor: "w", outcome: "win",
  termination: "", eco: null, openingName: null, pgn: "", analysis: null, ...o,
});

describe("pickPlayItOutElo", () => {
  const ratings = { byClass: { blitz: 1453, rapid: 1800 }, latest: 1800 };
  it("uses the rating of the drill game's time class, snapped to 50", () => {
    expect(pickPlayItOutElo(defaultPrefs(), ratings, "blitz", "hold")).toMatchObject({ elo: 1450, basis: "rating" });
    expect(pickPlayItOutElo(defaultPrefs(), ratings, "rapid", "conversion")).toMatchObject({ elo: 1800 });
  });
  it("falls back to the latest rating, then 1400", () => {
    expect(pickPlayItOutElo(defaultPrefs(), ratings, "bullet", "hold").elo).toBe(1800);
    expect(pickPlayItOutElo(defaultPrefs(), null, null, "hold")).toMatchObject({ elo: 1400, basis: "default" });
  });
  it("clamps to the engine range and uses Skill Level below it", () => {
    expect(pickPlayItOutElo(defaultPrefs(), { byClass: {}, latest: 1250 }, null, "hold").elo).toBe(1320);
    expect(pickPlayItOutElo(defaultPrefs(), { byClass: {}, latest: 3500 }, null, "hold").elo).toBe(3190);
    expect(pickPlayItOutElo(defaultPrefs(), { byClass: {}, latest: 1000 }, null, "hold")).toMatchObject({ skill: 0 });
    expect(pickPlayItOutElo(defaultPrefs(), { byClass: {}, latest: 700 }, null, "hold")).toMatchObject({ skill: 0 });
  });
  it("manual bot level wins; auto ignores a stored manual Elo", () => {
    const manual = defaultPrefs();
    manual.adaptation.botLevel = "manual";
    manual.manual.botElo = 2000;
    expect(pickPlayItOutElo(manual, ratings, "blitz", "hold")).toMatchObject({ elo: 2000, basis: "manual" });
    const auto = defaultPrefs();
    auto.manual.botElo = 2000;
    expect(pickPlayItOutElo(auto, ratings, "blitz", "hold").elo).toBe(1450);
  });
});

describe("bots", () => {
  it("uses a preset when the Elo matches, else a custom UCI_Elo profile", () => {
    expect(botForLevel({ elo: 1700 }).id).toBe("sf-elo-1700");
    const c = botForLevel({ elo: 1450 });
    expect(c.id).toBe("sf-elo-custom");
    expect(c.engine.elo).toBe(1450);
    expect(botForLevel({ skill: 4 }).id).toBe("sf-skill-4");
  });
  it("selector choice overrides auto", () => {
    const auto = pickPlayItOutElo(defaultPrefs(), null, null, "hold");
    expect(resolvePlayItOutBot("auto", auto).engine.elo).toBe(1400);
    expect(resolvePlayItOutBot("sf-elo-2400", auto).engine.elo).toBe(2400);
  });
});

describe("latestRatingsByClass", () => {
  it("takes the newest rated game per class, ignoring local and unrated", () => {
    const r = latestRatingsByClass([
      rec({ endTime: 1, timeClass: "blitz", white: { name: "me", rating: 1400 } }),
      rec({ endTime: 5, timeClass: "blitz", white: { name: "me", rating: 1450 } }),
      rec({ endTime: 9, timeClass: "rapid", playerColor: "b", black: { name: "me", rating: 1700 } }),
      rec({ endTime: 99, platform: "local" }),
      rec({ endTime: 98, rated: false }),
    ]);
    expect(r.byClass).toEqual({ blitz: 1450, rapid: 1700 });
    expect(r.latest).toBe(1700);
  });
});

describe("buildPositionGame", () => {
  it("starts from the FEN with the user's side and no history", () => {
    const b = buildPositionGame(FEN, "w")!;
    expect(b.game.fen()).toBe(FEN);
    expect(b.game.history()).toEqual([]);
    expect(b).toMatchObject({ playerColor: "w", isFlipped: false, engineMovesFirst: false });
  });
  it("engine moves first when it is to move; black user flips", () => {
    const b = buildPositionGame("4k3/8/8/8/8/8/4P3/4K3 b - - 0 1", "w")!;
    expect(b.engineMovesFirst).toBe(true);
    expect(buildPositionGame(FEN, "b")).toMatchObject({ isFlipped: true, engineMovesFirst: true });
  });
  it("rejects invalid or finished positions", () => {
    expect(buildPositionGame("nonsense", "w")).toBeNull();
    expect(buildPositionGame("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", "b")).toBeNull();
  });
  it("keeps the start position through a PGN round trip (takeback, review)", async () => {
    const { cloneWithHistory } = await import("../engine/takeback");
    const g = buildPositionGame(FEN, "w")!.game;
    g.move("e4");
    expect(cloneWithHistory(g).fen()).toBe(g.fen());
  });
});

describe("eligibility and labels", () => {
  it("drill positions", () => {
    expect(canPlayItOut({ fen: FEN, color: "w" })).toBe(true);
    expect(canPlayItOut({ fen: FEN, color: "w" }, { locked: true })).toBe(false);
    expect(canPlayItOut({ fen: "bad", color: "w" })).toBe(false);
  });
  it("review follows the Retry rules", () => {
    const m = { color: "w" as const, fenBefore: FEN, grade: "blunder" };
    expect(canPlayItOutFromReview(m, "w", false)).toBe(true);
    expect(canPlayItOutFromReview(m, "b", false)).toBe(false);
    expect(canPlayItOutFromReview(m, null, false)).toBe(true);
    expect(canPlayItOutFromReview(m, "w", true)).toBe(false);
    expect(canPlayItOutFromReview({ ...m, grade: "good" }, "w", false)).toBe(false);
  });
  it("labels conversion drills differently", () => {
    expect(playItOutLabel(true)).toBe("Practise converting this");
    expect(playItOutLabel(false)).toBe("Play it out vs Stockfish");
  });
});

describe("returnTo record", () => {
  it("round trips and rejects junk and stale records", () => {
    const r = { kind: "improve" as const, tab: "drills" as const, drillId: "g#12" };
    expect(parseStoredReturnTo(serializeReturnTo(r, 1000), 2000)).toEqual(r);
    const rv = { kind: "review" as const, gameId: "lichess:a", ply: 7 };
    expect(parseStoredReturnTo(serializeReturnTo(rv, 1000), 2000)).toEqual(rv);
    expect(parseStoredReturnTo(serializeReturnTo(r, 1000), 1000 + RETURN_TO_TTL_MS + 1)).toBeNull();
    expect(parseStoredReturnTo("{bad", 1)).toBeNull();
    expect(parseStoredReturnTo(null, 1)).toBeNull();
    expect(parseReturnTo({ kind: "review" })).toBeNull();
    expect(parseReturnTo({ kind: "improve", tab: "nope" })).toEqual({ kind: "improve" });
  });

  it("keeps the endgame to scroll back to (Back to endgames), and drops junk ids", () => {
    const r = { kind: "improve" as const, tab: "plan" as const, endgameId: "lucena" };
    expect(parseStoredReturnTo(serializeReturnTo(r, 1000), 2000)).toEqual(r);
    expect(parseReturnTo({ kind: "improve", tab: "plan", endgameId: 7 })).toEqual({ kind: "improve", tab: "plan" });
    expect(parseReturnTo({ kind: "improve", endgameId: "" })).toEqual({ kind: "improve" });
    expect(parseReturnTo({ kind: "improve", endgameId: "x".repeat(500) })).toEqual({ kind: "improve", endgameId: "x".repeat(200) });
    expect(parseReturnTo({ kind: "review", gameId: "g", endgameId: "lucena" })).toEqual({ kind: "review", gameId: "g" });
  });
});

describe("practice log payload", () => {
  const base = { botId: "sf-elo-custom", elo: 1450, result: "win" as const, plies: 30, timeControl: "unlimited" };
  it("adds source, start hash and drill id for position games only", () => {
    expect(positionGamePayload(base, null)).toEqual(base);
    const p = positionGamePayload(base, { fen: FEN, source: "drill", drillId: "g#12", label: "x", returnTo: null });
    expect(p).toMatchObject({ source: "play_it_out", startFen: hashFen(FEN), drillId: "g#12", botId: "sf-elo-custom", elo: 1450 });
  });
  it("survives shapePayload; ordinary games are unchanged", () => {
    const p = positionGamePayload(base, { fen: FEN, source: "drill", drillId: "g#12", label: "x", returnTo: null });
    expect(shapePayload("bot_game", p)).toEqual(p);
    expect(shapePayload("bot_game", base)).toEqual(base);
  });
});

describe("backToSourceLabel", () => {
  it("says where Back goes", () => {
    expect(backToSourceLabel({ source: "endgame_set", returnTo: { kind: "improve", tab: "plan" } })).toBe("Back to endgames");
    expect(backToSourceLabel({ source: "drill", returnTo: { kind: "improve", tab: "drills" } })).toBe("Back to drill");
    expect(backToSourceLabel({ source: "review", returnTo: { kind: "review", gameId: "g" } })).toBe("Back to review");
  });
});

describe("auto level is transparent", () => {
  it("names the resolved level and where it came from", () => {
    const skill = pickPlayItOutElo(defaultPrefs(), { byClass: { bullet: 1187 }, latest: 1187 }, "bullet", "hold");
    expect(autoOptionLabel(skill)).toBe("About your rating: Skill Level 0 (your bullet rating 1187)");
    const elo = pickPlayItOutElo(defaultPrefs(), { byClass: { blitz: 1461 }, latest: 1461 }, "blitz", "hold");
    expect(autoOptionLabel(elo)).toBe("About your rating: about 1450 Elo (your blitz rating 1461)");
    expect(levelBasisText(pickPlayItOutElo(defaultPrefs(), { byClass: {}, latest: 1250 }, "rapid", "hold"))).toBe("your latest rating 1250");
    expect(autoOptionLabel(pickPlayItOutElo(defaultPrefs(), null, null, "hold"))).toBe("About your rating: about 1400 Elo (no rating found, using the default)");
  });
  it("the in-game bot says 'about your level', keeping the preset id; explicit presets keep their name", () => {
    const skill = pickPlayItOutElo(defaultPrefs(), { byClass: { bullet: 1187 }, latest: 1187 }, "bullet", "hold");
    const bot = resolvePlayItOutBot("auto", skill);
    expect(bot.name).toBe("Stockfish, about your level (Skill Level 0)");
    expect(bot.name).not.toMatch(/Starter/);
    expect(bot.id).toBe("sf-skill-0");
    expect(autoBotName({ elo: 1450 })).toBe("Stockfish, about your level (about 1450 Elo)");
    expect(resolvePlayItOutBot("sf-skill-4", skill).name).toBe("Stockfish — Casual");
  });
});
