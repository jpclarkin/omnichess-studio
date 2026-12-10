import type { TacticalPuzzle } from "../types/chess";

/**
 * Puzzle themes split into neutral facts (phase, length, how lopsided) and solution-revealing ones
 * (mate patterns, tactic names, "mateIn2" ...). The revealing ones stay hidden until the puzzle is
 * solved or its answer is shown. Anything unrecognised is treated as revealing, so a new Lichess
 * theme can never leak by accident.
 */

/** Normalised (lowercase, letters and digits only) names of themes that say nothing about the solution. */
const NEUTRAL_THEMES = new Set([
  "opening",
  "middlegame",
  "endgame",
  "short",
  "long",
  "verylong",
  "onemove",
  "crushing",
  "advantage",
  "equality",
]);

function normalise(theme: string): string {
  return theme.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Splits a stored theme string ("Endgame • Opera Mate • Attraction" or a bank label) into its parts. */
export function parsePuzzleThemes(theme: string): string[] {
  return theme
    .split(/\s*[•·|,]\s*/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export interface SplitThemes {
  neutral: string[];
  revealing: string[];
}

export function splitPuzzleThemes(theme: string): SplitThemes {
  const neutral: string[] = [];
  const revealing: string[] = [];
  for (const t of parsePuzzleThemes(theme)) (NEUTRAL_THEMES.has(normalise(t)) ? neutral : revealing).push(t);
  return { neutral, revealing };
}

/**
 * The theme the user picked as a Tactics filter is already known to them, so it is not a spoiler.
 * A puzzle theme counts as "chosen" when its normalised name equals the filter's.
 */
function isChosen(theme: string, chosen?: string): boolean {
  if (!chosen || chosen === "All Themes") return false;
  return normalise(theme) === normalise(chosen);
}

/** Themes safe to show: the neutral ones plus the filter the user chose. Full list once `revealed`. */
export function visiblePuzzleThemes(theme: string, revealed: boolean, chosen?: string): string[] {
  const all = parsePuzzleThemes(theme);
  if (revealed) return all;
  return all.filter((t) => NEUTRAL_THEMES.has(normalise(t)) || isChosen(t, chosen));
}

/** True when part of the theme string is being withheld. */
export function hasHiddenThemes(theme: string, revealed: boolean, chosen?: string): boolean {
  return !revealed && visiblePuzzleThemes(theme, false, chosen).length < parsePuzzleThemes(theme).length;
}

/** Badge text, e.g. "Endgame · Short" before solving, "Endgame • Opera Mate • Attraction" after. */
export function puzzleThemeLabel(puzzle: Pick<TacticalPuzzle, "theme">, revealed: boolean, chosen?: string): string {
  if (revealed) return puzzle.theme;
  const shown = visiblePuzzleThemes(puzzle.theme, false, chosen);
  return shown.length ? shown.join(" · ") : "Tactical puzzle";
}

/** Card title. The raw title is built from the themes, so hide it with them. */
export function puzzleTitleLabel(puzzle: Pick<TacticalPuzzle, "title" | "theme" | "id">, revealed: boolean, chosen?: string): string {
  if (revealed) return puzzle.title;
  if (puzzle.title.startsWith("Lichess Daily")) {
    const shown = visiblePuzzleThemes(puzzle.theme, false, chosen);
    return shown.length ? `Lichess Daily: ${shown.join(" · ")}` : "Lichess Daily";
  }
  if (!hasHiddenThemes(puzzle.theme, false, chosen)) return puzzle.title;
  return "Find the best move";
}

/** Label published to the AI Coach context line. */
export function puzzleCoachLabel(puzzle: Pick<TacticalPuzzle, "title" | "theme" | "id">, revealed: boolean, chosen?: string): string {
  const badge = puzzleThemeLabel(puzzle, revealed, chosen);
  const title = puzzleTitleLabel(puzzle, revealed, chosen);
  return badge === title || title.endsWith(badge) ? title : `${badge} · ${title}`;
}

/** Card description. Bank descriptions describe the tactic ("Find the checkmate in one move."), so they are generic until revealed. */
export function puzzleDescriptionLabel(
  puzzle: Pick<TacticalPuzzle, "description" | "theme" | "turn" | "gameDetails">,
  description: string,
  revealed: boolean,
  chosen?: string,
): string {
  if (revealed || puzzle.gameDetails || !hasHiddenThemes(puzzle.theme, false, chosen)) return description;
  return `${puzzle.turn === "w" ? "White" : "Black"} to move. Find the best continuation.`;
}

/** Coach tip: the theme-specific tip names the technique, so only a neutral nudge is shown before the reveal. */
export function puzzleCoachTip(puzzle: Pick<TacticalPuzzle, "coachTip" | "theme">, revealed: boolean, chosen?: string): string {
  if (revealed || !hasHiddenThemes(puzzle.theme, false, chosen)) return puzzle.coachTip;
  return "Look for forcing moves: checks, captures and threats.";
}
