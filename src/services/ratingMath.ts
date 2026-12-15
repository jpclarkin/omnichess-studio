/** Score/Elo helpers for the bot ladder script (scripts/bot-ladder.mjs). Pure. */

/** Score fraction in [0,1] from wins/draws/losses. */
export function scoreFraction(w: number, d: number, l: number): number {
  const n = w + d + l;
  return n === 0 ? 0.5 : (w + d / 2) / n;
}

/** Implied Elo difference of a score `s` over `n` games; s is clamped into [0.5/n, 1-0.5/n]. */
export function eloDiff(s: number, n: number): number {
  if (n <= 0) return 0;
  const c = Math.min(1 - 0.5 / n, Math.max(0.5 / n, s));
  return 400 * Math.log10(c / (1 - c));
}

/** Monotonic when every level beats the one below it with more than `threshold` (default 55%). */
export function ladderVerdict(pairs: { upper: string; lower: string; score: number }[], threshold = 0.55) {
  const bad = pairs.filter((p) => p.score <= threshold);
  return { monotonic: bad.length === 0, bad };
}
