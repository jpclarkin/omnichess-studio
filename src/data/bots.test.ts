import { describe, expect, it } from "vitest";
import { BOT_PROFILES } from "./bots";

describe("bot ladder order", () => {
  it("numbers levels 1..n in list order", () => {
    BOT_PROFILES.forEach((b, i) => expect(b.level).toBe(`Level ${i + 1}`));
  });
  it("puts Skill 4 above Engine Elo 1400 (measured: 1400 scored 0/6 against it) and Elo levels ascend", () => {
    const idx = (id: string) => BOT_PROFILES.findIndex((b) => b.id === id);
    expect(idx("sf-elo-1400")).toBeLessThan(idx("sf-skill-4"));
    expect(idx("sf-skill-0")).toBeLessThan(idx("sf-skill-4"));
    expect(idx("sf-skill-4")).toBeLessThan(idx("sf-elo-1700"));
    const elos = BOT_PROFILES.filter((b) => b.engine.elo !== undefined).map((b) => b.engine.elo!);
    expect(elos).toEqual([...elos].sort((a, b) => a - b));
    expect(BOT_PROFILES[BOT_PROFILES.length - 1].id).toBe("sf-full");
  });
});
