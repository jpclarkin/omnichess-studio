/**
 * Offers (never silent edits) to keep a repertoire in step with the games played:
 *  - "new-opening": an opening played often in recent games that the saved repertoire does not cover.
 *  - "stale-chapter": the newest theory-built chapter for an opening is old, so a fresh build is worth doing.
 * Pure apart from the dismissal helpers. Nothing here changes the repertoire; the user builds and saves.
 */
import { familyKey, openingStatsFromGames } from "./openingFamilies";
import { firstMoves } from "./openingTree";
import { bookStatus, parseRepertoire, type RepertoireColor, type RepertoireIndex } from "./repertoire";
import type { GameRecord } from "./gameTypes";

const DAY = 86_400_000;
/** Games from this long ago count as "recent". */
export const RECENT_DAYS = 120;
/** Recent games in one opening (as one colour) before it is worth suggesting. */
export const NEW_OPENING_MIN_GAMES = 5;
/** Your first N own moves of a game must all be in the repertoire for the game to count as covered. */
export const COVERAGE_DECISIONS = 4;
/** Games that end before this many of your own moves say nothing about coverage. */
export const COVERAGE_MIN_DECISIONS = 3;
/** An opening is covered when at least this share of its recent games stayed in the repertoire. */
export const COVERED_SHARE = 0.5;
export const STALE_DAYS = 180;
export const MAX_PER_COLOUR = 2;
/** A dismissed suggestion stays hidden this long. */
export const DISMISS_DAYS = 60;

export interface NewOpeningSuggestion {
  kind: "new-opening";
  id: string;
  colour: RepertoireColor;
  family: string;
  /** Recent games in this opening as this colour. */
  games: number;
  /** Of the games that could be checked, how many stayed in the repertoire. */
  covered: number;
  checked: number;
}

export interface StaleChapterSuggestion {
  kind: "stale-chapter";
  id: string;
  colour: RepertoireColor;
  family: string;
  /** ISO date the newest chapter for this opening was built. */
  builtOn: string;
  ageDays: number;
}

export type RepertoireSuggestion = NewOpeningSuggestion | StaleChapterSuggestion;

export interface BuiltChapter {
  family: string;
  /** ISO date (yyyy-mm-dd) from the chapter's Round header. */
  builtOn: string;
  builtAt: number;
}

/** Chapters the theory builder wrote: `[Event "<Family> (as White) - built from Lichess data"]` + `[Round "Built 2026-12-12"]`. */
export function builtChapters(stored: string): BuiltChapter[] {
  const out: BuiltChapter[] = [];
  for (const chunk of stored.split(/(?=^\[Event\s)/m)) {
    const event = /^\[Event\s+"([^"]*)"\]/m.exec(chunk)?.[1] ?? "";
    const round = /^\[Round\s+"Built (\d{4}-\d{2}-\d{2})"\]/m.exec(chunk)?.[1];
    const m = /^(.*) \(as (?:White|Black)\) - built from Lichess data$/.exec(event);
    if (!m || !round) continue;
    const at = Date.parse(`${round}T00:00:00Z`);
    if (!Number.isFinite(at)) continue;
    out.push({ family: m[1], builtOn: round, builtAt: at });
  }
  return out;
}

/**
 * Did this game stay in the repertoire for your first few moves? null = too short to tell.
 * Unknown positions and different moves both count as "not covered".
 */
export function gameStaysInBook(game: GameRecord, index: RepertoireIndex, colour: RepertoireColor): boolean | null {
  const moves = firstMoves(game.pgn, COVERAGE_DECISIONS * 2 + 1);
  if (!moves) return null;
  let decisions = 0;
  for (const m of moves) {
    if (m.color !== colour) continue;
    if (decisions >= COVERAGE_DECISIONS) break;
    decisions++;
    if (bookStatus(index, colour, m.before, m.san) !== "book") return false;
  }
  return decisions >= COVERAGE_MIN_DECISIONS ? true : null;
}

export interface SuggestionInput {
  games: readonly GameRecord[];
  stored: { w: string; b: string };
  now: number;
  /** id -> when it was dismissed (ms). */
  dismissed?: Readonly<Record<string, number>>;
}

