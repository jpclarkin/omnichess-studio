import { describe, expect, it, vi } from "vitest";
import { Chess } from "chess.js";
import {
  annotatorText,
  applyDrops,
  buildTheoryRepertoire,
  checkSoundness,
  chapterTitle,
  describeMove,
  leftSystemText,
  renderedRows,
  nodeId,
  plyLabel,
  rankUserCandidates,
  reviewSummary,
  toRepertoirePgn,
  trimOpponentLeaves,
  type AnalyzeFn,
  type FetchBook,
  type TheoryNode,
  type TheoryTree,
} from "../services/theoryBuilder";
import { buildFamilyTrie, roleOfSan, systemMoves, type FamilyRow } from "../services/openingFamilies";
import { mapExplorerResponse, type BookDatabase, type BookResult } from "../services/cloudOpeningService";
import { fromPgn, countMoves } from "../services/lineRecorder";
import { parseRepertoire, repertoireMovesAt } from "../services/repertoire";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const k4 = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

type Row = [san: string, white: number, draws: number, black: number];
type Spec = Record<string, Row[]>;

/** A fake explorer: `spec` maps a SAN path ("d4 d5") to the rows of that position. Unknown positions are empty. */
function fakeBook(spec: Spec, calls: { fen: string; db: BookDatabase; ratings?: number[] }[] = []): FetchBook {
  const byFen = new Map<string, Row[]>();
  for (const [path, rows] of Object.entries(spec)) {
    const c = new Chess();
    for (const san of path.split(" ").filter(Boolean)) c.move(san);
    byFen.set(k4(c.fen()), rows);
  }
  return async (fen, database, opts) => {
    calls.push({ fen, db: database, ratings: opts?.ratings });
    const rows = byFen.get(k4(fen));
    if (!rows) return { status: "empty", source: database };
    const c = new Chess(fen);
    const moves = rows.map(([san, white, draws, black]) => {
      const m = c.move(san);
      c.undo();
      return { uci: m.from + m.to + (m.promotion ?? ""), san, white, draws, black };
    });
    const data = mapExplorerResponse(fen, { moves }, database);
    return data ? { status: "ok", data } : { status: "error", source: database, reason: "bad-position", message: "bad" };
  };
}

// London-like data. Masters: user's moves. In the same spec the opponent rows act as the club replies.
const LONDON_SPEC: Spec = {
  "": [["e4", 2600, 2000, 1400], ["d4", 1500, 1500, 1300]], // e4 is more popular AND scores better: only the family can pick d4
  d4: [["d5", 900, 800, 400], ["Nf6", 700, 600, 300], ["e6", 100, 80, 40], ["c5", 60, 30, 20], ["f5", 15, 5, 5]],
  "d4 d5": [["c4", 1400, 1100, 600], ["Nf3", 500, 500, 300], ["Bf4", 130, 130, 60]],
  "d4 d5 Nf3": [["Nf6", 400, 400, 200], ["e6", 150, 100, 50], ["c5", 25, 20, 20]],
  "d4 d5 Nf3 Nf6": [["c4", 600, 500, 300], ["Bf4", 300, 300, 200], ["e3", 20, 20, 10]],
  "d4 d5 Nf3 Nf6 Bf4": [["e6", 300, 300, 200], ["c5", 200, 150, 100]],
  "d4 d5 Nf3 Nf6 Bf4 e6": [["e3", 500, 400, 250], ["Nbd2", 100, 100, 50]],
  "d4 d5 Nf3 Nf6 Bf4 c5": [["e3", 300, 200, 100], ["c3", 100, 100, 40]],
  "d4 d5 Nf3 e6": [["Bf4", 130, 100, 60]],
  "d4 Nf6": [["Nf3", 400, 400, 200], ["c4", 1500, 1200, 500]],
  "d4 Nf6 Nf3": [["e6", 200, 200, 100], ["g6", 100, 80, 40]],
};
const LONDON_ROWS: FamilyRow[] = [
  ["D00", "Queen's Pawn Game: Accelerated London System", "d4 d5 Bf4"],
  ["D02", "Queen's Pawn Game: London System", "d4 d5 Nf3 Nf6 Bf4"],
  ["D02", "Queen's Pawn Game: London System", "d4 d5 Nf3 Nf6 Bf4 e6 e3"],
  ["D02", "Queen's Pawn Game: London System, with e6", "d4 d5 Nf3 e6 Bf4"],
  ["A46", "Indian Defense: London System", "d4 Nf6 Nf3 e6 Bf4"],
  ["D06", "Queen's Gambit", "d4 d5 c4"],
];
const londonTrie = buildFamilyTrie(LONDON_ROWS, "London System");

const nosleep = async () => undefined;
const base = { sleep: nosleep, gapMs: 0 };

const find = (kids: TheoryNode[], ...sans: string[]): TheoryNode | undefined => {
  let cur: TheoryNode | undefined;
  let list = kids;
  for (const s of sans) {
    cur = list.find((n) => n.san === s);
    if (!cur) return undefined;
    list = cur.children;
  }
  return cur;
};

