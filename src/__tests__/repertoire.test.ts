import { afterEach, describe, expect, it, vi } from "vitest";
import { Chess } from "chess.js";
import { positionKey, buildOpeningTree } from "../services/openingTree";
import {
  bookStatus,
  compareToRepertoire,
  loadRepertoire,
  MAX_REPERTOIRE_CHARS,
  parseRepertoire,
  repertoireMovesAt,
  saveRepertoire,
} from "../services/repertoire";
import type { GameRecord, Outcome } from "../services/gameTypes";

const fenAfter = (sans: string[]) => {
  const c = new Chess();
  sans.forEach((s) => c.move(s));
  return c.fen();
};

describe("parseRepertoire", () => {
  it("indexes a main line by position", () => {
    const r = parseRepertoire("1. e4 e5 2. Nf3 Nc6 *", "w");
    expect(r.lines).toBe(1);
    expect(r.positions).toBe(4);
    expect(repertoireMovesAt(r.index, "w", new Chess().fen())).toEqual(["e4"]);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["e4"]))).toEqual(["e5"]);
  });

  it("follows variations as alternatives from the position before the move", () => {
    const r = parseRepertoire("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 (3... Nf6 4. O-O) (3... f5) 4. Ba4 *", "w");
    const afterBb5 = fenAfter(["e4", "e5", "Nf3", "Nc6", "Bb5"]);
    expect(repertoireMovesAt(r.index, "w", afterBb5).sort()).toEqual(["Nf6", "a6", "f5"]);
    // The main line continues after the variations.
    expect(repertoireMovesAt(r.index, "w", fenAfter(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"]))).toEqual(["Ba4"]);
    // The variation's own continuation is indexed too.
    expect(repertoireMovesAt(r.index, "w", fenAfter(["e4", "e5", "Nf3", "Nc6", "Bb5", "Nf6"]))).toEqual(["O-O"]);
  });

  it("handles nested variations", () => {
    const r = parseRepertoire("1. d4 d5 (1... Nf6 2. c4 (2. Nf3 e6) 2... e6) 2. c4 *", "w");
    expect(repertoireMovesAt(r.index, "w", fenAfter(["d4", "Nf6"])).sort()).toEqual(["Nf3", "c4"]);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["d4", "Nf6", "Nf3"]))).toEqual(["e6"]);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["d4", "Nf6", "c4"]))).toEqual(["e6"]);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["d4", "d5"]))).toEqual(["c4"]);
  });

  it("ignores comments, NAGs, annotations, clock tags and headers", () => {
    const pgn = `[Event "Study: Italian"]
[White "me"]

1. e4 {best by test [%clk 0:10:00]} e5 $1 2. Nf3! Nc6?! ; a line comment (with parens)
3. Bc4 {a comment with ) and ( inside} Bc5 1/2-1/2`;
    const r = parseRepertoire(pgn, "w");
    expect(r.errors).toEqual([]);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["e4", "e5", "Nf3", "Nc6"]))).toEqual(["Bc4"]);
  });

  it("handles glued move numbers and 0-0 castling", () => {
    const r = parseRepertoire("1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 Nf6 5.d3 0-0 6.0-0 *", "w");
    expect(r.errors).toEqual([]);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d3", "O-O"]))).toEqual(["O-O"]);
  });

  it("reads several games/chapters and merges them", () => {
    const pgn = `[Event "A"]\n\n1. e4 e5 *\n\n[Event "B"]\n\n1. e4 c5 2. Nf3 *\n\n[Event "C"]\n\n1. d4 d5 *`;
    const r = parseRepertoire(pgn, "w");
    expect(r.lines).toBe(3);
    expect(repertoireMovesAt(r.index, "w", new Chess().fen()).sort()).toEqual(["d4", "e4"]);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["e4"])).sort()).toEqual(["c5", "e5"]);
  });

  it("accepts bare moves with no headers", () => {
    expect(parseRepertoire("1. e4 e5", "b").positions).toBe(2);
  });

  it("starts from a [FEN] position when one is given", () => {
    const pgn = '[Event "Endgame"]\n[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K2R w K - 0 1"]\n\n1. Rh8+ Kd7 *';
    const r = parseRepertoire(pgn, "w");
    expect(r.errors).toEqual([]);
    expect(repertoireMovesAt(r.index, "w", "4k3/8/8/8/8/8/8/4K2R w K - 0 1")).toEqual(["Rh8+"]);
  });

  it("an illegal move ends that line only and is reported", () => {
    const pgn = `[Event "Bad"]\n\n1. e4 e5 2. Qxz9 Nc6 3. Nf3 *\n\n[Event "Good"]\n\n1. d4 d5 *`;
    const r = parseRepertoire(pgn, "w");
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatch(/Game 1.*Qxz9/);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["e4", "e5"]))).toEqual([]); // the broken move wasn't added
    expect(repertoireMovesAt(r.index, "w", new Chess().fen()).sort()).toEqual(["d4", "e4"]); // later game still imported
  });

  it("a broken line does not poison its variations or what follows them", () => {
    const r = parseRepertoire("1. e4 e5 2. Qxz9 (2. Nf3 Nc6) 2... Nc6 *", "w");
    expect(r.errors).toHaveLength(1);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["e4", "e5"]))).toEqual(["Nf3"]);
    expect(repertoireMovesAt(r.index, "w", fenAfter(["e4", "e5", "Nf3"]))).toEqual(["Nc6"]);
  });

  describe("lines (leaf count)", () => {
    const lines = (pgn: string) => parseRepertoire(pgn, "w").lines;

    it("counts a single main line as 1", () => {
      expect(lines("1. e4 e5 2. Nf3 Nc6 *")).toBe(1);
    });

    it("counts a sideline as a separate line", () => {
      expect(lines("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 (3... Nf6 4. d3) 4. Ba4 *")).toBe(2);
    });

    it("counts a sideline that ends its own line, and a branch at the last move", () => {
      expect(lines("1. e4 e5 2. Nf3 (2. Bc4) *")).toBe(2);
      expect(lines("1. e4 e5 (1... c5) *")).toBe(2);
    });

    it("counts one per main line across chapters", () => {
      expect(lines('[Event "A"]\n\n1. e4 e5 *\n\n[Event "B"]\n\n1. d4 d5 *')).toBe(2);
    });

    it("counts every leaf in nested variations", () => {
      // leaves: the d5 line's c4, Nf6-c4-e6 (e6), Nf6-Nf3-e6 (e6)
      expect(lines("1. d4 d5 (1... Nf6 2. c4 (2. Nf3 e6) 2... e6) 2. c4 *")).toBe(3);
    });

    it("counts a line cut short by an illegal move as ending at its last legal move", () => {
      expect(lines("1. e4 e5 2. Qxz9 Nc6 3. Nf3 *")).toBe(1);
      // A variation replacing the bad move is the line instead.
      expect(lines("1. e4 e5 2. Qxz9 (2. Nf3 Nc6) 2... Nc6 *")).toBe(1);
      // Nothing legal at all adds nothing.
      expect(lines("1. Qxz9 *")).toBe(0);
    });

    it("is 0 for empty or move-less input", () => {
      expect(lines("")).toBe(0);
      expect(lines('[Event "x"]\n\n*')).toBe(0);
    });
  });

  it("returns an empty repertoire for empty or move-less input", () => {
    expect(parseRepertoire("", "w").positions).toBe(0);
    expect(parseRepertoire('[Event "x"]\n\n*', "w").positions).toBe(0);
  });

  it("treats the same position as one entry for both colors' keys separately", () => {
    const w = parseRepertoire("1. e4 e5", "w");
    const b = parseRepertoire("1. e4 e5", "b");
    expect(w.index.has(positionKey("w", new Chess().fen()))).toBe(true);
    expect(w.index.has(positionKey("b", new Chess().fen()))).toBe(false);
    expect(b.index.has(positionKey("b", new Chess().fen()))).toBe(true);
  });
});

