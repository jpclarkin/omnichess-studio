/**
 * Must-know endgame positions to play against the engine.
 * Every position is checked by `npm run validate:endgames` (legal FEN, engine eval matches the goal for
 * the user's colour, first key move is the engine's choice or within 0.15 pawns). Re-run it after any edit.
 * This file must stay free of runtime-only TypeScript syntax (enums etc.): the script imports it directly with Node.
 */
export type EndgameCategory = "King and pawn" | "Rook endings" | "Basic mates" | "Minor pieces";

export const ENDGAME_CATEGORIES: readonly EndgameCategory[] = ["King and pawn", "Rook endings", "Basic mates", "Minor pieces"];

export interface Endgame {
  id: string;
  title: string;
  category: EndgameCategory;
  fen: string;
  userColor: "white" | "black";
  goal: "win" | "draw";
  /** 1 easy, 2 medium, 3 hard. */
  difficulty: 1 | 2 | 3;
  /** 2-3 plain sentences: what to know. */
  idea: string;
  /** SAN of the user's first key moves ("show me" hint). The first one is engine-verified. */
  keyMoves: string[];
  expectedResult: "win" | "draw";
  /** Set only if the engine (not the user) moves first from `fen`; otherwise the user is on move. */
  engineMovesFirst?: boolean;
  sources?: string[];
}

