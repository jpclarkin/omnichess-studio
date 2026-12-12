import { describe, expect, it } from "vitest";
import {
  appendChapter,
  chapterText,
  countMoves,
  createTree,
  deleteFromHere,
  fenAt,
  fromPgn,
  leafLines,
  listChapters,
  playMove,
  promoteVariation,
  removeChapter,
  replaceChapter,
  sansAlong,
  setComment,
  toPgn,
  undoLast,
  goTo,
  type Path,
  type RecTree,
} from "./lineRecorder";
import { MAX_REPERTOIRE_CHARS, parseRepertoire } from "./repertoire";

function play(tree: RecTree, path: Path, ...sans: string[]) {
  let t = tree;
  let p = path;
  for (const s of sans) {
    const r = playMove(t, p, s);
    expect(r.error).toBeNull();
    t = r.tree;
    p = r.path;
  }
  return { tree: t, path: p };
}

describe("playMove", () => {
  it("continues the main line and rejects illegal moves", () => {
    const a = play(createTree(), [], "e4", "e5");
    expect(sansAlong(a.tree, a.path)).toEqual(["e4", "e5"]);
    const bad = playMove(a.tree, a.path, "Qh8");
    expect(bad.error).not.toBeNull();
    expect(bad.tree).toBe(a.tree);
  });
  it("accepts from/to/promotion", () => {
    const r = playMove(createTree(), [], { from: "e2", to: "e4" });
    expect(sansAlong(r.tree, r.path)).toEqual(["e4"]);
    const t = createTree("8/P6k/8/8/8/8/8/K7 w - - 0 1");
    const q = playMove(t, [], { from: "a7", to: "a8", promotion: "q" });
    expect(q.tree.children[0].san).toBe("a8=Q");
  });
  it("branches when the cursor is not at a leaf, and reuses an existing move", () => {
    const a = play(createTree(), [], "e4", "e5", "Nf3");
    const b = playMove(a.tree, [0], "c5");
    expect(b.tree.children[0].children.map((n) => n.san)).toEqual(["e5", "c5"]);
    expect(b.path).toEqual([0, 1]);
    const same = playMove(a.tree, [0], "e5");
    expect(same.path).toEqual([0, 0]);
    expect(countMoves(same.tree)).toBe(3);
  });
  it("does not mutate the previous tree", () => {
    const a = play(createTree(), [], "e4");
    const before = JSON.stringify(a.tree);
    playMove(a.tree, [0], "e5");
    expect(JSON.stringify(a.tree)).toBe(before);
  });
});

describe("edit operations", () => {
  const base = () => {
    const a = play(createTree(), [], "e4", "e5", "Nf3");
    return playMove(a.tree, [0], "c5");
  };
  it("deleteFromHere removes the subtree", () => {
    const b = base();
    const d = deleteFromHere(b.tree, [0, 0]);
    expect(d.path).toEqual([0]);
    expect(countMoves(d.tree)).toBe(2);
    expect(leafLines(d.tree)).toEqual([["e4", "c5"]]);
  });
  it("undoLast removes the last move of the line", () => {
    const a = play(createTree(), [], "e4", "e5");
    const u = undoLast(a.tree, a.path);
    expect(countMoves(u.tree)).toBe(1);
    expect(u.path).toEqual([0]);
    const mid = undoLast(a.tree, [0]);
    expect(mid.path).toEqual([0]);
    expect(countMoves(mid.tree)).toBe(1);
  });
  it("promoteVariation swaps main line", () => {
    const b = base();
    const p = promoteVariation(b.tree, b.path);
    expect(p.path).toEqual([0, 0]);
    expect(p.tree.children[0].children.map((n) => n.san)).toEqual(["c5", "e5"]);
    expect(promoteVariation(p.tree, p.path).tree).toBe(p.tree);
  });
  it("goTo clamps invalid paths, fenAt follows the path", () => {
    const a = play(createTree(), [], "e4");
    expect(goTo(a.tree, [3, 3])).toEqual([]);
    expect(fenAt(a.tree, [0])).toContain("4P3");
  });
  it("comments are sanitised and removable", () => {
    const a = play(createTree(), [], "e4");
    const c = setComment(a.tree, [0], " the {main}\n move ");
    expect(c.children[0].comment).toBe("the main move");
    expect(setComment(c, [0], "").children[0].comment).toBeUndefined();
  });
});

