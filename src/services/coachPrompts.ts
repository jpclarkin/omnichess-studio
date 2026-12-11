import type { MoveGrade } from "../types/chess";

/** Suggested coach question for a reviewed move, phrased per grade. */
export function whyMovePrompt(san: string, grade: MoveGrade): string {
  switch (grade) {
    case "best":
      return `Why is ${san} the best move?`;
    case "brilliant":
      return `Why was ${san} a brilliant move?`;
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