describe("rankUserCandidates", () => {
  const mv = (san: string, w: number, d: number, b: number) => ({ san, uci: san, games: w + d + b, white: w, draws: d, black: b, whitePct: 0, drawPct: 0, blackPct: 0 });
  it("puts popular moves first, then by the user's colour score, then games", () => {
    const moves = [mv("rare", 9, 0, 1), mv("pop-low", 40, 20, 40), mv("pop-high", 60, 20, 20)];
    expect(rankUserCandidates(moves, 210, "w", 0.2).map((m) => m.san)).toEqual(["pop-high", "pop-low", "rare"]);
    // For Black the score is black wins + draws/2.
    expect(rankUserCandidates([mv("a", 60, 0, 40), mv("b", 40, 0, 60)], 200, "b", 0.2).map((m) => m.san)).toEqual(["b", "a"]);
  });
});

describe("buildTheoryRepertoire: London as White", () => {
  const run = (extra: object = {}, calls: { fen: string; db: BookDatabase; ratings?: number[] }[] = []) =>
    buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook: fakeBook(LONDON_SPEC, calls), trie: londonTrie, ...base, ...extra });

  it("is restricted to the family: d4 over the more popular e4, Nf3 over c4", async () => {
    const r = await run();
    expect(r.tree.children.map((n) => n.san)).toEqual(["d4"]);
    const afterD5 = find(r.tree.children, "d4", "d5")!;
    expect(afterD5.children.map((n) => n.san)).toEqual(["Nf3"]); // c4 is far more popular but not London
    expect(find(r.tree.children, "d4", "d5", "Nf3", "Nf6")!.children.map((n) => n.san)).toEqual(["Bf4"]);
    expect(find(r.tree.children, "d4", "Nf6")!.children.map((n) => n.san)).toEqual(["Nf3"]);
  });

  it("without a trie it takes the best master move instead", async () => {
    const r = await run({ trie: null });
    expect(r.tree.children[0].san).toBe("e4");
  });

  it("is free once out of family lines", async () => {
    const r = await run();
    const after = find(r.tree.children, "d4", "d5", "Nf3", "Nf6", "Bf4", "c5")!;
    expect(after.children[0].san).toBe("e3"); // best score among allowed (out of book: any)
  });

  it("applies the opponent reply cutoffs (share >= 5%, games >= 30)", async () => {
    const r = await run();
    expect(find(r.tree.children, "d4")!.children.map((n) => n.san)).toEqual(["d5", "Nf6", "e6"]); // c5 3%, f5 15 games
  });

  it("queries masters for the user's moves and the Lichess band for replies", async () => {
    const calls: { fen: string; db: BookDatabase; ratings?: number[] }[] = [];
    const r = await run({ ratings: [1400, 1600] }, calls);
    expect(calls[0]).toMatchObject({ db: "masters" });
    const replyCall = calls.find((c) => c.db === "lichess")!;
    expect(replyCall.ratings).toEqual([1400, 1600]);
    for (const c of calls) expect(c.db).toBe(c.fen.split(" ")[1] === "w" ? "masters" : "lichess");
    expect(r.replySource).toBe("Lichess 1400-1600");
    expect(find(r.tree.children, "d4")!.source).toBe("masters");
    expect(find(r.tree.children, "d4", "d5")!.source).toBe("lichess");
    expect(r.partial).toBe(false);
  });

  it("stops a branch with 'out of family' when theory moved elsewhere", async () => {
    const spec: Spec = { ...LONDON_SPEC, "d4 d5": [["c4", 1400, 1100, 600], ["e3", 300, 300, 100]] };
    const r = await run({ fetchBook: fakeBook(spec) });
    expect(find(r.tree.children, "d4", "d5")!.stop).toBe("out of family");
  });

  it("uses only the family-allowed move even below the 5% share, marking nothing else", async () => {
    // Bf4 is 130/(130+130+60)=... shares in "d4 d5" are Nf3 25%/Bf4 6%: Nf3 wins; with Nf3 removed Bf4 is still taken.
    const spec: Spec = { ...LONDON_SPEC, "d4 d5": [["c4", 14000, 11000, 6000], ["Bf4", 130, 130, 60]] };
    const r = await run({ fetchBook: fakeBook(spec) });
    expect(find(r.tree.children, "d4", "d5")!.children.map((n) => n.san)).toEqual(["Bf4"]);
  });

  it("honours the games thresholds (30, or 10 deep in a line)", async () => {
    const spec: Spec = { ...LONDON_SPEC, "d4 d5": [["Nf3", 15, 10, 4], ["c4", 1400, 1100, 600]] };
    const r = await run({ fetchBook: fakeBook(spec) });
    expect(find(r.tree.children, "d4", "d5")!.stop).toBe("out of family"); // Nf3 has 29 games
    // Deep in a line (ply 12+) 10 games are enough; earlier they are not.
    const path = "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3".split(" ");
    const spec2: Spec = {};
    for (let i = 0; i < path.length; i++) spec2[path.slice(0, i).join(" ")] = [[path[i], 400, 300, 300]];
    spec2["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5"] = [["Bb3", 5, 3, 2]];
    const r2 = await buildTheoryRepertoire({ colour: "w", family: "Ruy", fetchBook: fakeBook(spec2), ...base, depthPlies: 24 });
    expect(find(r2.tree.children, ...path.slice(0, 12))!.children.map((n) => n.san)).toEqual(["Bb3"]);
    spec2["e4 e5 Nf3 Nc6 Bb5 a6"] = [["Ba4", 5, 3, 2]]; // ply 6: needs 30
    const r3 = await buildTheoryRepertoire({ colour: "w", family: "Ruy", fetchBook: fakeBook(spec2), ...base });
    expect(find(r3.tree.children, "e4", "e5", "Nf3", "Nc6", "Bb5", "a6")!.stop).toBe("too few master games");
  });

  it("annotates nodes with games, the user's score and the source", async () => {
    const r = await run();
    const d4 = r.tree.children[0];
    expect(d4).toMatchObject({ by: "me", games: 4300, scorePct: Math.round(((1500 + 750) / 4300) * 100), source: "masters", ply: 1 });
    const d5 = find(r.tree.children, "d4", "d5")!;
    expect(d5).toMatchObject({ by: "opponent", games: 2100, scorePct: Math.round(((900 + 400) / 2100) * 100) });
  });

  it("makes one request per expanded position, paced by the gap", async () => {
    const sleeps: number[] = [];
    const calls: { fen: string; db: BookDatabase }[] = [];
    const r = await buildTheoryRepertoire({ colour: "w", family: "x", fetchBook: fakeBook(LONDON_SPEC, calls), trie: londonTrie, sleep: async (ms) => void sleeps.push(ms), gapMs: 250 });
    expect(r.requests).toBe(calls.length);
    expect(sleeps.length).toBe(calls.length - 1);
    expect(sleeps.every((s) => s === 250)).toBe(true);
  });
});

