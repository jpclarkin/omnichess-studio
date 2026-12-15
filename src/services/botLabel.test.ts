import { describe, expect, it } from "vitest";
import { botSubtitle } from "./botLabel";

describe("botSubtitle", () => {
  it("makes a ladder level read as a position, with the strength after it", () => {
    expect(botSubtitle({ level: "Level 4", strengthLabel: "Engine Elo 1700" }, 7)).toBe("Level 4 of 7 · Engine Elo 1700");
    expect(botSubtitle({ level: "Level 2", strengthLabel: "Skill Level 4" }, 7)).toBe("Level 2 of 7 · Skill Level 4");
  });
  it("leaves a custom level text alone", () => {
    expect(botSubtitle({ level: "From your bullet rating 1187", strengthLabel: "Skill Level 4" }, 7)).toBe("From your bullet rating 1187 · Skill Level 4");
  });
});
