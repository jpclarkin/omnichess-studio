import { describe, expect, it } from "vitest";
import {
  buildFamilyTrie,
  detectOpeningFamilies,
  familyAllows,
  familyKey,
  ratingBandFor,
  userRatingFromGames,
  type FamilyRow,
  type OpeningNameStat,
} from "../services/openingFamilies";
import { ecoTableReady } from "../data/openings";
import type { GameRecord } from "../services/gameTypes";

const stat = (name: string, color: "w" | "b", games: number, score = 0.5): OpeningNameStat => ({ name, color, games, score, eco: null });

describe("familyKey", () => {
  it("uses the system for generic stems", () => {
    expect(familyKey("Queen's Pawn Game: London System")).toBe("London System");
    expect(familyKey("Queen's Pawn Game: London System, with e6")).toBe("London System");
    expect(familyKey("Queen's Pawn Game: Accelerated London System, Steinitz Countergambit")).toBe("London System");
    expect(familyKey("Indian Defense: London System")).toBe("London System");
    expect(familyKey("Queen's Pawn Game: Colle System")).toBe("Colle System");
    expect(familyKey("Queen's Pawn Game: Torre Attack, Fianchetto Defense")).toBe("Torre Attack");
  });
  it("handles names with no colon", () => {
    expect(familyKey("London System")).toBe("London System");
    expect(familyKey("London System, with Bd3")).toBe("London System");
    expect(familyKey("Caro-Kann Defense")).toBe("Caro-Kann Defense");
  });
  it("uses the first part otherwise", () => {
    expect(familyKey("Caro-Kann Defense: Advance Variation, Short Variation")).toBe("Caro-Kann Defense");
    expect(familyKey("Sicilian Defense: Najdorf Variation")).toBe("Sicilian Defense");
    expect(familyKey("Queen's Pawn Game: Chigorin Variation")).toBe("Queen's Pawn Game");
    expect(familyKey("Réti Opening: Anglo-Slav Variation, London Defensive System")).toBe("Réti Opening");
    expect(familyKey("Grob Opening: London Defense")).toBe("Grob Opening");
    expect(familyKey("")).toBe("");
  });
});

describe("detectOpeningFamilies", () => {
  const stats: OpeningNameStat[] = [
    stat("Queen's Pawn Game: London System", "w", 8, 0.6),
    stat("London System", "w", 4, 0.5),
    stat("Indian Defense: London System", "w", 2, 0.5),
    stat("Sicilian Defense: Smith-Morra Gambit", "w", 5, 0.4),
    stat("Italian Game", "w", 15, 0.5),
    stat("Caro-Kann Defense: Advance Variation", "b", 9, 0.55),
    stat("Caro-Kann Defense", "b", 5, 0.5),
    stat("Scandinavian Defense", "b", 6, 0.5),
    stat("French Defense", "b", 3, 0.5),
  ];

  it("merges London naming variants and ranks by games", () => {
    const w = detectOpeningFamilies(stats, "w");
    expect(w.totalGames).toBe(34);
    const london = w.families.find((f) => f.family === "London System")!;
    expect(london.games).toBe(14);
    expect(london.share).toBeCloseTo(14 / 34);
    expect(london.score).toBeCloseTo((8 * 0.6 + 4 * 0.5 + 2 * 0.5) / 14);
    expect(w.families.map((f) => f.family)).toEqual(["Italian Game", "London System", "Sicilian Defense"]);
  });

  it("pre-selects only clear families", () => {
    const w = detectOpeningFamilies(stats, "w");
    // London 14/34 = 41% >= 25%; Italian 15/34 = 44% also clear.
    expect(w.clear.map((f) => f.family)).toEqual(["Italian Game", "London System"]);
    const b = detectOpeningFamilies(stats, "b");
    expect(b.families[0]).toMatchObject({ family: "Caro-Kann Defense", games: 14 });
    expect(b.clear.map((f) => f.family)).toEqual(["Caro-Kann Defense"]);
  });

  it("is not clear below 10 games or when spread thin", () => {
    expect(detectOpeningFamilies([stat("London System", "w", 9)], "w").clear).toEqual([]);
    const spread = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"].map((n) => stat(`${n} Opening`, "w", 3));
    spread.push(stat("London System", "w", 10), stat("Italian Game", "w", 8));
    expect(detectOpeningFamilies(spread, "w").clear).toEqual([]); // 10/48 < 25% and not 1.5x the next (8)
    const lead = [stat("London System", "w", 15), stat("Italian Game", "w", 10), ...["X", "Y", "Z", "W", "V"].map((n) => stat(`${n} Opening`, "w", 5))];
    expect(detectOpeningFamilies(lead, "w").clear.map((f) => f.family)).toEqual(["London System"]); // 15 >= 1.5 * 10
  });

  it("works from games using the local ECO table", async () => {
    await ecoTableReady;
    const mk = (pgn: string, color: "w" | "b", outcome: "win" | "loss"): GameRecord =>
      ({ id: pgn, pgn, playerColor: color, outcome, eco: null, openingName: null } as unknown as GameRecord);
    const games = [
      mk("1. d4 d5 2. Nf3 Nf6 3. Bf4 e6 4. e3 Bd6 *", "w", "win"),
      mk("1. d4 Nf6 2. Nf3 e6 3. Bf4 b6 *", "w", "loss"),
      mk("1. e4 c6 2. d4 d5 3. e5 Bf5 *", "b", "win"),
    ];
    const w = detectOpeningFamilies(games, "w");
    expect(w.families[0].family).toBe("London System");
    expect(w.families[0].games).toBe(2);
    expect(w.families[0].score).toBeCloseTo(0.5);
    expect(detectOpeningFamilies(games, "b").families[0].family).toBe("Caro-Kann Defense");
  });
});

