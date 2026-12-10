/**
 * Pure helpers for the Claude option of the AI Coach (no browser or network APIs, so they are easy to test).
 */

export interface ClaudeTurn {
  role: "user" | "assistant";
  content: string;
}

/** Model used when the user has not chosen one: the fastest and cheapest, which suits short coaching answers. */
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";

/** The models offered in the coach settings, cheapest first. Prices are per million tokens (input / output). */
export const CLAUDE_MODELS: { id: string; label: string }[] = [
  { id: "claude-haiku-5-5", label: "Haiku 5.5 — fastest and cheapest ($0.10 / $0.50)" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5 — balanced ($2 / $10)" },
  { id: "claude-opus-5-5", label: "Opus 5.5 — more thorough ($4 / $20)" },
  { id: "claude-fable-5-2", label: "Fable 5.2 — most capable ($8 / $40)" },
];

/**
 * The dropdown's options. A model saved earlier that is not in the list (for example typed in by hand before
 * this was a dropdown) stays selectable, so choosing it is never silently changed.
 */
export function claudeModelOptions(current?: string): { id: string; label: string }[] {
  const id = current?.trim();
  if (!id || CLAUDE_MODELS.some((m) => m.id === id)) return CLAUDE_MODELS;
  return [...CLAUDE_MODELS, { id, label: `${id} — saved earlier` }];
}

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