describe("buildTheoryRepertoire: Caro-Kann as Black", () => {
  const CK_SPEC: Spec = {
    "": [["e4", 5000, 4000, 3000], ["d4", 3000, 2500, 1500], ["Nf3", 600, 700, 300], ["c4", 300, 300, 100], ["g3", 30, 30, 10]],
    e4: [["e5", 1400, 1300, 900], ["c5", 1700, 1500, 1000], ["c6", 700, 800, 500], ["e6", 300, 400, 200]],
    "e4 c6": [["d4", 1500, 1200, 800], ["Nc3", 300, 200, 100], ["Nf3", 200, 150, 100], ["c4", 200, 100, 80], ["Bc4", 120, 100, 80]],
    "e4 c6 d4": [["d5", 2000, 1800, 1200]],
    "e4 c6 d4 d5": [["Nc3", 700, 600, 400], ["e5", 600, 500, 300], ["exd5", 300, 250, 150]],
    "e4 c6 d4 d5 e5": [["Bf5", 500, 400, 300], ["c5", 120, 100, 80]],
    "e4 c6 d4 d5 Nc3": [["dxe4", 900, 800, 500], ["e6", 100, 100, 50]],
    "e4 c6 Nf3": [["d5", 400, 400, 300], ["d6", 50, 40, 40]],
  };
  const CK_ROWS: FamilyRow[] = [
    ["B10", "Caro-Kann Defense", "e4 c6"],
    ["B12", "Caro-Kann Defense", "e4 c6 d4 d5"],
    ["B12", "Caro-Kann Defense: Advance Variation", "e4 c6 d4 d5 e5 Bf5"],
    ["B15", "Caro-Kann Defense", "e4 c6 d4 d5 Nc3 dxe4"],
    ["C00", "French Defense", "e4 e6"],
  ];
  const trie = buildFamilyTrie(CK_ROWS, "Caro-Kann Defense");
  const run = (extra: object = {}) => buildTheoryRepertoire({ colour: "b", family: "Caro-Kann Defense", fetchBook: fakeBook(CK_SPEC), trie, ...base, ...extra });

  it("starts from the family's first move only and picks c6 though 1...e5/c5 are more popular", async () => {
    const r = await run();
    expect(r.tree.children.map((n) => n.san)).toEqual(["e4"]); // d4, Nf3, c4 are not Caro-Kann
    expect(find(r.tree.children, "e4")!.children.map((n) => n.san)).toEqual(["c6"]);
  });

  it("caps replies at four and ranks them by games", async () => {
    const r = await run();
    expect(find(r.tree.children, "e4", "c6")!.children.map((n) => n.san)).toEqual(["d4", "Nc3", "Nf3", "c4"]); // Bc4 (300 games, 5.7%) is the fifth and is dropped
  });

  it("keeps building after an opponent leaves the family's lines", async () => {
    const r = await run();
    const afterNf3 = find(r.tree.children, "e4", "c6", "Nf3")!;
    expect(afterNf3.children[0]).toMatchObject({ san: "d5", by: "me" });
  });

  it("follows the family inside the main line", async () => {
    const r = await run();
    expect(find(r.tree.children, "e4", "c6", "d4", "d5", "e5")!.children.map((n) => n.san)).toEqual(["Bf5"]); // c5 is 11% but not family
    expect(find(r.tree.children, "e4", "c6", "d4", "d5", "Nc3")!.children.map((n) => n.san)).toEqual(["dxe4"]);
  });

  it("scores Black moves from Black's results", async () => {
    const r = await run();
    const c6 = find(r.tree.children, "e4", "c6")!;
    expect(c6.scorePct).toBe(Math.round(((500 + 400) / 2000) * 100));
  });
});

