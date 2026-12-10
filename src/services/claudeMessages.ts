/**
 * Pure helpers for the Claude option of the AI Coach (no browser or network APIs, so they are easy to test).
 */

export interface ClaudeTurn {
  role: "user" | "assistant";
  content: string;
}

/** Model used when the user has not chosen one. Editable in the coach settings. */
export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

/** How many earlier chat turns are sent along with a question. */
const HISTORY_TURNS = 6;

/**
 * The turns to send to the Messages API: the last few chat turns plus the new question.
 * The API needs the first turn to be from the user, so a leading coach turn (such as the greeting) is dropped,
 * and empty turns are skipped. Consecutive turns by the same side are fine; the API combines them.
 */
export function buildClaudeTurns(history: { sender: "user" | "coach"; text: string }[], userMessage: string): ClaudeTurn[] {
  const turns: ClaudeTurn[] = history
    .slice(-HISTORY_TURNS)
    .filter((m) => m.text.trim())
    .map((m) => ({ role: m.sender === "user" ? ("user" as const) : ("assistant" as const), content: m.text }));
  while (turns.length && turns[0].role !== "user") turns.shift();
  turns.push({ role: "user", content: userMessage });
  return turns;
}

/** A short, readable reason for a failed Claude request, from the HTTP status the API returned. */
export function claudeErrorMessage(status: number | undefined, apiMessage?: string): string {
  if (status === 401) return "Anthropic rejected the API key. Check it in the coach settings.";
  if (status === 403) return "This API key is not allowed to use that model.";
  if (status === 404) return "That Claude model name was not found. Check the model in the coach settings.";
  if (status === 429) return "Rate limit or spend limit reached for this API key. Try again shortly.";
  if (status !== undefined && status >= 500) return "Anthropic's service had a problem. Try again shortly.";
  return apiMessage?.trim() || (status !== undefined ? `HTTP ${status}` : "the request could not be sent");
}