describe("bookStatus", () => {
  const r = parseRepertoire("1. e4 e5 2. Nf3 *", "w");
  it("classifies moves as book, off book, or unknown", () => {
    expect(bookStatus(r.index, "w", new Chess().fen(), "e4")).toBe("book");
    expect(bookStatus(r.index, "w", new Chess().fen(), "d4")).toBe("off");
    expect(bookStatus(r.index, "w", fenAfter(["d4"]), "d5")).toBe("unknown");
    expect(bookStatus(null, "w", new Chess().fen(), "e4")).toBe("unknown");
  });
});

function game(id: string, sans: string[], color: "w" | "b", outcome: Outcome): GameRecord {
  const c = new Chess();
  sans.forEach((s) => c.move(s));
  return {
    id, platform: "local", url: "", endTime: Number(id.replace(/\D/g, "")) || 1, timeClass: "blitz", initialSeconds: 300,
    rated: true, white: { name: "me", rating: 1500 }, black: { name: "them", rating: 1500 }, playerColor: color,
    outcome, termination: "", eco: null, openingName: null, pgn: c.pgn(), analysis: null,
  };
}

describe("compareToRepertoire", () => {
  const rep = parseRepertoire("1. e4 e5 2. Nf3 Nc6 3. Bb5 *", "w");

  it("lists where I left my repertoire, most frequent first", () => {
    const tree = buildOpeningTree([
      game("g1", ["e4", "e5", "Nf3", "Nc6", "Bc4"], "w", "loss"),
      game("g2", ["e4", "e5", "Nf3", "Nc6", "Bc4"], "w", "win"),
      game("g3", ["e4", "e5", "Nf3", "Nc6", "Bb5"], "w", "win"),
      game("g4", ["e4", "e5", "Nc3"], "w", "draw"),
    ]);
    const { deviations } = compareToRepertoire(tree, rep.index, "w");
    expect(deviations.map((d) => [d.san, d.games, d.expected])).toEqual([
      ["Bc4", 2, ["Bb5"]],
      ["Nc3", 1, ["Nf3"]],
    ]);
    expect(deviations[0].score).toBe(0.5);
    expect(deviations[0].lineSan).toEqual(["e4", "e5", "Nf3", "Nc6"]);
  });

  it("lists replies from opponents that the repertoire doesn't cover", () => {
    const tree = buildOpeningTree([
      game("g1", ["e4", "c5"], "w", "win"),
      game("g2", ["e4", "c5"], "w", "loss"),
      game("g3", ["e4", "e5"], "w", "win"),
    ]);
    const { outOfPrep, deviations } = compareToRepertoire(tree, rep.index, "w");
    expect(deviations).toEqual([]);
    expect(outOfPrep).toHaveLength(1);
    expect(outOfPrep[0]).toMatchObject({ san: "c5", games: 2, expected: ["e5"], score: 0.5 });
  });

  it("ignores positions the repertoire never reaches", () => {
    const tree = buildOpeningTree([game("g1", ["d4", "d5", "c4"], "w", "win")]);
    const { deviations, outOfPrep } = compareToRepertoire(tree, rep.index, "w");
    // d4 itself is a deviation at the start position, but nothing deeper in an unknown line.
    expect(deviations.map((d) => d.san)).toEqual(["d4"]);
    expect(outOfPrep).toEqual([]);
  });

  it("only compares games of the matching color", () => {
    const tree = buildOpeningTree([game("g1", ["e4", "e5", "Nf3", "Nc6", "Bc4"], "b", "loss")]);
    const { deviations, outOfPrep } = compareToRepertoire(tree, rep.index, "w");
    expect(deviations).toEqual([]);
    expect(outOfPrep).toEqual([]);
  });
});