describe("limits and failures", () => {
  // An endless explorer: every position has three legal moves with plenty of games.
  const endless: FetchBook = async (fen, database) => {
    const c = new Chess(fen);
    const legal = c.moves({ verbose: true }).slice(0, 3);
    const moves = legal.map((m, i) => ({ uci: m.from + m.to + (m.promotion ?? ""), white: 4000 / (i + 1), draws: 3000 / (i + 1), black: 2000 / (i + 1) }));
    const data = mapExplorerResponse(fen, { moves }, database)!;
    return { status: "ok", data };
  };
  const opts = { colour: "w" as const, family: "x", ...base, minNodeGames: 20 };

  it("stops at the node cap and reports partial", async () => {
    const r = await buildTheoryRepertoire({ ...opts, fetchBook: endless, maxNodes: 12 });
    expect(r.nodes).toBe(12);
    expect(r).toMatchObject({ partial: true, reason: "node-cap" });
    expect(r.message).toMatch(/position limit/);
  });

  it("stops at the request cap", async () => {
    const r = await buildTheoryRepertoire({ ...opts, fetchBook: endless, maxRequests: 5 });
    expect(r.requests).toBe(5);
    expect(r).toMatchObject({ partial: true, reason: "request-cap" });
  });

  it("stops at the depth limit (clamped to 12-40) and is not partial", async () => {
    const r = await buildTheoryRepertoire({ ...opts, fetchBook: endless, depthPlies: 2, maxNodes: 5000, maxRequests: 5000 });
    const deepest = (ns: TheoryNode[]): number => ns.reduce((m, n) => Math.max(m, n.ply, deepest(n.children)), 0);
    expect(deepest(r.tree.children)).toBe(12); // 2 clamps up to 12
    expect(r.partial).toBe(false);
    const r2 = await buildTheoryRepertoire({ ...opts, fetchBook: endless, depthPlies: 99, maxNodes: 60, maxRequests: 5000 });
    expect(deepest(r2.tree.children)).toBeLessThanOrEqual(40);
  });

  it("does not expand positions with fewer games than the minimum", async () => {
    const fetchBook: FetchBook = vi.fn(async (fen, db) => {
      const c = new Chess(fen);
      const m = c.moves({ verbose: true })[0];
      return { status: "ok", data: mapExplorerResponse(fen, { moves: [{ uci: m.from + m.to, white: 20, draws: 0, black: 0 }, ...(c.history().length ? [] : [])] }, db)! } as BookResult;
    });
    const r = await buildTheoryRepertoire({ ...opts, fetchBook, minGames: 10, minNodeGames: 50 });
    expect(r.requests).toBe(1);
    expect(r.tree.children[0].stop).toBe("few games");
  });

  it("falls back to masters for replies without a Lichess token", async () => {
    const calls: { fen: string; db: BookDatabase }[] = [];
    const inner = fakeBook(LONDON_SPEC, calls);
    const fetchBook: FetchBook = async (fen, db, o) =>
      db === "lichess" ? { status: "error", source: db, reason: "needs-token", message: "token" } : inner(fen, db, o);
    const r = await buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook, trie: londonTrie, ...base });
    expect(r.replySource).toBe("masters (no Lichess token)");
    expect(r.sources.replies).toBe("masters");
    expect(find(r.tree.children, "d4", "d5")!.source).toBe("masters");
    expect(r.message).toMatch(/token/i);
    expect(r.tree.children.length).toBe(1);
  });

  it("finishes as partial when rate-limited", async () => {
    const inner = fakeBook(LONDON_SPEC);
    let n = 0;
    const fetchBook: FetchBook = async (fen, db, o) =>
      ++n > 3 ? { status: "error", source: db, reason: "rate-limited", message: "slow" } : inner(fen, db, o);
    const r = await buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook, trie: londonTrie, ...base });
    expect(r).toMatchObject({ partial: true, reason: "rate-limited", requests: 4 });
    expect(r.tree.children.length).toBe(1); // what was fetched is kept
  });

  it("can be cancelled", async () => {
    const ctl = new AbortController();
    const inner = fakeBook(LONDON_SPEC);
    let n = 0;
    const fetchBook: FetchBook = async (fen, db, o) => {
      if (++n === 3) ctl.abort();
      return inner(fen, db, o);
    };
    const r = await buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook, trie: londonTrie, ...base, signal: ctl.signal });
    expect(r).toMatchObject({ partial: true, reason: "cancelled" });
    expect(r.requests).toBeLessThanOrEqual(3);
  });

  it("reports progress", async () => {
    const seen: number[] = [];
    await buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook: fakeBook(LONDON_SPEC), trie: londonTrie, ...base, onProgress: (p) => seen.push(p.requests) });
    expect(seen.length).toBeGreaterThan(3);
    expect(seen[seen.length - 1]).toBeGreaterThan(3);
  });

  it("never needs the user's games: the options have no games argument", async () => {
    const r = await buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook: fakeBook(LONDON_SPEC), trie: londonTrie, ...base });
    expect(Object.keys(r)).not.toContain("games");
  });
});