const ROWS: FamilyRow[] = [
  ["D00", "Queen's Pawn Game: Accelerated London System", "d4 d5 Bf4"],
  ["D02", "Queen's Pawn Game: London System", "d4 d5 Nf3 Nf6 Bf4"],
  ["D02", "Queen's Pawn Game: London System, with e6", "d4 d5 Nf3 e6 Bf4"],
  ["A46", "Indian Defense: London System", "d4 Nf6 Nf3 e6 Bf4"],
  ["D06", "Queen's Gambit", "d4 d5 c4"],
];

describe("family trie", () => {
  const trie = buildFamilyTrie(ROWS, "London System");
  it("keeps only family lines", () => {
    expect(trie.lines).toBe(4);
  });
  it("allows family moves and blocks others while on a family line", () => {
    expect(familyAllows(trie, [], "d4")).toBe(true);
    expect(familyAllows(trie, [], "e4")).toBe(false);
    expect(familyAllows(trie, ["d4", "d5"], "Nf3")).toBe(true);
    expect(familyAllows(trie, ["d4", "d5"], "Bf4")).toBe(true);
    expect(familyAllows(trie, ["d4", "d5"], "c4")).toBe(false);
    expect(familyAllows(trie, ["d4", "d5", "Nf3", "Nf6"], "Bf4")).toBe(true);
    expect(familyAllows(trie, ["d4", "d5", "Nf3", "Nf6"], "c4")).toBe(false);
  });
  it("is unconstrained once out of the family's lines", () => {
    expect(familyAllows(trie, ["d4", "d5", "Nf3", "Nf6", "Bf4", "c5"], "e3")).toBe(true); // line ended, opponent left theory
    expect(familyAllows(trie, ["d4", "c5"], "dxc5")).toBe(true); // never on a family line
  });
  it("follows transpositions by position", () => {
    // 1.d4 Nf6 2.Nf3 d5 reaches the position of 1.d4 d5 2.Nf3 Nf6, where Bf4 is the family move.
    expect(familyAllows(trie, ["d4", "Nf6", "Nf3", "d5"], "Bf4")).toBe(true);
    expect(familyAllows(trie, ["d4", "Nf6", "Nf3", "d5"], "c4")).toBe(false);
  });
});

describe("ratingBandFor", () => {
  it("covers rating +-200 in explorer buckets", () => {
    expect(ratingBandFor(1550)).toEqual([1200, 1400, 1600]);
    expect(ratingBandFor(1600)).toEqual([1400, 1600, 1800]);
    expect(ratingBandFor(2600)).toEqual([2200, 2500]);
    expect(ratingBandFor(900)).toEqual([0, 1000]);
  });
  it("defaults when unknown", () => {
    expect(ratingBandFor(null)).toEqual([1400, 1600, 1800]);
  });
  it("takes the median of recent rated games", () => {
    const g = (r: number, t: number) => ({ rated: true, platform: "lichess", endTime: t, playerColor: "w", white: { rating: r }, black: { rating: 0 } }) as unknown as GameRecord;
    expect(userRatingFromGames([g(1500, 1), g(1700, 2), g(1600, 3)])).toBe(1600);
    expect(userRatingFromGames([])).toBeNull();
  });
});
