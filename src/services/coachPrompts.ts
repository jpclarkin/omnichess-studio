import type { DisplayGrade } from "../engine/gradeDisplay";

/** Suggested coach question for a reviewed move, phrased per grade (the label the Review shows, including the display-only "excellent"). */
export function whyMovePrompt(san: string, grade: DisplayGrade): string {
  switch (grade) {
    case "best":
      return `Why is ${san} the best move?`;
    case "brilliant":
      return `Why was ${san} a brilliant move?`;
    case "excellent":
      return `Why was ${san} an excellent move?`;
    case "great":
      return `Why was ${san} a great move?`;
    case "good":
      return `Why was ${san} a good move?`;
    case "inaccuracy":
      return `Why was ${san} an inaccuracy?`;
    case "mistake":
      return `Why was ${san} a mistake?`;
    case "blunder":
      return `Why was ${san} a blunder?`;
    case "missed_win":
      return `Why was ${san} a missed win?`;
    default:
      return `What do you think of ${san}?`;
  }
}

/**
 * First message in the coach drawer. `connectedLabel` is the connected model, e.g. "Claude (claude-haiku-5-5)";
 * null/empty means no language model is configured, which is the only case that mentions fixed templates.
 */
export function coachGreeting(connectedLabel?: string | null): string {
  const base = "Hi! Ask me about the board on the tab you came from.";
  return connectedLabel
    ? `${base} Connected: ${connectedLabel}. Answers use a real Stockfish analysis of the position.`
    : `${base} Without a connected language model I answer with fixed templates plus a real Stockfish analysis; add a Claude or Groq key, or Ollama, in settings for a language model.`;
}