export function computeRepertoireSuggestions({ games, stored, now, dismissed = {} }: SuggestionInput): RepertoireSuggestion[] {
  const out: RepertoireSuggestion[] = [];
  const hidden = (id: string) => (dismissed[id] ?? -Infinity) > now - DISMISS_DAYS * DAY;
  for (const colour of ["w", "b"] as const) {
    const text = stored[colour];
    const index: RepertoireIndex = text.trim() ? parseRepertoire(text, colour).index : new Map();
    const found: RepertoireSuggestion[] = [];

    // New openings: recent games, grouped by family, checked against the repertoire.
    const recent = games.filter((g) => g.platform !== "local" && g.playerColor === colour && g.endTime >= now - RECENT_DAYS * DAY);
    const names = openingStatsFromGames(recent);
    const byFamily = new Map<string, GameRecord[]>();
    recent.forEach((g, i) => {
      const family = familyKey(names[i]?.name ?? "");
      if (family) byFamily.set(family, [...(byFamily.get(family) ?? []), g]);
    });
    const news: NewOpeningSuggestion[] = [];
    for (const [family, gs] of byFamily) {
      if (gs.length < NEW_OPENING_MIN_GAMES) continue;
      const results = gs.map((g) => gameStaysInBook(g, index, colour)).filter((r): r is boolean => r !== null);
      const covered = results.filter(Boolean).length;
      if (results.length && covered / results.length >= COVERED_SHARE) continue;
      news.push({ kind: "new-opening", id: `new:${colour}:${family}`, colour, family, games: gs.length, covered, checked: results.length });
    }
    news.sort((a, b) => b.games - a.games || a.family.localeCompare(b.family));
    found.push(...news);

    // Stale chapters: only the newest built chapter per opening counts.
    const newest = new Map<string, BuiltChapter>();
    for (const c of builtChapters(text)) if (c.builtAt > (newest.get(c.family)?.builtAt ?? -Infinity)) newest.set(c.family, c);
    for (const c of newest.values()) {
      const ageDays = Math.floor((now - c.builtAt) / DAY);
      if (ageDays >= STALE_DAYS) found.push({ kind: "stale-chapter", id: `stale:${colour}:${c.family}:${c.builtOn}`, colour, family: c.family, builtOn: c.builtOn, ageDays });
    }

    out.push(...found.filter((s) => !hidden(s.id)).slice(0, MAX_PER_COLOUR));
  }
  return out;
}

// ---- Dismissals (this browser only) ----

export const SUGGESTIONS_KEY = "omnichess_repertoire_suggestions_v1";

export function loadDismissed(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(SUGGESTIONS_KEY) ?? "null") as { dismissed?: unknown } | null;
    const d = raw?.dismissed;
    if (!d || typeof d !== "object") return {};
    return Object.fromEntries(Object.entries(d as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === "number"));
  } catch {
    return {};
  }
}

export function dismissSuggestion(id: string, now = Date.now()): Record<string, number> {
  const next = { ...loadDismissed(), [id]: now };
  try {
    localStorage.setItem(SUGGESTIONS_KEY, JSON.stringify({ dismissed: next }));
  } catch {
    /* best effort: the suggestion just comes back next time */
  }
  return next;
}

/** Plain-words text for a suggestion (used by the card and by tests). */
export function suggestionText(s: RepertoireSuggestion): string {
  const who = s.colour === "w" ? "White" : "Black";
  if (s.kind === "new-opening") {
    return `You played the ${s.family} ${s.games} times as ${who} in the last ${Math.round(RECENT_DAYS / 30)} months, and your ${who} repertoire doesn't cover it${s.checked ? ` (${s.covered} of ${s.checked} games stayed in your lines)` : ""}.`;
  }
  const months = Math.max(1, Math.round(s.ageDays / 30));
  return `Your ${s.family} chapter as ${who} was built ${months} months ago (${s.builtOn}). Rebuilding adds a fresh chapter from today's data.`;
}
