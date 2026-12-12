import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  bookErrorMessage,
  clearOpeningBookCache,
  isBookMove,
  mapExplorerResponse,
  openingBookCacheSize,
  queryLiveOpening,
  wdlPercents,
} from "../services/cloudOpeningService";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// Shape captured from a live explorer.lichess.org/masters response (rows trimmed, fields unchanged).
const mastersJson = {
  white: 958331,
  draws: 1346565,
  black: 692516,
  moves: [
    { uci: "d2d4", san: "d4", averageRating: 2405, white: 342556, draws: 488326, black: 239633, game: null, opening: { eco: "A40", name: "Queen's Pawn Game" } },
    { uci: "e2e4", san: "e4", averageRating: 2390, white: 431551, draws: 610338, black: 326236, game: null, opening: { eco: "B00", name: "King's Pawn Game" } },
    { uci: "b2b3", san: "b3", averageRating: 2385, white: 3831, draws: 4392, black: 3414, game: null, opening: { eco: "A01", name: "Nimzo-Larsen Attack" } },
  ],
  topGames: [],
  opening: null,
};

const okFetch = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));
const asFetch = (f: ReturnType<typeof okFetch>) => f as unknown as typeof fetch;

beforeEach(() => clearOpeningBookCache());

describe("mapExplorerResponse", () => {
  it("sorts by games played, not by list order", () => {
    const r = mapExplorerResponse(START, mastersJson, "masters")!;
    expect(r.moves.map((m) => m.san)).toEqual(["e4", "d4", "b3"]);
    expect(r.moves[0].games).toBe(431551 + 610338 + 326236);
  });

  it("computes W/D/L percentages that sum to 100", () => {
    const e4 = mapExplorerResponse(START, mastersJson, "masters")!.moves[0];
    expect([e4.whitePct, e4.drawPct, e4.blackPct]).toEqual([32, 44, 24]);
    expect(wdlPercents(1, 1, 1)).toEqual({ whitePct: 33, drawPct: 34, blackPct: 33 });
    expect(wdlPercents(0, 0, 0)).toEqual({ whitePct: 0, drawPct: 0, blackPct: 0 });
    for (const [w, d, b] of [[5, 5, 5], [1, 0, 2], [7, 13, 3]]) {
      const p = wdlPercents(w, d, b);
      expect(p.whitePct + p.drawPct + p.blackPct).toBe(100);
    }
  });

  it("drops illegal moves, empty rows and junk, and regenerates SAN", () => {
    const json = {
      moves: [
        { uci: "f8h6", san: "Bh6", white: 5, draws: 5, black: 5 }, // illegal for White
        { uci: "e2e4", san: "WRONG", white: 10, draws: 0, black: 0 },
        { uci: "d2d4", san: "d4", white: 0, draws: 0, black: 0 },
        { uci: "zzzz", white: 1, draws: 1, black: 1 },
      ],
    };
    expect(mapExplorerResponse(START, json, "masters")!.moves.map((m) => m.san)).toEqual(["e4"]);
  });

  it("handles promotions and returns null for a bad FEN", () => {
    const fen = "8/P6k/8/8/8/8/8/K7 w - - 0 1";
    const r = mapExplorerResponse(fen, { moves: [{ uci: "a7a8q", white: 1, draws: 0, black: 0 }] }, "masters")!;
    expect(r.moves[0].san).toBe("a8=Q");
    expect(mapExplorerResponse("garbage", mastersJson, "masters")).toBeNull();
  });

  it("tolerates malformed bodies", () => {
    expect(mapExplorerResponse(START, null, "masters")!.moves).toEqual([]);
    expect(mapExplorerResponse(START, { moves: "x" }, "masters")!.moves).toEqual([]);
  });

  it("keeps White-perspective percentages when Black is to move", () => {
    const afterE4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const r = mapExplorerResponse(afterE4, { moves: [{ uci: "c7c5", white: 194269, draws: 273851, black: 159166 }] }, "masters")!;
    expect(r.moves[0].san).toBe("c5");
    expect(r.moves[0].whitePct).toBeGreaterThan(r.moves[0].blackPct);
  });
});

