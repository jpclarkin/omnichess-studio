import { describe, expect, it } from "vitest";
import { autoBotSubtitle, resolvePlayItOutBot } from "./playItOut";
import { buildCoachSkill, COACH_SKILL_VERSION } from "./coachSkill";

describe("R15 wording", () => {
  it("an automatic play-it-out bot does not show a preset ladder number", () => {
    const bot = resolvePlayItOutBot("auto", { skill: 4, basis: "rating", kind: "hold", ratingClass: "bullet", rating: 1187 } as never);
    expect(bot.strengthLabel).toBe("Skill Level 4");
    expect(bot.level).not.toMatch(/^Level \d/);
    expect(bot.level).toBe("From your bullet rating 1187");
    expect(autoBotSubtitle({ basis: "manual" } as never)).toBe("Your saved level");
    expect(autoBotSubtitle({ basis: "default" } as never)).toBe("Default level");
  });
  it("the coach skill names Engine Trainer and the Time per move wording is grammatical", () => {
    expect(COACH_SKILL_VERSION).toBe(11);
    const skill = buildCoachSkill({ mode: "none", hasGameSummary: false, hasProfile: false });
    expect(skill).not.toContain("Engine Match");
    expect(skill).toContain("Engine Trainer (Match the move, Guess the evaluation)");
    expect(skill).not.toContain("Review with the Time per move card");
    expect(skill).toContain("Time per move in Review for one game");
  });
});
