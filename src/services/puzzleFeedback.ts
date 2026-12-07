/** Rating change for one puzzle result. Unrated puzzles (the Lichess Daily) never move the training rating. */
export function puzzleRatingDelta(solved: boolean, rated: boolean): number {
  if (!rated) return 0;
  return solved ? 12 : -8;
}

/** Short, specific text about what a wrong move allowed, from the opponent's best reply (SAN). */
export function describeRefutation(wrongSan: string, replySan: string): string {
  const allowed = replySan.endsWith("#")
    ? "allowed checkmate"
    : replySan.includes("x")
      ? "allowed a capture"
      : replySan.includes("+")
        ? "allowed check"
        : "gave the opponent a better reply";
  return `${wrongSan} ${allowed}: Stockfish's best reply is ${replySan}.`;
}