describe("checkSoundness", () => {
  const mk = (over: Partial<TheoryNode>): TheoryNode => ({ san: "", uci: "", ply: 1, by: "me", games: 1000, scorePct: 55, source: "masters", children: [], ...over });
  const tree = (kids: TheoryNode[], colour: "w" | "b" = "w"): TheoryTree => ({ colour, family: "x", children: kids });

  it("flags a move that is >50cp worse than the best (White)", async () => {
    const t = tree([mk({ san: "a3", uci: "a2a3" })]);
    const analyze: AnalyzeFn = async (fen) =>
      fen === START
        ? [{ uci: "e2e4", cp: 40 }, { uci: "d2d4", cp: 35 }, { uci: "g1f3", cp: 30 }]
        : [{ uci: "e7e5", cp: -20 }]; // after a3: -20 for White
    const r = await checkSoundness(t, analyze);
    expect(r.tree.children[0].flag).toMatchObject({ reasons: ["engine"], lossCp: 60, bestSan: "e4" });
    expect(t.children[0].flag).toBeUndefined(); // the input is not mutated
    expect(r.flagged).toBe(1);
  });

  it("uses the line's own score when the move is in the top lines, and does not flag small losses", async () => {
    const t = tree([mk({ san: "d4", uci: "d2d4" })]);
    const analyze = vi.fn<AnalyzeFn>(async () => [{ uci: "e2e4", cp: 40 }, { uci: "d2d4", cp: 10 }]);
    const r = await checkSoundness(t, analyze);
    expect(r.tree.children[0].flag).toBeUndefined();
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(analyze.mock.calls[0][1]).toEqual({ depth: 12, multipv: 3 });
  });

  it("works from Black's point of view", async () => {
    const c6 = mk({ san: "c6", uci: "c7c6", ply: 2 });
    const e4 = mk({ san: "e4", uci: "e2e4", by: "opponent", children: [c6] });
    const t = tree([e4], "b");
    const afterE4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const analyze: AnalyzeFn = async (fen) =>
      fen === afterE4 ? [{ uci: "e7e5", cp: -20 }, { uci: "c7c6", cp: 5 }, { uci: "c7c5", cp: 0 }] : [{ uci: "a2a3", cp: 0 }];
    const r = await checkSoundness(t, analyze);
    expect(r.tree.children[0].children[0].flag).toBeUndefined(); // 25cp worse only
    const worse = async (fen: string) => (fen === afterE4 ? [{ uci: "e7e5", cp: -20 }, { uci: "c7c6", cp: 80 }] : null);
    const r2 = await checkSoundness(t, worse);
    expect(r2.tree.children[0].children[0].flag).toMatchObject({ reasons: ["engine"], lossCp: 100, bestSan: "e5" });
  });

  it("flags poor explorer results (under 40% with >= 200 games) without the engine", async () => {
    const t = tree([mk({ san: "a3", uci: "a2a3", scorePct: 38, games: 250 }), mk({ san: "b3", uci: "b2b3", scorePct: 38, games: 150 })]);
    const r = await checkSoundness(t, async () => null);
    expect(r.tree.children[0].flag).toEqual({ reasons: ["explorer"] });
    expect(r.tree.children[1].flag).toBeUndefined();
    expect(r.stoppedBecause).toBe("engine-unavailable");
  });

  it("stops while a live game is running and when cancelled", async () => {
    const t = tree([mk({ san: "d4", uci: "d2d4" })]);
    const analyze = vi.fn<AnalyzeFn>(async () => []);
    expect((await checkSoundness(t, analyze, { shouldPause: () => true })).stoppedBecause).toBe("live-game");
    const ctl = new AbortController();
    ctl.abort();
    expect((await checkSoundness(t, analyze, { signal: ctl.signal })).stoppedBecause).toBe("cancelled");
    expect(analyze).not.toHaveBeenCalled();
  });

  it("caches repeated positions", async () => {
    const t = tree([mk({ san: "d4", uci: "d2d4" }), mk({ san: "d4", uci: "d2d4" })]);
    const analyze = vi.fn<AnalyzeFn>(async () => [{ uci: "d2d4", cp: 10 }]);
    await checkSoundness(t, analyze);
    expect(analyze).toHaveBeenCalledTimes(1);
  });
});

