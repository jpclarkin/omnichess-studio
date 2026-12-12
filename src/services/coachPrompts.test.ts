import { describe, expect, it } from "vitest";
import { coachGreeting, whyMovePrompt } from "./coachPrompts";

describe("whyMovePrompt", () => {
  it.each([
    ["best", "Why is Rc1+ the best move?"],
    ["brilliant", "Why was Rc1+ a brilliant move?"],
    ["excellent", "Why was Rc1+ an excellent move?"],
    ["great", "Why was Rc1+ a great move?"],
    ["good", "Why was Rc1+ a good move?"],
    ["inaccuracy", "Why was Rc1+ an inaccuracy?"],
    ["mistake", "Why was Rc1+ a mistake?"],
    ["blunder", "Why was Rc1+ a blunder?"],
    ["missed_win", "Why was Rc1+ a missed win?"],
  ] as const)("%s", (grade, expected) => {
    expect(whyMovePrompt("Rc1+", grade)).toBe(expected);
  });
});

describe("coachGreeting", () => {
  it("names the connected model and does not mention templates", () => {
    const t = coachGreeting("Claude (claude-haiku-5-5)");
    expect(t).toContain("Connected: Claude (claude-haiku-5-5)");
    expect(t).not.toContain("templates");
  });
  it("mentions fixed templates only when no model is configured", () => {
    expect(coachGreeting(null)).toContain("fixed templates");
  });
});