describe("repertoire storage", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubStorage(initial: Record<string, string> = {}, failWrites = false) {
    const store = { ...initial };
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        if (failWrites) throw new Error("QuotaExceededError");
        store[k] = v;
      },
    });
    return store;
  }

  it("round-trips per color without touching the other", () => {
    stubStorage();
    expect(loadRepertoire()).toEqual({ w: "", b: "" });
    expect(saveRepertoire("w", "1. e4 e5")).toBeNull();
    expect(saveRepertoire("b", "1. d4 d5")).toBeNull();
    expect(loadRepertoire()).toEqual({ w: "1. e4 e5", b: "1. d4 d5" });
    expect(saveRepertoire("w", "")).toBeNull();
    expect(loadRepertoire()).toEqual({ w: "", b: "1. d4 d5" });
  });

  it("survives corrupt stored data", () => {
    stubStorage({ omnichess_repertoire_v1: "{not json" });
    expect(loadRepertoire()).toEqual({ w: "", b: "" });
    stubStorage({ omnichess_repertoire_v1: JSON.stringify({ w: 5, b: "x" }) });
    expect(loadRepertoire()).toEqual({ w: "", b: "x" });
  });

  it("reports a full or unavailable store instead of throwing", () => {
    stubStorage({}, true);
    expect(saveRepertoire("w", "1. e4")).toMatch(/Couldn't save/);
  });

  it("rejects oversized input", () => {
    stubStorage();
    expect(saveRepertoire("w", "x".repeat(MAX_REPERTOIRE_CHARS + 1))).toMatch(/too large/);
    expect(loadRepertoire().w).toBe("");
  });
});
