import { describe, it, expect } from "vitest";
import { buildLocalGameRecord, type LocalGameInput } from "./localGames";
import {
  botOfGame, botResults, confidenceFor, estimateOffset, humanEquivalent, impliedGap, levelLine, offsetLine, pickerLine, scoreText,
} from "./botCalibration";
import { pickPlayItOutElo, autoOptionLabel } from "./playItOut";
import { defaultPrefs } from "./coachingPrefs";
import type { GameRecord, Outcome } from "./gameTypes";

const input = (o: Partial<LocalGameInput> = {}): LocalGameInput => ({
  startedAt: 1_700_000_000_000, endedAt: 1_700_000_300_000, playerColor: "w", resultText: "Checkmate. White wins.",
  sans: ["e4", "e5", "Nf3", "Nc6", "Bb5"], botName: "Stockfish — Strong Club", botStrength: "Engine Elo 1700",
  botId: "sf-elo-1700", botElo: 1700, timeCategory: "blitz", minutes: 5, increment: 2, openingName: null, ...o,
});
let n = 0;
const game = (outcome: Outcome, o: Partial<LocalGameInput> = {}, over: Partial<GameRecord> = {}): GameRecord => {
  const resultText = outcome === "draw" ? "Draw by repetition." : outcome === "win" ? "Checkmate. White wins." : "Player resigned. Black wins.";
  return { ...buildLocalGameRecord(input({ startedAt: 1e12 + ++n, resultText, ...o })), ...over };
};
const many = (w: number, d: number, l: number, o: Partial<LocalGameInput> = {}) => [
  ...Array.from({ length: w }, () => game("win", o)), ...Array.from({ length: d }, () => game("draw", o)), ...Array.from({ length: l }, () => game("loss", o)),
];

describe("botOfGame", () => {
  it("writes and reads the PGN headers", () => {
    const r = game("win");
    expect(r.pgn).toContain('[Bot "sf-elo-1700"]');
    expect(r.pgn).toContain('[BotElo "1700"]');
    expect(r.pgn).toContain('[BotLabel "Engine Elo 1700"]');
    expect(r.pgn).toContain('[TimeControl "302"]'.replace("302", "300+2"));
    expect(botOfGame(r)).toEqual({ key: "sf-elo-1700", elo: 1700, skill: undefined, label: "Engine Elo 1700", timeControl: "300+2" });
  });
  it("skill levels and custom bots", () => {
    const s = botOfGame(game("win", { botId: "sf-skill-4", botElo: undefined, botSkill: 4, botStrength: "Skill Level 4" }));
    expect(s).toMatchObject({ key: "sf-skill-4", skill: 4, label: "Skill Level 4" });
    const c = botOfGame(game("win", { botId: "sf-elo-custom", botElo: 1900, botStrength: "Engine Elo 1900" }));
    expect(c?.key).toBe("sf-elo-1900");
  });
  it("older records fall back to the opponent name", () => {
    const old = (name: string) => ({ ...game("win"), pgn: "", black: { name, rating: null } });
    expect(botOfGame(old("Stockfish (Engine Elo 1400)"))).toMatchObject({ key: "sf-elo-1400", elo: 1400 });
    expect(botOfGame(old("Stockfish (Skill Level 4)"))).toMatchObject({ key: "sf-skill-4", skill: 4 });
    expect(botOfGame(old("Stockfish (Unlimited)"))?.key).toBe("sf-full");
    expect(botOfGame(old("Magnus"))).toBeNull();
  });
  it("online games are null", () => {
    expect(botOfGame({ ...game("win"), platform: "lichess" })).toBeNull();
  });
});

describe("botResults", () => {
  it("counts W/D/L and score, per level and class, resign losses included", () => {
    const g = [...many(5, 1, 0), ...many(1, 0, 2, { timeCategory: "rapid", minutes: 10, increment: 0 }), ...many(1, 0, 0, { botId: "sf-elo-1400", botElo: 1400, botStrength: "Engine Elo 1400" })];
    const r = botResults(g);
    expect(r.map((x) => x.key)).toEqual(["sf-elo-1400", "sf-elo-1700"]);
    const b = r[1];
    expect(b).toMatchObject({ games: 9, wins: 6, draws: 1, losses: 2 });
    expect(b.score).toBeCloseTo(6.5 / 9);
    expect(b.byClass.blitz).toMatchObject({ games: 6, wins: 5, draws: 1 });
    expect(b.byClass.rapid).toMatchObject({ games: 3, losses: 2 });
  });
  it("skips unfinished games and non-bot games", () => {
    const unknown = game("win", {}, { termination: "unknown" });
    const online = { ...game("win"), platform: "chess.com" as const };
    expect(botResults([unknown, online])).toEqual([]);
  });
});

