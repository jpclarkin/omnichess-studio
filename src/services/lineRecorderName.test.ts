import { describe, expect, it } from "vitest";
import { createTree, defaultLineName, playMove, type Path, type RecTree } from "./lineRecorder";

function line(sans: string[], startFen: string | null = null): RecTree {
  let tree = createTree(startFen);
  let path: Path = [];
  for (const san of sans) {
    const r = playMove(tree, path, san);
    tree = r.tree;
    path = r.path;
  }
  return tree;
}

describe("defaultLineName", () => {
  it("is empty below 2 plies", () => {
    expect(defaultLineName(line([]))).toBe("");
    expect(defaultLineName(line(["e4"]))).toBe("");
  });
  it("uses the first 6 plies of the main line", () => {
    expect(defaultLineName(line(["e4", "e5", "Nf3"]))).toBe("Line: 1.e4 e5 2.Nf3");
    expect(defaultLineName(line(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6"]))).toBe("Line: 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6");
  });
  it("follows the first variation as the main line", () => {
    let tree = line(["e4", "e5", "Nf3"]);
    tree = playMove(tree, [0], "c5").tree; // alternative to 1...e5
    expect(defaultLineName(tree)).toBe("Line: 1.e4 e5 2.Nf3");
  });
  it("prefers the opening name when known", () => {
    expect(defaultLineName(line(["e4", "c6"]), "Caro-Kann Defense")).toBe("Caro-Kann Defense");
  });
  it("numbers from a custom start position (Black to move)", () => {
    const fen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    expect(defaultLineName(line(["e5", "Nf3", "Nc6"], fen))).toBe("Line: 1...e5 2.Nf3 Nc6");
  });
});
