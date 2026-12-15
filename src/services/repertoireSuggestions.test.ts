import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import type { GameRecord } from "./gameTypes";
import { builtChapters, computeRepertoireSuggestions, gameStaysInBook, suggestionText, STALE_DAYS } from "./repertoireSuggestions";
import { parseRepertoire } from "./repertoire";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 14);

const game = (id: string, san: string, colour: "w" | "b", daysAgo: number, platform: "chess.com" | "local" = "chess.com"): GameRecord => {
  const c = new Chess();
  san.split(" ").forEach((m) => c.move(m));
  return { id, platform, endTime: NOW - daysAgo * DAY, playerColor: colour, pgn: c.pgn(), outcome: "win" } as unknown as GameRecord;
};

const SCOTCH = "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4";
const ITALIAN = "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6";
const scotchGames = (n: number, daysAgo = 10) => Array.from({ length: n }, (_, i) => game(`s${i}`, SCOTCH, "w", daysAgo + i));
const chapter = (family: string, colour: "White" | "Black", built: string, moves: string) =>
  `[Event "${family} (as ${colour}) - built from Lichess data"]\n[Round "Built ${built}"]\n\n${moves} *\n`;

describe("builtChapters", () => {
  it("reads only chapters the theory builder wrote", () => {
    const text = chapter("Scotch Game", "White", "2026-01-02", "1. e4 e5 2. Nf3 Nc6 3. d4") + "\n[Event \"My own\"]\n\n1. d4 *\n";
    expect(builtChapters(text)).toEqual([{ family: "Scotch Game", builtOn: "2026-01-02", builtAt: Date.UTC(2026, 0, 2) }]);
  });
});

describe("gameStaysInBook", () => {
  const rep = parseRepertoire(chapter("Italian Game", "White", "2026-12-01", "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3"), "w").index;
  it("is true when the first own moves are all book, false when one differs, null when too short", () => {
    expect(gameStaysInBook(game("a", ITALIAN, "w", 1), rep, "w")).toBe(true);
    expect(gameStaysInBook(game("b", SCOTCH, "w", 1), rep, "w")).toBe(false);
    expect(gameStaysInBook(game("c", "e4 e5", "w", 1), rep, "w")).toBeNull();
  });
});

describe("computeRepertoireSuggestions", () => {
  const italian = chapter("Italian Game", "White", "2026-12-01", "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3");
  it("suggests an opening played often but not covered, with no repertoire at all or one for something else", () => {
    for (const w of ["", italian]) {
      const s = computeRepertoireSuggestions({ games: scotchGames(6), stored: { w, b: "" }, now: NOW });
      expect(s).toHaveLength(1);
      expect(s[0]).toMatchObject({ kind: "new-opening", colour: "w", family: "Scotch Game", games: 6 });
    }
  });
  it("stays quiet when the repertoire covers it, the sample is small, the games are old or vs the engine", () => {
    const scotchRep = chapter("Scotch Game", "White", "2026-12-01", "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Nf6 5. Nc3");
    expect(computeRepertoireSuggestions({ games: scotchGames(6), stored: { w: scotchRep, b: "" }, now: NOW })).toEqual([]);
    expect(computeRepertoireSuggestions({ games: scotchGames(4), stored: { w: "", b: "" }, now: NOW })).toEqual([]);
    expect(computeRepertoireSuggestions({ games: scotchGames(6, 200), stored: { w: "", b: "" }, now: NOW })).toEqual([]);
    const local = scotchGames(6).map((g) => ({ ...g, platform: "local" }) as GameRecord);
    expect(computeRepertoireSuggestions({ games: local, stored: { w: "", b: "" }, now: NOW })).toEqual([]);
  });
  it("only counts games as the colour it names", () => {
    const asBlack = Array.from({ length: 6 }, (_, i) => game(`k${i}`, SCOTCH, "b", 5 + i));
    expect(computeRepertoireSuggestions({ games: asBlack, stored: { w: "", b: "" }, now: NOW }).filter((s) => s.colour === "w")).toEqual([]);
  });
  it("flags only the newest built chapter of an opening once it is old, and a rebuild clears it", () => {
    const old = chapter("Italian Game", "White", "2026-01-01", "1. e4 e5");
    const age = Math.floor((NOW - Date.UTC(2026, 0, 1)) / DAY);
    expect(age).toBeGreaterThanOrEqual(STALE_DAYS);
    const s = computeRepertoireSuggestions({ games: [], stored: { w: old, b: "" }, now: NOW });
    expect(s).toMatchObject([{ kind: "stale-chapter", colour: "w", family: "Italian Game", builtOn: "2026-01-01" }]);
    const rebuilt = old + "\n" + chapter("Italian Game", "White", "2026-12-10", "1. e4 e5 2. Nf3");
    expect(computeRepertoireSuggestions({ games: [], stored: { w: rebuilt, b: "" }, now: NOW })).toEqual([]);
    const young = chapter("Italian Game", "White", "2026-10-01", "1. e4 e5");
    expect(computeRepertoireSuggestions({ games: [], stored: { w: young, b: "" }, now: NOW })).toEqual([]);
  });
  it("hides a dismissed suggestion for a while, then shows it again", () => {
    const input = { games: scotchGames(6), stored: { w: "", b: "" }, now: NOW };
    const id = "new:w:Scotch Game";
    expect(computeRepertoireSuggestions({ ...input, dismissed: { [id]: NOW - 10 * DAY } })).toEqual([]);
    expect(computeRepertoireSuggestions({ ...input, dismissed: { [id]: NOW - 90 * DAY } })).toHaveLength(1);
  });
  it("describes each kind in plain words", () => {
    const [n] = computeRepertoireSuggestions({ games: scotchGames(6), stored: { w: "", b: "" }, now: NOW });
    expect(suggestionText(n)).toMatch(/Scotch Game 6 times as White/);
  });
});
