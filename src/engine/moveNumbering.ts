/**
 * Move numbering for games that may start from a custom FEN (Retry, Play it out, endgame
 * practice). A standard game starts at move 1 with White to move; a FEN at move 14 with
 * Black to move numbers its first move "14..." and the next "15.".
 */

export interface StartInfo {
  fullmove: number;
  turn: "w" | "b";
}

export function startInfoFromFen(fen: string | undefined | null): StartInfo {
  const parts = (fen ?? "").trim().split(/\s+/);
  const turn = parts[1] === "b" ? "b" : "w";
  const fullmove = Number(parts[5]);
  return { fullmove: Number.isInteger(fullmove) && fullmove >= 1 ? fullmove : 1, turn };
}

/** Move number shown for the 1-based `ply` of a game that began at `startFen` (standard start when omitted). */
export function moveNumberAtPly(startFen: string | undefined | null, ply: number): number {
  const { fullmove, turn } = startInfoFromFen(startFen);
  const i = Math.max(0, ply - 1);
  return fullmove + Math.floor((i + (turn === "b" ? 1 : 0)) / 2);
}

/** Return `moves` with moveNumber recomputed from the first move's start position. Standard games are unchanged. */
export function withStartNumbering<T extends { ply: number; moveNumber: number }>(moves: T[], startFen: string | undefined | null): T[] {
  return moves.map((m) => {
    const n = moveNumberAtPly(startFen, m.ply);
    return n === m.moveNumber ? m : { ...m, moveNumber: n };
  });
}

/** Pair moves into score-sheet rows by move number; a row may have only a black move (Black-to-move start). */
export function pairMoveRows<T extends { moveNumber: number; color: "w" | "b" }>(
  moves: readonly T[],
): { moveNumber: number; white?: T; black?: T }[] {
  const rows: { moveNumber: number; white?: T; black?: T }[] = [];
  for (const m of moves) {
    const last = rows[rows.length - 1];
    if (m.color === "b" && last && !last.black && last.moveNumber === m.moveNumber) last.black = m;
    else rows.push(m.color === "w" ? { moveNumber: m.moveNumber, white: m } : { moveNumber: m.moveNumber, black: m });
  }
  return rows;
}