describe("repertoire PGN", () => {
  const built = () => buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook: fakeBook(LONDON_SPEC), trie: londonTrie, ...base });
  const pgnOpts = { family: "London System", colour: "w" as const, sources: { userMoves: "masters", replies: "Lichess 1400-1800" }, builtOn: new Date("2026-12-12T10:00:00Z") };

  it("is one chapter with the title, annotator and variations that round-trips through parseRepertoire", async () => {
    const r = await built();
    const out = toRepertoirePgn(r.tree, pgnOpts);
    expect(out.truncated).toBe(false);
    expect(out.pgn).toContain(`[Event "${chapterTitle("London System", "w")}"]`);
    expect(out.pgn).toContain('[Event "London System (as White) - built from Lichess data"]');
    expect(out.pgn).toContain(`[Annotator "${annotatorText(pgnOpts.sources)}"]`);
    expect(out.pgn).toContain("Lichess explorer: masters (your moves), Lichess 1400-1800 (replies)");
    expect(out.pgn).toMatch(/\{masters: [\d,]+ games, \d+%\}/);
    expect(out.pgn).toContain("masters: 4,300 games, 52%");
    expect(out.pgn.match(/^\[Event /gm)).toHaveLength(1);
    expect(out.pgn).toContain("("); // opponent alternatives are variations
    const parsed = parseRepertoire(out.pgn, "w");
    expect(parsed.errors).toEqual([]);
    expect(parsed.positions).toBeGreaterThanOrEqual(8);
    expect(repertoireMovesAt(parsed.index, "w", START)).toEqual(["d4"]);
    const g = fromPgn(out.pgn);
    expect(g.errors).toEqual([]);
    expect(countMoves(g.tree)).toBe(out.moves);
    expect(g.event).toBe(chapterTitle("London System", "w"));
  });

  it("round-trips Black repertoires too", async () => {
    const spec: Spec = { "": [["e4", 50, 40, 30]], e4: [["c6", 20, 20, 20]], "e4 c6": [["d4", 30, 20, 10]], "e4 c6 d4": [["d5", 20, 20, 10]] };
    const r = await buildTheoryRepertoire({ colour: "b", family: "Caro-Kann Defense", fetchBook: fakeBook(spec), ...base });
    const out = toRepertoirePgn(r.tree, { ...pgnOpts, family: "Caro-Kann Defense", colour: "b" });
    expect(out.pgn).toContain("Caro-Kann Defense (as Black) - built from Lichess data");
    const parsed = parseRepertoire(out.pgn, "b");
    expect(parsed.errors).toEqual([]);
    expect(repertoireMovesAt(parsed.index, "b", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1")).toEqual(["c6"]);
  });

  it("ends lines on the user's move (no unanswered opponent move)", async () => {
    const r = await built();
    const trimmed = trimOpponentLeaves(r.tree.children);
    const leaves: TheoryNode[] = [];
    const rec = (ns: TheoryNode[]) => ns.forEach((n) => (n.children.length ? rec(n.children) : leaves.push(n)));
    rec(trimmed);
    expect(leaves.every((n) => n.by === "me")).toBe(true);
  });

  it("truncates with a clear note instead of throwing when over the limit", async () => {
    const r = await built();
    const full = toRepertoirePgn(r.tree, pgnOpts);
    const small = toRepertoirePgn(r.tree, { ...pgnOpts, maxChars: Math.floor(full.pgn.length * 0.6) });
    expect(small.truncated).toBe(true);
    expect(small.note).toMatch(/Partial/);
    expect(small.pgn.length).toBeLessThanOrEqual(Math.floor(full.pgn.length * 0.6));
    expect(parseRepertoire(small.pgn, "w").errors).toEqual([]);
    const none = toRepertoirePgn(r.tree, { ...pgnOpts, maxChars: 50 });
    expect(none).toMatchObject({ pgn: "", truncated: true });
    expect(none.note).toMatch(/does not fit/);
  });

  it("omits comments when asked", async () => {
    const r = await built();
    expect(toRepertoirePgn(r.tree, { ...pgnOpts, comments: false }).pgn).not.toContain("{");
  });
});

describe("review helpers", () => {
  const tree = async () => buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook: fakeBook(LONDON_SPEC), trie: londonTrie, ...base });

  it("summarises lines, positions and flags", async () => {
    const r = await tree();
    const s = reviewSummary(r.tree);
    expect(s.userMoves).toBeGreaterThan(3);
    expect(s.lines).toBeGreaterThan(2);
    expect(s.positions).toBeGreaterThanOrEqual(s.lines);
    expect(s.flagged).toBe(0);
  });

  it("drops a branch by id, with its subtree, keeping the rest", async () => {
    const r = await tree();
    const before = reviewSummary(r.tree);
    // d4 (0) > replies: d5 (0.0), Nf6 (0.1), e6 (0.2)
    const dropped = applyDrops(r.tree, new Set([nodeId([0, 1])]));
    expect(dropped.children[0].children.map((n) => n.san)).toEqual(["d5", "e6"]);
    expect(reviewSummary(dropped).userMoves).toBeLessThan(before.userMoves);
    expect(r.tree.children[0].children).toHaveLength(3); // input untouched
    expect(applyDrops(r.tree, new Set()).children[0].children).toHaveLength(3);
  });

  it("formats moves for the list", () => {
    const n: TheoryNode = { san: "Bf4", uci: "c1f4", ply: 5, by: "me", games: 1230, scorePct: 58, source: "masters", children: [] };
    expect(describeMove(n)).toBe("Bf4 · masters 1,230 games · 58%");
    expect(describeMove({ ...n, source: "lichess", games: 12 })).toBe("Bf4 · Lichess 12 games · 58%");
    expect(plyLabel(1, "d4")).toBe("1. d4");
    expect(plyLabel(2, "d5")).toBe("1... d5");
    expect(plyLabel(5, "Bf4")).toBe("3. Bf4");
  });
});

