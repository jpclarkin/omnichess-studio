import { describe, expect, it } from "vitest";
import { buildClaudeTurns, CLAUDE_MODELS, claudeErrorMessage, claudeModelOptions, DEFAULT_CLAUDE_MODEL } from "../services/claudeMessages";

const user = (text: string) => ({ sender: "user" as const, text });
const coach = (text: string) => ({ sender: "coach" as const, text });

describe("buildClaudeTurns", () => {
  it("ends with the new question as a user turn", () => {
    expect(buildClaudeTurns([], "Why Nf3?")).toEqual([{ role: "user", content: "Why Nf3?" }]);
  });

  it("drops a leading coach turn such as the greeting, since the API must start with the user", () => {
    const turns = buildClaudeTurns([coach("Hi! Ask me about the board."), user("What is this opening?"), coach("The Italian.")], "And the plan?");
    expect(turns.map((t) => t.role)).toEqual(["user", "assistant", "user"]);
    expect(turns[0].content).toBe("What is this opening?");
  });

  it("keeps only the last six turns and skips empty ones", () => {
    const history = Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? user(`q${i}`) : coach(`a${i}`)));
    history.push(user("   "));
    const turns = buildClaudeTurns(history, "now");
    expect(turns.length).toBeLessThanOrEqual(7);
    expect(turns[0].role).toBe("user");
    expect(turns.at(-1)).toEqual({ role: "user", content: "now" });
    expect(turns.every((t) => t.content.trim())).toBe(true);
  });
});

describe("claudeErrorMessage", () => {
  it("explains the common failures in plain words", () => {
    expect(claudeErrorMessage(401)).toMatch(/rejected the API key/);
    expect(claudeErrorMessage(404)).toMatch(/model name/);
    expect(claudeErrorMessage(429)).toMatch(/limit/);
    expect(claudeErrorMessage(503)).toMatch(/service/);
  });

  it("falls back to the API's own message, then a generic one", () => {
    expect(claudeErrorMessage(400, "max_tokens too large")).toBe("max_tokens too large");
    expect(claudeErrorMessage(undefined)).toMatch(/could not be sent/);
  });

  it("defaults to Haiku 5.5, which is in the list", () => {
    expect(DEFAULT_CLAUDE_MODEL).toBe("claude-haiku-5-5");
    expect(CLAUDE_MODELS.some((m) => m.id === DEFAULT_CLAUDE_MODEL)).toBe(true);
  });
});

describe("claudeModelOptions", () => {
  it("offers the fixed list for a listed model or no model", () => {
    expect(claudeModelOptions()).toEqual(CLAUDE_MODELS);
    expect(claudeModelOptions("claude-opus-5-5")).toEqual(CLAUDE_MODELS);
  });

  it("keeps a model saved earlier selectable instead of replacing it", () => {
    const options = claudeModelOptions("claude-sonnet-5");
    expect(options).toHaveLength(CLAUDE_MODELS.length + 1);
    expect(options.at(-1)?.id).toBe("claude-sonnet-5");
  });
});