describe("shrinkage and confidence", () => {
  it("confidence labels", () => {
    expect([0, 4, 5, 9, 10, 40].map(confidenceFor)).toEqual(["few games", "few games", "rough", "rough", "fair", "fair"]);
  });
  it("shrinks toward 50%: (points+1)/(games+2)", () => {
    const g = impliedGap(5.5 / 6, 6);
    expect(g.shrunk).toBeCloseTo(6.5 / 8);
    expect(g.gap).toBe(255);
    expect(impliedGap(0.5, 10).gap).toBe(0);
    expect(impliedGap(1, 1).gap).toBeLessThan(200);
    expect(impliedGap(0, 8).gap).toBeLessThan(0);
  });
  it("humanEquivalent: no claim under 5 games, otherwise rounded to 50", () => {
    expect(humanEquivalent(1700, 1, 4)).toBeNull();
    expect(humanEquivalent(1700, 5.5 / 6, 6)).toMatchObject({ elo: 1950, confidence: "rough", text: "about 1950 on the engine scale" });
  });
});

describe("estimateOffset", () => {
  const ratings = { byClass: { blitz: 1432 }, latest: 1432 };
  it("5.5/6 vs 1700 says the bots are easier than their label", () => {
    const res = botResults(many(5, 1, 0));
    expect(levelLine(res[0])).toBe("You scored 5.5/6 against Engine Elo 1700. Your results suggest about 1950 on the engine scale (rough).");
    const o = estimateOffset(res, ratings)!;
    expect(o).toMatchObject({ estimate: 1950, games: 6, rating: 1432, ratingClass: "blitz", verdict: "easier", confidence: "rough" });
    expect(offsetLine(o)).toContain("higher than your blitz rating of 1432: the bots are easier than their label for you.");
  });
  it("makes no claim under 5 games or with levels under 3 games", () => {
    expect(estimateOffset(botResults(many(3, 1, 0)), ratings)).toBeNull();
    expect(estimateOffset(botResults([...many(2, 0, 0), ...many(2, 0, 0, { botId: "sf-elo-1400", botElo: 1400, botStrength: "Engine Elo 1400" })]), ratings)).toBeNull();
    expect(levelLine(botResults(many(2, 0, 0))[0])).toContain("Too few games");
  });
  it("weights levels by games and ignores skill levels", () => {
    const g = [...many(3, 0, 3), ...many(3, 0, 3, { botId: "sf-elo-1400", botElo: 1400, botStrength: "Engine Elo 1400" }), ...many(9, 0, 0, { botId: "sf-skill-4", botElo: undefined, botSkill: 4, botStrength: "Skill Level 4" })];
    const o = estimateOffset(botResults(g), null)!;
    expect(o.levels).toBe(2);
    expect(o.estimate).toBe(1550);
    expect(o.verdict).toBeNull();
  });
  it("a harder bot than the label", () => {
    const o = estimateOffset(botResults(many(0, 0, 8)), { byClass: { blitz: 1432 }, latest: 1432 })!;
    expect(o.verdict).toBe("harder");
  });
  it("small helpers", () => {
    expect(scoreText({ wins: 5, draws: 0, games: 6 })).toBe("5/6");
    expect(pickerLine({ wins: 5, draws: 0, games: 6 })).toBe("You: 5/6 (rough)");
    expect(pickerLine({ wins: 1, draws: 0, games: 2 })).toBe("You: 1/2 (few games)");
  });
});

describe("About your level with calibration", () => {
  const ratings = { byClass: { blitz: 1432 }, latest: 1432 };
  it("shifts to the engine level matching the estimate, with the new label", () => {
    const o = estimateOffset(botResults(many(5, 1, 0)), ratings)!;
    const lvl = pickPlayItOutElo(defaultPrefs(), ratings, "blitz", "hold", o);
    expect(lvl).toMatchObject({ elo: 1950, basis: "calibration" });
    expect(autoOptionLabel(lvl)).toBe("About your level: Engine Elo 1950 (from your results against the bots)");
  });
  it("without data, too few games or a manual level the old mapping applies", () => {
    expect(pickPlayItOutElo(defaultPrefs(), ratings, "blitz", "hold", null)).toMatchObject({ elo: 1450, basis: "rating" });
    expect(pickPlayItOutElo(defaultPrefs(), ratings, "blitz", "hold", { estimate: 1950, games: 4 })).toMatchObject({ basis: "rating" });
    const manual = defaultPrefs();
    manual.adaptation.botLevel = "manual";
    manual.manual.botElo = 2000;
    expect(pickPlayItOutElo(manual, ratings, "blitz", "hold", { estimate: 1950, games: 8 })).toMatchObject({ elo: 2000, basis: "manual" });
  });
});
