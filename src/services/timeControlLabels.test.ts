import { describe, expect, it } from "vitest";
import { pickBadgeSource, tcAriaLabel } from "./timeControlFilter";

describe("tcAriaLabel", () => {
  it("names the time control with game and analyzed counts", () => {
    expect(tcAriaLabel({ label: "Bullet", games: 34, analyzed: 34 })).toBe("Bullet, 34 games (34 analyzed)");
    expect(tcAriaLabel({ label: "All", games: 46, analyzed: 40 })).toBe("All, 46 games (40 analyzed)");
  });
  it("uses the singular for one game", () => {
    expect(tcAriaLabel({ label: "Rapid", games: 1, analyzed: 0 })).toBe("Rapid, 1 game (0 analyzed)");
  });
});

describe("pickBadgeSource", () => {
  it("uses all-games data on the Plan tab regardless of the selector", () => {
    expect(pickBadgeSource("plan", 134, 106)).toBe(134);
  });
  it("follows the selected time control on other tabs", () => {
    for (const t of ["drills", "insights", "games"]) expect(pickBadgeSource(t, 134, 106)).toBe(106);
  });
});