export const ENDGAMES: readonly Endgame[] = [
  {
    id: "sq-win",
    title: "Rule of the square: the king is too far",
    category: "King and pawn",
    fen: "8/8/5k2/8/P7/8/8/7K w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "Draw an imaginary square from the pawn to the promotion rank. If the defending king cannot step into that square, the pawn simply runs to promotion. Here the black king is a file too far away, so push on.",
    keyMoves: ["a5", "a6"], expectedResult: "win",
  },
  {
    id: "sq-draw",
    title: "Rule of the square: catch the pawn",
    category: "King and pawn",
    fen: "8/8/3k4/8/P7/8/8/7K b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 1,
    idea: "When your king can step inside the pawn's square, you catch it, so do not worry about the far-away white king. Head for the pawn, and keep the white king out of play.",
    keyMoves: ["Kd5", "Kc5"], expectedResult: "draw",
  },
  {
    id: "key-squares",
    title: "King in front: take the opposition",
    category: "King and pawn",
    fen: "8/8/8/3k4/8/2K5/3P4/8 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "Opposition means the kings face each other with one square between them, and the side that does NOT have to move holds it. Step to d3 to take it, then walk the king forward ahead of the pawn.",
    keyMoves: ["Kd3", "Kc5"], expectedResult: "win",
  },
  {
    id: "opposition-key",
    title: "Opposition and the key squares",
    category: "King and pawn",
    fen: "8/4k3/8/3K4/4P3/8/8/8 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "With the pawn on e4 the key squares are d6, e6 and f6: if your king reaches one, the pawn queens. Move to e5 with the opposition-style king move and force the defender back.",
    keyMoves: ["Ke5", "Kf6"], expectedResult: "win",
  },
  {
    id: "king-6th",
    title: "King on the 6th in front of the pawn",
    category: "King and pawn",
    fen: "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "A king on the sixth rank in front of its pawn wins whoever is on move. Be careful to give way with the king first (Kf6 or Kd6) rather than pushing the pawn, and watch for stalemate tricks.",
    keyMoves: ["Kf6", "e6+"], expectedResult: "win",
  },
  {
    id: "q-v-a-pawn",
    title: "Queen against a rook pawn on the 7th",
    category: "King and pawn",
    fen: "8/8/8/8/8/2Q5/p7/1k5K b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 3,
    idea: "A rook pawn on the seventh with its king nearby draws against a queen because the queen's checks run into stalemate. Promote, let the queen check you, and aim for stalemate when the opponent's king is far away.",
    keyMoves: ["a1=Q", "Kb2+"], expectedResult: "draw",
  },
  {
    id: "q-v-a-pawn-2",
    title: "Queen against a rook pawn: far-away king",
    category: "King and pawn",
    fen: "7K/8/8/8/2Q5/8/p7/1k6 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 3,
    idea: "Same idea with the pawn on a2: while the white king is far from the pawn, the stalemate defence works. Do not run into a lost position: promote and use the checks.",
    keyMoves: ["a1=Q+", "Kb2"], expectedResult: "draw",
  },
  {
    id: "q-v-c-pawn",
    title: "Queen against a bishop pawn on the 7th",
    category: "King and pawn",
    fen: "8/8/8/8/8/Q7/2p5/1k5K b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 3,
    idea: "A bishop pawn on the seventh with the king supporting it can hold a draw if the attacking king is far away. Promote at the right moment and trade into a drawn king ending.",
    keyMoves: ["c1=Q+", "Kxc1"], expectedResult: "draw",
  },
  {
    id: "lucena",
    title: "Lucena: build a bridge",
    category: "Rook endings",
    fen: "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 3,
    idea: "Your pawn is on the seventh and your king is in front of it, but the enemy rook is cutting you off. Check with your rook, then play it to the fourth rank to build a bridge, so your king can step out and hide from the checks.",
    keyMoves: ["Rd1+", "Rd4"], expectedResult: "win",
  },
  {
    id: "philidor",
    title: "Philidor: keep the rook on the 6th",
    category: "Rook endings",
    fen: "4k3/8/r7/3PK3/8/8/8/1R6 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 2,
    idea: "Defend by keeping your rook on the sixth rank so the enemy king cannot cross it. When the pawn advances to the sixth, switch the rook to the far end of the board and check from behind.",
    keyMoves: ["Ke7", "Ke8", "Kd8"], expectedResult: "draw",
  },
  {
    id: "rook-cut-off",
    title: "Rook cut-off: shut the king in",
    category: "Basic mates",
    fen: "8/8/8/8/8/3k4/8/R3K3 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "Use the rook to cut the enemy king off along a file or rank so it cannot cross it, then bring your own king up. Do this before thinking about mate.",
    keyMoves: ["Rc1", "Rd1"], expectedResult: "win",
  },
  {
    id: "krk",
    title: "King and rook against king",
    category: "Basic mates",
    fen: "8/8/8/4k3/8/8/8/R3K3 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "Bring your king toward the centre while the rook cuts off the enemy king, and push it to the edge. Keep the rook a safe knight's move away from the enemy king, and give the final check on the edge.",
    keyMoves: ["Kf2"], expectedResult: "win",
  },
  {
    id: "kqk",
    title: "King and queen against king",
    category: "Basic mates",
    fen: "8/8/8/3k4/8/8/8/Q3K3 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "Use the queen a knight's move away from the enemy king to box it in, then bring your king up. Watch for stalemate: always leave the enemy king one safe square until you deliver mate.",
    keyMoves: ["Qf6", "Qe6+"], expectedResult: "win",
  },
  {
    id: "kbb",
    title: "Two bishops against king",
    category: "Minor pieces",
    fen: "8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "Two bishops on opposite colours work side by side on adjacent diagonals to herd the king to a corner, with your king helping. The mate happens in a corner.",
    keyMoves: ["Ke2", "Bg2"], expectedResult: "win",
  },
  {
    id: "right-bishop",
    title: "Rook pawn and the right-coloured bishop",
    category: "Minor pieces",
    fen: "7k/8/5K2/7P/8/8/8/2B5 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "A rook pawn plus a bishop that controls the promotion corner wins, because the defender cannot hide in the corner. Drive the king away and promote the pawn.",
    keyMoves: ["Kg6", "Ba3", "h6"], expectedResult: "win",
  },
  {
    id: "wrong-bishop",
    title: "Wrong-coloured bishop: take the pawn",
    category: "Minor pieces",
    fen: "7k/7P/5K2/8/8/8/8/5B2 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 2,
    idea: "A rook pawn with a bishop that does not control its promotion corner cannot win if the defending king reaches the corner. Take the pawn, and then simply stay near the corner.",
    keyMoves: ["Kxh7"], expectedResult: "draw",
  },
];
