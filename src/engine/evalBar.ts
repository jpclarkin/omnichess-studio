export interface EvalBarLayout {
  /** Share of the bar (5..95, or exactly 0/100 on mate) that belongs to White. */
  whitePercent: number;
  /** Always from White's point of view: "+1.2" favours White whichever way the board is turned. */
  label: string;
  /** Which colour fills the top of the bar. White's side matches White's pieces on the board. */
  topColor: "w" | "b";
  /** Height of the top segment, 0..100. */
  topPercent: number;
}

/**
 * Maps a White-relative score to the bar geometry. Not flipped: White's pieces are at the bottom,
 * so White fills the bottom. Flipped: White's pieces are at the top, so White fills the top.
 */
export function evalBarLayout(
  score: number,
  opts: { isFlipped?: boolean; isCheckmate?: boolean; turn?: "w" | "b" } = {},
): EvalBarLayout {
  const { isFlipped = false, isCheckmate = false, turn = "w" } = opts;
  let whitePercent = 50;
  let label = "0.0";

  if (isCheckmate) {
    // Side to move is the one mated.
    whitePercent = turn === "b" ? 100 : 0;
    label = turn === "b" ? "1-0" : "0-1";
  } else if (Math.abs(score) >= 20000) {
    const isWhiteWinning = score > 0;
    whitePercent = isWhiteWinning ? 98 : 2;
    label = isWhiteWinning ? "+M" : "-M";
  } else {
    // Sigmoid: 0 -> 50%, +500 -> ~85%, -500 -> ~15%, clamped to 5..95.
    const cappedScore = Math.max(-1500, Math.min(1500, score));
    whitePercent = 50 + (2 / (1 + Math.exp(-0.0035 * cappedScore)) - 1) * 45;
    whitePercent = Math.max(5, Math.min(95, whitePercent));
    const pawnVal = (score / 100).toFixed(1);
    label = score > 0 ? `+${pawnVal}` : pawnVal;
    if (label === "+0.0" || label === "-0.0") label = "0.0";
  }

  return {
    whitePercent,
    label,
    topColor: isFlipped ? "w" : "b",
    topPercent: isFlipped ? whitePercent : 100 - whitePercent,
  };
}
