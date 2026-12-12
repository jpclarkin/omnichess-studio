import { describe, expect, it } from "vitest";
import { createTree, endOfLine, pathNext, pathPrev, playMove, samePath, type Path, type RecTree } from "./lineRecorder";
import { displayBlocks } from "./lineRecorderView";

function play(tree: RecTree, path: Path, ...sans: string[]) {
  let t = tree;
  let p = path;
  for (const s of sans) {
    const r = playMove(t, p, s);
    t = r.tree;
    p = r.path;
  }
  return { tree: t, path: p };
}

describe("displayBlocks", () => {
  it("is empty for an empty tree", () => expect(displayBlocks(createTree())).toEqual([]));
  it("lays out main line and indented variations with numbers", () => {
    let a = play(createTree(), [], "e4", "e5", "Nf3");
    a = play(a.tree, [0], "c5", "Nf3");
    const blocks = displayBlocks(a.tree);
    const txt = blocks.map((b) => `${b.depth}:` + b.moves.map((m) => `${m.label}${m.label ? " " : ""}${m.san}`).join(" "));
    expect(txt).toEqual(["0:1. e4 e5", "1:1... c5 2. Nf3", "0:2. Nf3"]);
    expect(blocks[1].moves[0].path).toEqual([0, 1]);
    expect(blocks[2].moves[0].path).toEqual([0, 0, 0]);
  });
  it("numbers from a black-to-move FEN", () => {
    const t = createTree("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
    const a = play(t, [], "e5", "Nf3");
    expect(displayBlocks(a.tree)[0].moves.map((m) => m.label)).toEqual(["1...", "2."]);
  });
});

describe("path navigation", () => {
  it("prev/next/end", () => {
    const a = play(createTree(), [], "e4", "e5", "Nf3");
    expect(pathPrev([0, 0])).toEqual([0]);
    expect(pathPrev([])).toEqual([]);
    expect(pathNext(a.tree, [0])).toEqual([0, 0]);
    expect(pathNext(a.tree, [0, 0, 0])).toEqual([0, 0, 0]);
    expect(endOfLine(a.tree, [])).toEqual([0, 0, 0]);
    expect(samePath([0, 1], [0, 1])).toBe(true);
    expect(samePath([0], [0, 1])).toBe(false);
  });
});
