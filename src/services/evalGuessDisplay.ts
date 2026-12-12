/** Small display helpers for the Eval guess view (pure, tested). */
import { BANDS, type Band } from "./evalGuess";

/** Tailwind classes per band: Black side cool-dark, White side warm-light, equal neutral. */
export const BAND_STYLE: Record<Band, string> = {
  [-3]: "bg-slate-950 border-slate-500 text-slate-100 hover:bg-black",
  [-2]: "bg-slate-800 border-slate-500 text-slate-100 hover:bg-slate-700",
  [-1]: "bg-slate-700/70 border-slate-500 text-slate-100 hover:bg-slate-600",
  0: "bg-emerald-900/50 border-emerald-600 text-emerald-100 hover:bg-emerald-800/60",
  1: "bg-amber-100/80 border-amber-300 text-slate-900 hover:bg-amber-100",
  2: "bg-amber-200 border-amber-300 text-slate-900 hover:bg-amber-300",
  3: "bg-amber-300 border-amber-400 text-slate-900 hover:bg-amber-400",
};

/** Keyboard shortcut (1-7) to band, in the button order Black winning .. White winning. */
export function bandForKey(key: string): Band | null {
  const n = Number.parseInt(key, 10);
  return key.length === 1 && n >= 1 && n <= 7 ? BANDS[n - 1] : null;
}

export const RESULT_HEADLINE: Record<"correct" | "close" | "off" | "hit" | "miss", string> = {
  correct: "Correct!", close: "Close", off: "Off", hit: "Hit!", miss: "Miss",
};

