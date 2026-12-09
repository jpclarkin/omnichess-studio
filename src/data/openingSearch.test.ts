import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { OPENING_SEARCH_INDEX } from "./openingSearchIndex.generated";
import { ECO_BY_EPD } from "./ecoPositions.generated";
import { OPENING_SEARCH_LIMIT, searchOpenings } from "./openingSearch";

describe("searchOpenings (real generated index)", () => {
  it("has one row per table line, matching the position table", () => {
    expect(OPENING_SEARCH_INDEX.length).toBe(Object.keys(ECO_BY_EPD).length);
  });

  it("returns nothing for an empty query", () => {
    expect(searchOpenings(OPENING_SEARCH_INDEX, "   ")).toEqual({ results: [], total: 0 });
  });

  it("matches an ECO code by prefix, case-insensitively", () => {
    const { results, total } = searchOpenings(OPENING_SEARCH_INDEX, "b9", 1000);
    expect(total).toBeGreaterThan(0);
    expect(results.every((r) => r.eco.startsWith("B9"))).toBe(true);
    expect(searchOpenings(OPENING_SEARCH_INDEX, "B9", 1000).total).toBe(total);
    const exact = searchOpenings(OPENING_SEARCH_INDEX, "B90", 1000);
    expect(exact.results.some((r) => r.name.includes("Najdorf"))).toBe(true);
  });

  it("matches names by substring regardless of case and requires every term", () => {
    const najdorf = searchOpenings(OPENING_SEARCH_INDEX, "NAJDORF", 1000);
    expect(najdorf.total).toBeGreaterThan(0);
    expect(najdorf.results.every((r) => r.name.toLowerCase().includes("najdorf"))).toBe(true);
    const both = searchOpenings(OPENING_SEARCH_INDEX, "sicilian najdorf", 1000);
    expect(both.total).toBeGreaterThan(0);
    expect(both.total).toBeLessThanOrEqual(najdorf.total);
    expect(searchOpenings(OPENING_SEARCH_INDEX, "zzzz-not-an-opening").total).toBe(0);
  });

  it("caps results but reports the full match count", () => {
    const capped = searchOpenings(OPENING_SEARCH_INDEX, "a");
    expect(capped.results.length).toBe(OPENING_SEARCH_LIMIT);
    expect(capped.total).toBeGreaterThan(OPENING_SEARCH_LIMIT);
    expect(searchOpenings(OPENING_SEARCH_INDEX, "a", 3).results.length).toBe(3);
  });

  it("orders by ECO code, then shorter line first", () => {
    const { results } = searchOpenings(OPENING_SEARCH_INDEX, "sicilian", 1000);
    expect(results.length).toBeGreaterThan(10);
    for (let i = 1; i < results.length; i++) {
      const prev = results[i - 1];
      const cur = results[i];
      expect(prev.eco.localeCompare(cur.eco)).toBeLessThanOrEqual(0);
      if (prev.eco === cur.eco) {
        expect(prev.moves.split(" ").length).toBeLessThanOrEqual(cur.moves.split(" ").length);
      }
    }
  });

  it("every result line replays legally and lands on a named position", () => {
    const { results } = searchOpenings(OPENING_SEARCH_INDEX, "gambit", 200);
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      const chess = new Chess();
      for (const san of r.moves.split(" ")) chess.move(san);
      const epd = chess.fen().split(" ").slice(0, 4).join(" ");
      expect(ECO_BY_EPD[epd]).toBeDefined();
    }
  });
});
