import { describe, expect, it } from "vitest";
import { aiCoachService, HINT_PROMPTS, PUZZLE_HINT_PROMPTS } from "./aiCoachService";
import { buildCoachSkill, COACH_SKILL_VERSION, UNANSWERED_RULE } from "./coachSkill";
import { coachBoards, selectCoachContext, type CoachContext } from "./coachContext";

const FEN = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
const board = (source: CoachContext["source"], answered?: boolean): CoachContext => ({
  tab: source === "puzzle" ? "puzzles" : "training",
  fen: FEN,
  movesSan: [],
  orientation: "w",
  source,
  ...(answered === undefined ? {} : { answered }),
});

describe("coach prompts for puzzles and drills", () => {
  for (const source of ["drill", "puzzle"] as const) {
    it(`${source}: only hint prompts before it is answered, none that give the answer away`, () => {
      const p = aiCoachService.getSuggestedPrompts({ board: board(source, false) });
      expect(p).toEqual([...(source === "puzzle" ? PUZZLE_HINT_PROMPTS : HINT_PROMPTS)]);
      expect(p.join(" ")).not.toMatch(/should (White|Black) play/);
    });
    it(`${source}: the usual prompts plus 'Why was my move wrong?' after`, () => {
      const p = aiCoachService.getSuggestedPrompts({ board: board(source, true) });
      expect(p[0]).toBe("What should White play here and why?");
      expect(p).toContain("Why was my move wrong?");
      expect(p.length).toBeLessThanOrEqual(4);
    });
  }
  it("other sources are unchanged (answered absent)", () => {
    const p = aiCoachService.getSuggestedPrompts({ board: board("opening-explorer") });
    expect(p[0]).toBe("What should White play here and why?");
    expect(p).not.toContain("Why was my move wrong?");
  });
});

describe("coach skill for unanswered boards", () => {
  it("adds the no-spoiler rule only for an unanswered drill or puzzle", () => {
    expect(COACH_SKILL_VERSION).toBe(11);
    for (const mode of ["drill", "puzzle"] as const) {
      expect(buildCoachSkill({ mode, hasGameSummary: false, hasProfile: false, answered: false })).toContain("Do not reveal the best move or line; give hints only unless the student says they have given up");
      expect(buildCoachSkill({ mode, hasGameSummary: false, hasProfile: false, answered: true })).not.toContain(UNANSWERED_RULE);
      expect(buildCoachSkill({ mode, hasGameSummary: false, hasProfile: false })).not.toContain(UNANSWERED_RULE);
    }
    expect(buildCoachSkill({ mode: "opening-explorer", hasGameSummary: false, hasProfile: false, answered: false })).not.toContain(UNANSWERED_RULE);
    expect(buildCoachSkill({ mode: "puzzle", hasGameSummary: false, hasProfile: false })).toContain("Hint in steps");
    expect(buildCoachSkill({ mode: "drill", hasGameSummary: false, hasProfile: false })).toContain("Hint in steps");
  });
});

describe("published board carries answered", () => {
  it("passes answered through for drills", () => {
    const off = coachBoards.publish("training", { fen: FEN, movesSan: [], orientation: "w", answered: false });
    const ctx = selectCoachContext("training", { live: { fen: FEN, movesSan: [] }, review: { fen: FEN, movesSan: [] }, isFlipped: false, published: coachBoards.snapshot(), openingFor: () => undefined });
    expect(ctx?.source).toBe("drill");
    expect(ctx?.answered).toBe(false);
    off();
  });
});

describe("coach prompts follow the published board", () => {
  it("puzzles ask about the theme, not 'what kind of mistake'; drills keep the mistake wording", () => {
    expect(PUZZLE_HINT_PROMPTS).toContain("What theme should I look for?");
    expect(PUZZLE_HINT_PROMPTS).not.toContain("What kind of mistake is this?");
    expect(HINT_PROMPTS).toContain("What kind of mistake is this?");
  });
  it("the same drill gives different prompts once the published board says answered", () => {
    const before = aiCoachService.getSuggestedPrompts({ board: board("drill", false) });
    const after = aiCoachService.getSuggestedPrompts({ board: board("drill", true) });
    expect(before).not.toEqual(after);
  });
  it("coachBoards notifies subscribers and bumps its version on publish and clear", () => {
    let calls = 0;
    const off = coachBoards.subscribe(() => calls++);
    const v0 = coachBoards.version();
    const clear = coachBoards.publish("training", { fen: FEN, movesSan: [], orientation: "w", answered: false });
    expect(coachBoards.version()).toBe(v0 + 1);
    const clear2 = coachBoards.publish("training", { fen: FEN, movesSan: [], orientation: "w", answered: true });
    clear();
    expect(coachBoards.snapshot().training?.answered).toBe(true);
    clear2();
    expect(coachBoards.snapshot().training).toBeUndefined();
    off();
    coachBoards.publish("training", { fen: FEN, movesSan: [], orientation: "w" })();
    expect(calls).toBe(3);
  });
});
