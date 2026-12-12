import { afterEach, describe, expect, it } from "vitest";
import { aiCoachService } from "./aiCoachService";
import { buildCoachSkill } from "./coachSkill";
import { ensurePlayerProfile, getCachedPlayerProfile, resetPlayerProfileCache } from "./playerProfile";

const noBoard = { engine: { status: "no-board" as const }, board: null };

describe("coach with no board on the tab", () => {
  it("still gets the profile, rating and Plan priorities in the prompt", () => {
    const p = aiCoachService.generateSystemPrompt({
      ...noBoard,
      playerProfile: "Games in archive: 46\nCurrent weekly plan priorities: 1. Managing the clock",
      playerRating: 1450,
      weaknesses: ["Managing the clock: 50% of mistakes in time trouble"],
    });
    expect(p).toContain("Games in archive: 46");
    expect(p).toContain("Managing the clock");
    expect(p).toContain("~1450");
    expect(p).toContain("no board on the student's current tab");
    expect(p).toContain("profile, Plan priorities and progress (above) are still available");
  });

  it("tells the model training questions are answered from the profile, not 'general principles'", () => {
    const t = buildCoachSkill({ mode: "none", hasGameSummary: false, hasProfile: true, hasEngineData: false });
    expect(t).toContain("Training, planning and habits questions");
    expect(t).toContain("do NOT need a board or engine data");
    expect(t).toContain("Do not give a generic plan when the profile exists");
    expect(t).toContain("do not state evaluations");
    expect(t).not.toContain("Offer general principles");
  });

  it("keeps the engine-unavailable wording for a tab that does have a board", () => {
    const t = buildCoachSkill({ mode: "drill", hasGameSummary: false, hasProfile: true, hasEngineData: false });
    expect(t).toContain("Offer general principles");
  });

  it("leaves the training section out of a whole-game review", () => {
    expect(buildCoachSkill({ mode: "game-review", hasGameSummary: true, hasProfile: true })).not.toContain("Training, planning and habits questions");
  });

  it("suggests training questions when there is no board", () => {
    const prompts = aiCoachService.getSuggestedPrompts({ board: null });
    expect(prompts).toContain("Build me a training plan from my games");
    expect(prompts).toContain("What should I focus on this week?");
    expect(prompts.length).toBeLessThanOrEqual(4);
  });
});

describe("ensurePlayerProfile", () => {
  afterEach(() => resetPlayerProfileCache());

  it("builds the profile before resolving when none is cached", async () => {
    resetPlayerProfileCache();
    expect(getCachedPlayerProfile()).toBeNull();
    await ensurePlayerProfile(async () => [], () => ({}), 1000);
    expect(getCachedPlayerProfile()).not.toBeNull();
  });

  it("gives up after the timeout when loading hangs, so a question is never blocked", async () => {
    resetPlayerProfileCache();
    const started = Date.now();
    await ensurePlayerProfile(() => new Promise(() => undefined), () => ({}), 30);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(getCachedPlayerProfile()).toBeNull();
  });
});
