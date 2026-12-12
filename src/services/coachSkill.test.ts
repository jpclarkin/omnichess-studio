import { describe, expect, it } from "vitest";
import { buildCoachSkill, COACH_SKILL_VERSION } from "./coachSkill";
import { aiCoachService } from "./aiCoachService";

const base = { mode: "game-review" as const, hasGameSummary: false, hasProfile: false };

describe("buildCoachSkill", () => {
  it("always carries persona, evidence rules, notation and format", () => {
    const t = buildCoachSkill(base);
    expect(COACH_SKILL_VERSION).toBeGreaterThan(0);
    expect(t).toContain("Never use internet memes");
    expect(t).toContain("standard algebraic notation");
    expect(t).toContain("Never invent an engine evaluation");
    expect(t).toContain("Never claim you lack data that is present");
    expect(t).toContain("single move or position");
  });

  it("includes the whole-game structure only with a game summary", () => {
    const without = buildCoachSkill(base);
    const withSum = buildCoachSkill({ ...base, hasGameSummary: true });
    expect(without).not.toContain("takeaways");
    expect(withSum).toContain("Whole-game review structure");
    expect(withSum).toContain("2-3 takeaways");
    expect(withSum).toContain("drill area");
    expect(withSum).toContain("You HAVE these evaluations");
    expect(withSum.length).toBeGreaterThan(without.length);
  });

  it("includes profile guidance only with a profile", () => {
    expect(buildCoachSkill(base)).not.toContain("Using the player profile");
    const t = buildCoachSkill({ ...base, hasProfile: true });
    expect(t).toContain("Using the player profile");
    expect(t).toContain("Do not over-claim from small samples");
  });

  it("applies rating-based pedagogy only when a rating is known", () => {
    expect(buildCoachSkill(base)).not.toContain("Pedagogical");
    expect(buildCoachSkill({ ...base, rating: 900 })).toContain("Novice/Intermediate");
    expect(buildCoachSkill({ ...base, rating: 1400 })).toContain("Club/Intermediate");
    expect(buildCoachSkill({ ...base, rating: 1900 })).toContain("Advanced/Master");
  });

  it("adds context notes for puzzle, drill and opening explorer", () => {
    expect(buildCoachSkill({ ...base, mode: "puzzle" })).toContain("Puzzle context");
    expect(buildCoachSkill({ ...base, mode: "drill" })).toContain("Drill context");
    expect(buildCoachSkill({ ...base, mode: "opening-explorer" })).toContain("Opening-explorer context");
    expect(buildCoachSkill({ ...base, mode: "none" })).not.toContain("context:");
  });

  it("forbids engine claims when no engine data is available", () => {
    expect(buildCoachSkill({ ...base, hasEngineData: false })).toContain("Do not state evaluations");
    expect(buildCoachSkill({ ...base, hasEngineData: true })).not.toContain("Do not state evaluations");
  });
});

describe("generateSystemPrompt with the skill and profile", () => {
  const ctx = { board: null, engine: { status: "no-board" as const } };
  it("adds the profile block and profile guidance together", () => {
    const p = aiCoachService.generateSystemPrompt({ ...ctx, playerProfile: "Games in archive: 40", playerRating: 1350 });
    expect(p).toContain("Player profile (past games only");
    expect(p).toContain("Games in archive: 40");
    expect(p).toContain("Using the player profile");
    expect(p).toContain("Club/Intermediate");
  });
  it("omits both without a profile", () => {
    const p = aiCoachService.generateSystemPrompt(ctx);
    expect(p).not.toContain("Player profile");
    expect(p).not.toContain("Using the player profile");
  });
  it("tells the model there is no engine data when the engine is unavailable (locked)", () => {
    const p = aiCoachService.generateSystemPrompt({ ...ctx, engine: { status: "unavailable" as const } });
    expect(p).toContain("Do not state evaluations");
  });
});

describe("coach skill accuracy guidance", () => {
  const withProfile = buildCoachSkill({ mode: "none", hasGameSummary: false, hasProfile: true });
  it("tells the model to cite per-time-control figures and cover all habit areas with sample sizes", () => {
    expect(withProfile).toContain("Never generalise across time controls");
    expect(withProfile).toContain("mistake types, phases, time trouble, openings");
    expect(withProfile).toContain("sample size");
  });
  it("keeps move numbers, separates the two evals and forbids claiming inconsistent data", () => {
    const t = buildCoachSkill({ mode: "none", hasGameSummary: true, hasProfile: false });
    expect(t).toContain("Keep the move numbers exactly as listed");
    expect(t).toContain("not a before-and-after change");
    expect(t).toContain("different piece than the played move, just say so");
  });
});

describe("R10-13 skill rules", () => {
  it("tells the model to use plan priorities, conversion and own-type figures", () => {
    const t = buildCoachSkill({ ...base, hasProfile: true });
    expect(t).toContain("Current weekly plan priorities");
    expect(t).toContain("Never say the Plan or a conversion figure is missing when it is listed");
    expect(t).toContain("never use one mistake type, or one time control, as evidence for another");
    expect(t).toContain("same mistake type is the top one in more than one control");
  });
  it("tells the model to attribute by marker, use clock statements and call previews hypothetical", () => {
    const t = buildCoachSkill({ ...base, hasGameSummary: true });
    expect(t).toContain("Never attribute a * move to the opponent");
    expect(t).toContain("whether clock times were saved");
    expect(t).toContain("hypothetical line");
  });
  it("labels plan priorities in the system prompt", () => {
    const p = aiCoachService.generateSystemPrompt({ board: null, engine: { status: "no-board" }, weaknesses: ["Hanging pieces — 45% of mistakes", "Time — 30%"] });
    expect(p).toContain("current weekly Plan priorities, 1 = most important");
    expect(p).toContain("1. Hanging pieces — 45% of mistakes; 2. Time — 30%");
  });
});