describe("toPgn / fromPgn", () => {
  it("writes headers and nested variations", () => {
    let a = play(createTree(), [], "e4", "e5", "Nf3");
    a = play(a.tree, [0], "c5");
    const t = setComment(a.tree, [0, 0], "Open game");
    const pgn = toPgn(t, { event: "Test line", colour: "w", course: "My Course", chapter: "Ch 1" });
    expect(pgn).toContain('[Event "Test line"]');
    expect(pgn).toContain('[Annotator "My Course"]');
    expect(pgn).toContain('[Result "*"]');
    expect(pgn).not.toContain("SetUp");
    expect(pgn).toContain("1. e4 e5 {Open game} (1... c5) 2. Nf3 *");
  });
  it("round-trips through fromPgn", () => {
    let a = play(createTree(), [], "e4", "c6", "d4", "d5", "e5");
    a = play(a.tree, [0, 0], "Nc3", "d5");
    a = play(a.tree, [0, 0, 0, 0], "Nf3");
    const pgn = toPgn(a.tree, { event: "X", colour: "b" });
    const back = fromPgn(pgn);
    expect(back.errors).toEqual([]);
    expect(back.event).toBe("X");
    expect(leafLines(back.tree)).toEqual(leafLines(a.tree));
    expect(toPgn(back.tree, { event: "X", colour: "b" })).toBe(pgn);
  });
  it("handles a FEN start with black to move", () => {
    const fen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const a = play(createTree(fen), [], "e5", "Nf3");
    const pgn = toPgn(a.tree, { event: "F", colour: "w" });
    expect(pgn).toContain(`[FEN "${fen}"]`);
    expect(pgn).toContain('[SetUp "1"]');
    expect(pgn).toContain("1... e5 2. Nf3 *");
    const back = fromPgn(pgn);
    expect(back.tree.startFen).toBe(fen);
    expect(sansAlong(back.tree, [0, 0])).toEqual(["e5", "Nf3"]);
  });
  it("reads variations, comments, NAGs, and reports illegal moves", () => {
    const g = fromPgn('[Event "A"]\n\n1. e4 {hi} e5 (1... c5 $1 2. Nf3) 2. Qh5?! Nc6 3. Bxx *');
    expect(g.tree.children[0].children.map((n) => n.san)).toEqual(["e5", "c5"]);
    expect(g.tree.children[0].comment).toBe("hi");
    expect(g.errors).toHaveLength(1);
    expect(leafLines(g.tree).map((l) => l.join(" "))).toEqual(["e4 e5 Qh5 Nc6", "e4 c5 Nf3"]);
  });
  it("sanitises header values", () => {
    const pgn = toPgn(createTree(), { event: 'A "q"\nB', colour: "w" });
    expect(pgn).toContain("[Event \"A 'q' B\"]");
  });
});

const chap = (event: string, moves: string[], course = "C") => {
  const r = play(createTree(), [], ...moves);
  return toPgn(r.tree, { event, colour: "w", course });
};

