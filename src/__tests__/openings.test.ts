import { beforeAll, describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { OPENINGS_DATABASE, detectOpening, ecoTableReady, findCuratedByFen, lookupOpeningByFen } from "../data/openings";
import { ECO_BY_EPD } from "../data/ecoPositions.generated";

beforeAll(async () => {
  await ecoTableReady;
});

const line = (s: string) => s.split(/\s+/).filter(Boolean);

// Expected values are rows of the lichess-org/chess-openings TSVs (the table the
// generated file is built from), e.g. "C00  French Defense  1. e4 e6".
describe("detectOpening (ECO table, looked up by position)", () => {
  it("returns null for the start position and an empty line", () => {
    expect(detectOpening([])).toBeNull();
    expect(detectOpening("")).toBeNull();
    expect(lookupOpeningByFen(new Chess().fen())).toBeNull();
  });

  it("1.e4 is B00 King's Pawn Game", () => {
    expect(detectOpening(["e4"])).toMatchObject({ eco: "B00", name: "King's Pawn Game" });
  });

  it("1.e4 e6 is C00 French Defense (not C10)", () => {
    expect(detectOpening(line("e4 e6"))).toMatchObject({ eco: "C00", name: "French Defense" });
  });

  it("1.e4 e6 2.d4 d5 is C00 French Defense; 2...c5 is the Franco-Sicilian", () => {
    expect(detectOpening(line("e4 e6 d4 d5"))).toMatchObject({ eco: "C00", name: "French Defense" });
    expect(detectOpening(line("e4 e6 d4 c5"))).toMatchObject({
      eco: "C00",
      name: "French Defense: Franco-Sicilian Defense",
    });
  });

  it("1.d4 d5 2.e3 is D00 Queen's Pawn Game", () => {
    expect(detectOpening(line("d4 d5 e3"))).toMatchObject({ eco: "D00", name: "Queen's Pawn Game" });
  });

  it("a Najdorf is not reported after 1.e4, only at its own position", () => {
    expect(detectOpening(line("e4"))?.name).not.toMatch(/Najdorf/);
    const najdorf = detectOpening(line("e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6"));
    expect(najdorf).toMatchObject({ eco: "B90", name: "Sicilian Defense: Najdorf Variation" });
  });

  it("transpositions give the same name", () => {
    const a = detectOpening(line("d4 Nf6 c4 e6 Nc3 Bb4"));
    const b = detectOpening(line("c4 e6 d4 Nf6 Nc3 Bb4"));
    expect(a).toMatchObject({ eco: "E20", name: "Nimzo-Indian Defense" });
    expect(b).toMatchObject({ eco: "E20", name: "Nimzo-Indian Defense" });
  });

  it("keeps the deepest known match once the line leaves book", () => {
    const inBook = detectOpening(line("e4 e6 d4 d5 e5"));
    expect(inBook).toMatchObject({ eco: "C02", name: "French Defense: Advance Variation" });
    const out = detectOpening(line("e4 e6 d4 d5 e5 a6 a3 h6 h3 Ra7"));
    expect(out?.name).toBe(inBook?.name);
    expect(out?.ply).toBeLessThan(10);
    // Stepping back recomputes from the shorter line; the start position has no name.
    expect(detectOpening(line("e4 e6"))).toMatchObject({ eco: "C00" });
    expect(detectOpening([])).toBeNull();
  });

  it("accepts a space-separated string and ignores an illegal tail", () => {
    expect(detectOpening("e4 e6")?.eco).toBe("C00");
    expect(detectOpening(line("e4 e6 Qh5"))?.name).toBe("French Defense");
  });
});

describe("generated ECO table", () => {
  it("is a full table keyed by EPD", () => {
    expect(Object.keys(ECO_BY_EPD).length).toBeGreaterThan(3000);
    for (const k of Object.keys(ECO_BY_EPD).slice(0, 50)) expect(k.split(" ")).toHaveLength(4);
  });
});

describe("curated encyclopedia entries", () => {
  it("replay legally and are found by position", () => {
    for (const o of OPENINGS_DATABASE) {
      const chess = new Chess();
      for (const san of line(o.moves)) chess.move(san);
      expect(findCuratedByFen(chess.fen())).toBe(o);
    }
  });

  it("each is a named position in the ECO table", () => {
    for (const o of OPENINGS_DATABASE) {
      expect(detectOpening(line(o.moves)), o.name).not.toBeNull();
    }
  });
});