describe("system-move preference out of book", () => {
  const SPEC: Spec = {
    "": [["d4", 1500, 1500, 1300]],
    d4: [["d5", 900, 800, 400], ["Nf6", 700, 600, 300]],
    "d4 d5": [["Nf3", 500, 500, 300], ["c4", 1400, 1100, 600]],
    "d4 d5 Nf3": [["c6", 400, 400, 200], ["Nf6", 400, 300, 200]],
    // Out of the London book: masters play c4 most, then system moves Bf4/e3/c3 with small shares.
    "d4 d5 Nf3 c6": [["c4", 2000, 1500, 800], ["Bf4", 120, 150, 60], ["e3", 100, 90, 50], ["c3", 80, 60, 30], ["Nc3", 60, 40, 30]],
    // Nothing of the system is a master move here.
    "d4 Nf6": [["Nf3", 400, 400, 200]],
    "d4 Nf6 Nf3": [["c5", 300, 300, 100], ["e6", 250, 250, 100]],
    "d4 Nf6 Nf3 c5": [["d5", 2000, 1500, 800], ["Nc3", 90, 80, 40]],
  };
  const run = (spec: Spec = SPEC) => buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook: fakeBook(spec), trie: londonTrie, ...base, minNodeGames: 1 });

  it("prefers a system move (Bf4/e3/c3) over the far more popular c4 once the London book runs out", async () => {
    const r = await run();
    const n = find(r.tree.children, "d4", "d5", "Nf3", "c6")!.children[0];
    expect(["Bf4", "e3", "c3"]).toContain(n.san); // never the popular c4 or the off-system Nc3
    expect(n.leftSystem).toBeUndefined();
  });

  it("falls back to the most popular move and marks 'left the system' only when no system move is available", async () => {
    const r = await run();
    const n = find(r.tree.children, "d4", "Nf6", "Nf3", "c5")!.children[0];
    expect(n.san).toBe("d5");
    expect(n.leftSystem).toBeDefined();
    expect(n.leftSystem?.usual).toBeTruthy();
    expect(leftSystemText("London System", n)).toMatch(/^Leaves the London here: the usual system move \S+ wasn't a master move; chose d5$/);
  });

  it("keeps choosing system moves deeper in the line (e3 beats the more popular c4)", async () => {
    const spec2: Spec = {
      ...SPEC,
      "d4 d5 Nf3 c6": [["c4", 2000, 1500, 800], ["Bf4", 120, 150, 60]],
      "d4 d5 Nf3 c6 Bf4": [["Nf6", 100, 100, 50]],
      "d4 d5 Nf3 c6 Bf4 Nf6": [["c4", 800, 600, 300], ["e3", 40, 40, 20]],
    };
    const r = await run(spec2);
    expect(find(r.tree.children, "d4", "d5", "Nf3", "c6")!.children[0].san).toBe("Bf4");
    const again = find(r.tree.children, "d4", "d5", "Nf3", "c6", "Bf4", "Nf6")!;
    expect(again.children[0].san).toBe("e3");
    expect(again.children[0].leftSystem).toBeUndefined();
  });

  it("Caro-Kann as Black: system moves (c6, d5, dxe4, Bf5, Nd7 ...) are derived from its lines", async () => {
    const rows: FamilyRow[] = [
      ["B12", "Caro-Kann Defense", "e4 c6"],
      ["B12", "Caro-Kann Defense: Advance Variation", "e4 c6 d4 d5 e5 Bf5"],
      ["B13", "Caro-Kann Defense: Exchange Variation", "e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6"],
      ["B15", "Caro-Kann Defense: Main Line", "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7"],
    ];
    const trie = buildFamilyTrie(rows, "Caro-Kann Defense");
    const spec: Spec = {
      "": [["e4", 1500, 1500, 1300]],
      e4: [["c6", 400, 400, 300]],
      "e4 c6": [["d4", 1000, 800, 500]],
      "e4 c6 d4": [["d5", 900, 700, 400]],
      "e4 c6 d4 d5": [["Nd2", 700, 600, 300]],
      // Out of book after 4.Nd2: Nf6 is most played, but dxe4 and Bf5 are system moves.
      "e4 c6 d4 d5 Nd2": [["Nf6", 700, 600, 300], ["dxe4", 300, 300, 200], ["e6", 200, 100, 100]],
    };
    const r = await buildTheoryRepertoire({ colour: "b", family: "Caro-Kann Defense", fetchBook: fakeBook(spec), trie, ...base, minNodeGames: 1, replyMinGames: 1 });
    const mine = find(r.tree.children, "e4", "c6", "d4", "d5", "Nd2")!.children[0];
    expect(mine.by).toBe("me");
    expect(mine.san).toBe("dxe4");
    expect(mine.leftSystem).toBeUndefined();
  });

  it("R15-6: names Bd3, not Be2, as the usual London move (priority list over raw frequency), and prefers Bf4 early", async () => {
    // Be2 appears at more family positions than Bd3, so a pure frequency order would name Be2.
    const rows: FamilyRow[] = [
      ["D02", "Queen's Pawn Game: London System", "d4 d5 e3 Nf6 Nf3 e6 Be2"],
      ["D02", "Queen's Pawn Game: London System", "d4 Nf6 e3 b6 Nf3 Bb7 Be2"],
      ["D02", "Queen's Pawn Game: London System", "d4 d5 Nf3 Nf6 e3 e6 Be2"],
      ["D02", "Queen's Pawn Game: London System", "d4 Nf6 Nf3 d5 e3 Bg4 Bd3"],
      ["D00", "Queen's Pawn Game: Accelerated London System", "d4 d5 Bf4"],
      ["D02", "Queen's Pawn Game: London System", "d4 d5 Nf3 Nf6 Bf4 e6 e3 c5"],
    ];
    const trie = buildFamilyTrie(rows, "London System");
    const sys = systemMoves(trie, "w");
    const count = (san: string) => sys.find((m) => m.san === san)!.count;
    expect(count("Be2")).toBeGreaterThan(count("Bd3"));
    const order = sys.map((m) => m.san);
    expect(order.indexOf("Bf4")).toBeLessThan(order.indexOf("e3"));
    expect(order.indexOf("Bd3")).toBeLessThan(order.indexOf("Be2"));
    expect(order.indexOf("e3")).toBeLessThan(order.indexOf("Bd3"));
    // The marker: out of book (this move order is not on a family line), only c4 is a master move.
    const spec: Spec = {
      "": [["d4", 1500, 1500, 1300]],
      d4: [["Nf6", 700, 600, 300]],
      "d4 Nf6": [["Nf3", 400, 400, 200]],
      "d4 Nf6 Nf3": [["e6", 250, 250, 100]],
      "d4 Nf6 Nf3 e6": [["e3", 400, 400, 200]],
      "d4 Nf6 Nf3 e6 e3": [["c5", 300, 300, 100]],
      "d4 Nf6 Nf3 e6 e3 c5": [["c4", 2000, 1500, 800]],
    };
    const r = await buildTheoryRepertoire({ colour: "w", family: "London System", fetchBook: fakeBook(spec), trie, ...base, minNodeGames: 1, replyMinGames: 1 });
    const n = find(r.tree.children, "d4", "Nf6", "Nf3", "e6", "e3", "c5")!.children[0];
    expect(n.san).toBe("c4");
    expect(n.leftSystem?.usual).toBe("Bd3");
    expect(leftSystemText("London System", n)).toContain("the usual system move Bd3 wasn't a master move");
    // Early preference: Bf4 beats e3 and c3 even though e3 scores better and is played more.
    const early: Spec = {
      ...SPEC,
      "d4 d5 Nf3 c6": [["c4", 2000, 1500, 800], ["Bf4", 120, 150, 60], ["e3", 900, 500, 100], ["c3", 80, 60, 30]],
    };
    const r2 = await run(early);
    expect(find(r2.tree.children, "d4", "d5", "Nf3", "c6")!.children[0].san).toBe("Bf4");
  });

  it("summary flagged count equals the markers the list renders, counting only kept rows", async () => {
    const r = await run();
    const tree = r.tree;
    const total = renderedRows(tree, new Set()).reduce((n, x) => n + x.markers.length, 0);
    expect(total).toBeGreaterThan(0);
    expect(reviewSummary(tree).flagged).toBe(total);
    const copy: TheoryTree = JSON.parse(JSON.stringify(tree));
    copy.children[0].flag = { reasons: ["engine"], lossCp: 80, bestSan: "e4" };
    const dropped = new Set([nodeId([0, 1])]);
    const rendered = renderedRows(copy, dropped).reduce((n, x) => n + x.markers.length, 0);
    expect(reviewSummary(applyDrops(copy, dropped)).flagged).toBe(rendered);
    expect(reviewSummary(copy).leftSystem).toBeGreaterThanOrEqual(1);
  });
});

describe("roleOfSan / systemMoves", () => {
  it("makes a coarse piece->square role", () => {
    expect(roleOfSan("Bf4")).toBe("B->f4");
    expect(roleOfSan("Nbd2")).toBe("N->d2");
    expect(roleOfSan("e3")).toBe("P->e3");
    expect(roleOfSan("dxe4")).toBe("P->e4");
    expect(roleOfSan("O-O")).toBe("K->castle");
    expect(roleOfSan("Qb3+")).toBe("Q->b3");
  });
  it("lists the user's roles on the family lines only", () => {
    const w = systemMoves(londonTrie, "w").map((m) => m.role);
    expect(w).toEqual(expect.arrayContaining(["B->f4", "N->f3", "P->e3"]));
    expect(w).not.toContain("P->c4");
    expect(systemMoves(londonTrie, "b").map((m) => m.role)).toContain("P->d5");
  });
});