describe("chapters", () => {
  it("append joins with a blank line and never loses text", () => {
    const old = '[Event "Old"]\n\n1. d4 d5 *';
    const r = appendChapter(old, chap("New", ["e4", "e5"]));
    expect(r.error).toBeNull();
    expect(r.text.startsWith(old)).toBe(true);
    expect(r.text).toContain('\n\n[Event "New"]');
    expect(appendChapter("", chap("N", ["e4"])).text.startsWith("[Event")).toBe(true);
  });
  it("lists chapters with counts, course and offsets", () => {
    let s = appendChapter("", chap("One", ["e4", "e5", "Nf3"], "Course A")).text;
    s = appendChapter(s, chap("Two", ["d4", "d5"], "Course B")).text;
    const l = listChapters(s);
    expect(l.map((c) => [c.event, c.course, c.moves, c.lines])).toEqual([
      ["One", "Course A", 3, 1],
      ["Two", "Course B", 2, 1],
    ]);
    expect(s.slice(l[1].startOffset, l[1].endOffset)).toContain('[Event "Two"]');
    expect(l[0].endOffset).toBe(l[1].startOffset);
  });
  it("treats bare moves as one 'Imported lines' chapter", () => {
    const l = listChapters("1. e4 e5 2. Nf3 (2. Bc4) *");
    expect(l).toHaveLength(1);
    expect(l[0].event).toBe("Imported lines");
    expect(l[0].lines).toBe(2);
    expect(listChapters("  ")).toEqual([]);
  });
  it("splits the same way as parseRepertoire (preface kept)", () => {
    const s = '1. e4 e5 *\n\n[Event "X"]\n\n1. d4 d5 *';
    expect(listChapters(s)).toHaveLength(2);
    expect(parseRepertoire(s, "w").lines).toBe(2);
  });
  it("detects duplicates by movetext", () => {
    const s = appendChapter("", chap("One", ["e4", "e5"])).text;
    const dup = appendChapter(s, chap("Renamed", ["e4", "e5"]));
    expect(dup.duplicate).toBe(0);
    expect(dup.text).toBe(s);
    const forced = appendChapter(s, chap("Renamed", ["e4", "e5"]), { allowDuplicate: true });
    expect(listChapters(forced.text)).toHaveLength(2);
  });
  it("removes and replaces chapters", () => {
    let s = appendChapter("", chap("One", ["e4", "e5"])).text;
    s = appendChapter(s, chap("Two", ["d4", "d5"])).text;
    s = appendChapter(s, chap("Three", ["c4", "e5"])).text;
    const rm = removeChapter(s, 1);
    expect(listChapters(rm.text).map((c) => c.event)).toEqual(["One", "Three"]);
    const rp = replaceChapter(s, 1, chap("Two b", ["d4", "Nf6"]));
    expect(listChapters(rp.text).map((c) => c.event)).toEqual(["One", "Two b", "Three"]);
    expect(removeChapter(s, 9).error).not.toBeNull();
    expect(replaceChapter(s, 9, "x").error).not.toBeNull();
    expect(chapterText(s, 2)).toContain('[Event "Three"]');
    expect(chapterText(s, 5)).toBeNull();
  });
  it("returns an error string over the size cap instead of throwing", () => {
    const big = "x".repeat(MAX_REPERTOIRE_CHARS - 10);
    const r = appendChapter(big, chap("N", ["e4", "e5"]));
    expect(r.error).toMatch(/too large/);
    expect(r.text).toBe(big);
    const s = appendChapter("", chap("One", ["e4", "e5"])).text;
    expect(replaceChapter(s, 0, `[Event "B"]\n\n1. e4 {${"y".repeat(MAX_REPERTOIRE_CHARS)}}`).error).toMatch(/too large/);
  });
});

describe("round trip through parseRepertoire", () => {
  it("adds the recorded positions (White, with variations)", () => {
    const before = parseRepertoire("", "w");
    let a = play(createTree(), [], "e4", "e5", "Nf3", "Nc6");
    a = play(a.tree, [0, 0], "Bc4");
    const text = appendChapter("", toPgn(a.tree, { event: "Open", colour: "w" })).text;
    const after = parseRepertoire(text, "w");
    expect(after.errors).toEqual([]);
    expect(after.lines).toBe(leafLines(a.tree).length);
    expect(after.positions).toBeGreaterThan(before.positions);
    expect(after.positions).toBe(4); // start, e4, e4 e5 (Nf3 and Bc4), e4 e5 Nf3 (Nc6)
  });
  it("Black repertoire: positions keyed for black", () => {
    const a = play(createTree(), [], "e4", "c6", "d4", "d5");
    const text = appendChapter("", toPgn(a.tree, { event: "Caro-Kann", colour: "b" })).text;
    const p = parseRepertoire(text, "b");
    expect(p.positions).toBe(4);
    expect(p.lines).toBe(1);
    const second = toPgn(play(createTree(), [], "e4", "c6", "Nc3", "d5").tree, { event: "Two", colour: "b" });
    const p2 = parseRepertoire(appendChapter(text, second).text, "b");
    expect(p2.positions).toBeGreaterThan(p.positions);
    expect(p2.lines).toBe(2);
  });
});
