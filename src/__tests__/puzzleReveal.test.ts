import { describe, expect, it } from "vitest";
import {
  hasHiddenThemes,
  puzzleCoachLabel,
  puzzleCoachTip,
  puzzleDescriptionLabel,
  puzzleThemeLabel,
  puzzleTitleLabel,
  splitPuzzleThemes,
  visiblePuzzleThemes,
} from "../services/puzzleReveal";

const daily = { id: "lichess-a", title: "Lichess Daily: Endgame • Opera Mate • Attraction", theme: "Endgame • Opera Mate • Attraction" };
const bank = { id: "b", title: "Mate in 2", theme: "Mate in 2", description: "White to move. Find a forcing sequence that mates in two moves.", turn: "w" as const, coachTip: "Start with the most forcing move.", gameDetails: undefined };

describe("splitPuzzleThemes", () => {
  it("separates phase/length from tactic and mate names", () => {
    expect(splitPuzzleThemes("Endgame • Opera Mate • Attraction")).toEqual({ neutral: ["Endgame"], revealing: ["Opera Mate", "Attraction"] });
    expect(splitPuzzleThemes("Short • Very Long • Crushing • Fork")).toEqual({ neutral: ["Short", "Very Long", "Crushing"], revealing: ["Fork"] });
  });
  it("treats every mate/tactic name as revealing", () => {
    for (const t of ["Mate In2", "Back Rank Mate", "Smothered Mate", "Fork", "Pin", "Skewer", "Discovered Attack", "Deflection", "Sacrifice", "Hanging Piece", "Quiet Move", "Advanced Pawn", "Brand New Theme"]) {
      expect(splitPuzzleThemes(t).revealing).toEqual([t]);
    }
  });
  it("accepts raw lichess ids too", () => {
    expect(splitPuzzleThemes("veryLong • mateIn2").neutral).toEqual(["veryLong"]);
  });
});

describe("labels before solving", () => {
  it("hides the daily's mate pattern and technique", () => {
    expect(puzzleThemeLabel(daily, false)).toBe("Endgame");
    expect(puzzleTitleLabel(daily, false)).toBe("Lichess Daily: Endgame");
    const coach = puzzleCoachLabel(daily, false);
    expect(coach).not.toMatch(/opera|mate|attraction/i);
  });
  it("falls back to neutral text with no neutral themes", () => {
    expect(puzzleThemeLabel(bank, false)).toBe("Tactical puzzle");
    expect(puzzleTitleLabel(bank, false)).toBe("Find the best move");
    expect(puzzleCoachLabel(bank, false)).not.toMatch(/mate/i);
  });
  it("hides description and tip for bank puzzles", () => {
    expect(puzzleDescriptionLabel(bank, bank.description, false)).toBe("White to move. Find the best continuation.");
    expect(puzzleCoachTip({ ...bank, coachTip: "The theme is Opera Mate." }, false)).not.toMatch(/opera|theme/i);
  });
  it("leaves game descriptions alone (they name no theme)", () => {
    const g = { ...bank, gameDetails: { white: { name: "a", rating: 1 }, black: { name: "b", rating: 1 } } };
    expect(puzzleDescriptionLabel(g, "From Lichess match", false)).toBe("From Lichess match");
  });
});

describe("labels once solved or revealed", () => {
  it("shows everything", () => {
    expect(puzzleThemeLabel(daily, true)).toBe(daily.theme);
    expect(puzzleTitleLabel(daily, true)).toBe(daily.title);
    expect(puzzleCoachLabel(bank, true)).toBe("Mate in 2");
    expect(puzzleDescriptionLabel(bank, bank.description, true)).toBe(bank.description);
    expect(puzzleCoachTip(bank, true)).toBe(bank.coachTip);
  });
});

describe("user-chosen theme filter", () => {
  it("shows the filter the user picked, but not other themes", () => {
    expect(visiblePuzzleThemes("Endgame • Mate In2 • Back Rank Mate", false, "Mate in 2")).toEqual(["Endgame", "Mate In2"]);
    expect(puzzleThemeLabel(bank, false, "Mate in 2")).toBe("Mate in 2");
    expect(puzzleTitleLabel(bank, false, "Mate in 2")).toBe("Mate in 2");
    expect(puzzleDescriptionLabel(bank, bank.description, false, "Mate in 2")).toBe(bank.description);
  });
  it("still hides a puzzle that does not match the filter (fallback pool)", () => {
    expect(puzzleThemeLabel(bank, false, "Fork")).toBe("Tactical puzzle");
  });
  it("All Themes is not a chosen theme", () => {
    expect(hasHiddenThemes(bank.theme, false, "All Themes")).toBe(true);
  });
});
