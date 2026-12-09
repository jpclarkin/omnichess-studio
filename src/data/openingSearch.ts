/** One row of the generated search index: [ECO code, name, SAN moves separated by spaces]. */
export type OpeningSearchRow = readonly [eco: string, name: string, moves: string];

export interface OpeningSearchResult {
  eco: string;
  name: string;
  moves: string;
}

export interface OpeningSearchOutcome {
  results: OpeningSearchResult[];
  /** Number of rows that matched before the cap was applied. */
  total: number;
}

export const OPENING_SEARCH_LIMIT = 50;

const plies = (moves: string): number => (moves ? moves.split(" ").length : 0);

/**
 * Searches the full ECO table. Every whitespace-separated term must match, either as a
 * prefix of the ECO code ("b9" finds B90..B99) or as a substring of the name. Case
 * insensitive. Ordered by ECO code, then shorter line first, then name. An empty query
 * matches nothing (the caller shows the curated list instead).
 */
export function searchOpenings(
  index: readonly OpeningSearchRow[],
  query: string,
  limit: number = OPENING_SEARCH_LIMIT
): OpeningSearchOutcome {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return { results: [], total: 0 };
  const hits = index.filter(([eco, name]) => {
    const lowerEco = eco.toLowerCase();
    const lowerName = name.toLowerCase();
    return terms.every((t) => lowerEco.startsWith(t) || lowerName.includes(t));
  });
  hits.sort((a, b) => a[0].localeCompare(b[0]) || plies(a[2]) - plies(b[2]) || a[1].localeCompare(b[1]));
  return {
    results: hits.slice(0, Math.max(0, limit)).map(([eco, name, moves]) => ({ eco, name, moves })),
    total: hits.length,
  };
}

let indexPromise: Promise<readonly OpeningSearchRow[]> | null = null;

/** Loads the generated index chunk on first use; a failed load is retried on the next call. */
export function loadOpeningSearchIndex(): Promise<readonly OpeningSearchRow[]> {
  if (!indexPromise) {
    indexPromise = import("./openingSearchIndex.generated").then(
      (m) => m.OPENING_SEARCH_INDEX,
      (err) => {
        indexPromise = null;
        throw err;
      }
    );
  }
  return indexPromise;
}
