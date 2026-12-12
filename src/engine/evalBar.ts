/**
 * Display-only centipawn value for a forced mate, shared by `scoreToDisplayCp` (which encodes
 * mate-in-N as `MATE_DISPLAY_CP - N * 10`) and the bar's fallback detection, so they can't disagree.
 */
export const MATE_DISPLAY_CP = 10000;
/** Scores at or beyond this magnitude are display-encoded mates (covers mate in up to 100). */
export const MATE_DISPLAY_THRESHOLD_CP = MATE_DISPLAY_CP - 1000;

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
  opts: {
    isFlipped?: boolean;
    isCheckmate?: boolean;
    turn?: "w" | "b";
    /** White-relative mate distance (+N White mates in N, -N Black mates in N), when the engine reported one. */
    mate?: number | null;
  } = {},
): EvalBarLayout {
  const { isFlipped = false, isCheckmate = false, turn = "w", mate = null } = opts;
  const hasMate = mate !== null && mate !== 0;
  const isDisplayMate = !hasMate && Math.abs(score) >= MATE_DISPLAY_THRESHOLD_CP;
  let whitePercent = 50;
  let label = "0.0";

  if (isCheckmate) {
    // Side to move is the one mated.
    whitePercent = turn === "b" ? 100 : 0;
    label = turn === "b" ? "1-0" : "0-1";
  } else if (hasMate || isDisplayMate) {
    const isWhiteWinning = hasMate ? mate > 0 : score > 0;
    whitePercent = isWhiteWinning ? 98 : 2;
    const n = hasMate ? `${Math.abs(mate)}` : "";
    label = `${isWhiteWinning ? "+" : "-"}M${n}`;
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

/**
 * Whether the eval bar shows for the game on screen. A position game (Retry, Play it out, Endgames) starts with it
 * off, because the bar gives the answer away ("+5.9" at move 1); the user can still turn it on for that game with the
 * toggle (`gameChoice`). Any other game follows the saved preference, which a position game never overwrites.
 */
export function evalBarForGame(opts: { positionGame: boolean; userPref: boolean; gameChoice?: boolean | null }): boolean {
  if (!opts.positionGame) return opts.userPref;
  return opts.gameChoice ?? false;
}
