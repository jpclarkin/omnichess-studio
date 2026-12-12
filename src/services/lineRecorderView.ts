/**
 * Pure helpers for rendering the recorded variation tree: the tree is flattened
 * into blocks (a run of moves at one indentation depth), main line first with each
 * variation indented right after the move it replaces.
 */
import { START_FEN, type Path, type RecNode, type RecTree } from "./lineRecorder";
import { Chess } from "chess.js";

export interface DisplayMove {
  path: Path;
  san: string;
  /** "1." / "1..." when a number must be shown, else "". */
  label: string;
  comment?: string;
}

export interface DisplayBlock {
  depth: number;
  moves: DisplayMove[];
}

export function displayBlocks(tree: RecTree): DisplayBlock[] {
  const startTurn = new Chess(tree.startFen ?? undefined).turn();
  const startNum = Number((tree.startFen ?? START_FEN).split(/\s+/)[5]) || 1;
  const offset = startTurn === "b" ? 1 : 0;
  const label = (ply: number, force: boolean) => {
    const p = ply + offset;
    const num = startNum + Math.floor(p / 2);
    if (p % 2 === 0) return `${num}.`;
    return force ? `${num}...` : "";
  };
  const out: DisplayBlock[] = [];

  const chain = (parent: Path, kids: { node: RecNode; idx: number }[], ply: number, depth: number) => {
    let block: DisplayBlock = { depth, moves: [] };
    out.push(block);
    let force = true;
    let cur: { node: RecNode; idx: number }[] = kids;
    let at = parent;
    let p = ply;
    while (cur.length) {
      const [main, ...alts] = cur;
      const path = [...at, main.idx];
      block.moves.push({ path, san: main.node.san, label: label(p, force), comment: main.node.comment });
      for (const alt of alts) chain(at, [alt], p, depth + 1);
      if (alts.length) {
        block = { depth, moves: [] };
        out.push(block);
      }
      force = alts.length > 0 || !!main.node.comment;
      at = path;
      p += 1;
      cur = main.node.children.map((node, idx) => ({ node, idx }));
    }
  };

  if (tree.children.length) chain([], tree.children.map((node, idx) => ({ node, idx })), 0, 0);
  return out.filter((b) => b.moves.length);
}