describe("isBookMove", () => {
  it("requires a meaningful game count", () => {
    const book = mapExplorerResponse(
      START,
      { moves: [{ uci: "e2e4", white: 500, draws: 500, black: 500 }, { uci: "a2a3", white: 2, draws: 1, black: 1 }] },
      "masters"
    );
    expect(isBookMove(book, { san: "e4" })).toBe(true);
    expect(isBookMove(book, { uci: "e2e4" })).toBe(true);
    expect(isBookMove(book, { san: "a3" })).toBe(false);
    expect(isBookMove(book, { san: "g4" })).toBe(false);
    expect(isBookMove(null, { san: "e4" })).toBe(false);
  });
});

describe("queryLiveOpening", () => {
  it("returns ok data, sends only the FEN, and caches successes", async () => {
    const f = okFetch(mastersJson);
    expect((await queryLiveOpening(START, { fetchImpl: asFetch(f), lichessToken: "" })).status).toBe("ok");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(url.startsWith("https://explorer.lichess.org/masters?")).toBe(true);
    expect(new URL(url).searchParams.get("fen")).toBe(START);
    expect(init?.headers).toBeUndefined();
    await queryLiveOpening(START, { fetchImpl: asFetch(f), lichessToken: "" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("sends the token only as a bearer header", async () => {
    const f = okFetch(mastersJson);
    await queryLiveOpening(START, { fetchImpl: asFetch(f), lichessToken: "lip_x" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("lip_x");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer lip_x");
  });

  it("does not cache failures", async () => {
    const r = await queryLiveOpening(START, { fetchImpl: asFetch(okFetch({}, 500)), lichessToken: "" });
    expect(r).toMatchObject({ status: "error", reason: "unavailable" });
    expect(openingBookCacheSize()).toBe(0);
    expect((await queryLiveOpening(START, { fetchImpl: asFetch(okFetch(mastersJson)), lichessToken: "" })).status).toBe("ok");
  });

  it("maps 401 to needs-token and network failure to offline", async () => {
    expect(await queryLiveOpening(START, { fetchImpl: asFetch(okFetch("", 401)), lichessToken: "" })).toMatchObject({ reason: "needs-token" });
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await queryLiveOpening(START, { fetchImpl: asFetch(down as never), lichessToken: "" })).toMatchObject({ reason: "offline" });
  });

  it("backs off after a 429 without hitting the network", async () => {
    let t = 1000;
    const r = await queryLiveOpening(START, { fetchImpl: asFetch(okFetch("", 429)), lichessToken: "", now: () => t });
    expect(r).toMatchObject({ reason: "rate-limited" });
    const next = okFetch(mastersJson);
    expect(await queryLiveOpening(START, { fetchImpl: asFetch(next), lichessToken: "", now: () => t + 1000 })).toMatchObject({ reason: "rate-limited" });
    expect(next).not.toHaveBeenCalled();
    t += 61_000;
    expect((await queryLiveOpening(START, { fetchImpl: asFetch(next), lichessToken: "", now: () => t })).status).toBe("ok");
  });

  it("Lichess games database needs a token and makes no request without one", async () => {
    const f = okFetch(mastersJson);
    expect(await queryLiveOpening(START, { database: "lichess", fetchImpl: asFetch(f), lichessToken: "" })).toMatchObject({ reason: "needs-token" });
    expect(f).not.toHaveBeenCalled();
    await queryLiveOpening(START, { database: "lichess", fetchImpl: asFetch(f), lichessToken: "t" });
    expect((f.mock.calls[0] as unknown as [string])[0]).toContain("explorer.lichess.org/lichess?");
  });

  it("reports an empty position as empty and rejects bad FENs", async () => {
    expect(await queryLiveOpening(START, { fetchImpl: asFetch(okFetch({ moves: [] })), lichessToken: "" })).toEqual({ status: "empty", source: "masters" });
    expect(await queryLiveOpening("nonsense", { fetchImpl: asFetch(okFetch({})), lichessToken: "" })).toMatchObject({ reason: "bad-position" });
  });

  it("bounds the cache", async () => {
    const f = okFetch({ moves: [{ uci: "e1e2", white: 1, draws: 0, black: 0 }] });
    let n = 0;
    for (const a of "abcdefgh") {
      for (const r of [2, 3, 4, 5, 6, 7]) {
        for (const b of "abcdefgh") {
          // Kings plus two pawns (white on file a/rank r, black on file b/rank 9-r): distinct keys.
          const rows: string[] = [];
          for (let rank = 8; rank >= 1; rank--) {
            const cells = Array(8).fill("1");
            if (rank === 1) cells[4] = "K";
            if (rank === 8) cells[4] = "k";
            if (rank === r && rank !== 1 && rank !== 8) cells["abcdefgh".indexOf(a)] = "P";
            if (rank === 9 - r && rank !== 1 && rank !== 8 && cells["abcdefgh".indexOf(b)] === "1") cells["abcdefgh".indexOf(b)] = "p";
            rows.push(cells.join("").replace(/1+/g, (m) => String(m.length)));
          }
          await queryLiveOpening(`${rows.join("/")} w - - 0 1`, { fetchImpl: asFetch(f), lichessToken: "" });
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(300);
    expect(openingBookCacheSize()).toBeLessThanOrEqual(300);
  });
});

describe("bookErrorMessage", () => {
  it("has distinct, non-empty wording for every reason", () => {
    const reasons = ["needs-token", "rate-limited", "offline", "unavailable", "bad-position"] as const;
    const msgs = reasons.map((r) => bookErrorMessage(r, "masters"));
    expect(msgs.every((m) => m.length > 0)).toBe(true);
    expect(new Set(msgs).size).toBe(reasons.length);
  });

  it("names the database in the needs-token wording", () => {
    expect(bookErrorMessage("needs-token", "lichess")).toContain("games book");
    expect(bookErrorMessage("needs-token", "masters")).toContain("masters book");
  });

  it("is the same text the query result carries", async () => {
    const r = await queryLiveOpening(START, { fetchImpl: asFetch(okFetch("", 401)), lichessToken: "" });
    expect(r).toMatchObject({ status: "error", message: bookErrorMessage("needs-token", "masters") });
  });
});

describe("queryLiveOpening filters (ratings, speeds)", () => {
  const urlOf = (f: ReturnType<typeof okFetch>) => new URL(String((f.mock.calls[0] as unknown[])[0]));

  it("keeps the old request when no filters are given", async () => {
    const f = okFetch(mastersJson);
    await queryLiveOpening(START, { database: "lichess", lichessToken: "tok", fetchImpl: asFetch(f) });
    const u = urlOf(f);
    expect(u.searchParams.get("speeds")).toBe("blitz,rapid,classical");
    expect(u.searchParams.has("ratings")).toBe(false);
  });

  it("sends only valid, sorted rating buckets and speeds, plus the FEN", async () => {
    const f = okFetch(mastersJson);
    await queryLiveOpening(START, { database: "lichess", lichessToken: "tok", ratings: [1800, 1400, 1234, 1400], speeds: ["rapid", "nope"], fetchImpl: asFetch(f) });
    const u = urlOf(f);
    expect(u.searchParams.get("ratings")).toBe("1400,1800");
    expect(u.searchParams.get("speeds")).toBe("rapid");
    expect([...u.searchParams.keys()].sort()).toEqual(["fen", "moves", "ratings", "recentGames", "speeds", "topGames", "variant"]);
  });

  it("caches per filter set", async () => {
    const f = okFetch(mastersJson);
    const base = { database: "lichess" as const, lichessToken: "tok", fetchImpl: asFetch(f) };
    await queryLiveOpening(START, { ...base, ratings: [1400] });
    await queryLiveOpening(START, { ...base, ratings: [1400] });
    await queryLiveOpening(START, { ...base, ratings: [1600] });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("ignores the filters for the masters database", async () => {
    const f = okFetch(mastersJson);
    await queryLiveOpening(START, { database: "masters", ratings: [1400], speeds: ["rapid"], fetchImpl: asFetch(f) });
    const u = urlOf(f);
    expect(u.searchParams.has("ratings")).toBe(false);
    expect(u.searchParams.has("speeds")).toBe(false);
  });
});
