/**
 * Must-know endgame positions to play against the engine.
 * Every position, every stored `line` and every symmetry variant is checked against the Lichess 7-piece tablebase by
 * `npm run validate:endgames` (see scripts/validate-endgames.mjs). Re-run it after any edit.
 * `line` is both sides' moves from `fen` (SAN): the user's moves are `keyMoves`, the other side's are the tablebase's best replies.
 * Positions marked `random` get a fresh random placement each time they are played (endgameVariants.ts).
 * This file must stay free of runtime-only TypeScript syntax (enums etc.): the script imports it directly with Node.
 */
export type EndgameCategory = "King and pawn" | "Rook endings" | "Queen endings" | "Minor pieces" | "Basic mates";

export const ENDGAME_CATEGORIES: readonly EndgameCategory[] = ["King and pawn", "Rook endings", "Queen endings", "Minor pieces", "Basic mates"];

/** Basic mates that are replayed from fresh random placements that are wins by construction. */
export type RandomMate = "kqk" | "krk" | "kbbk" | "kbnk";

export interface Endgame {
  id: string;
  title: string;
  category: EndgameCategory;
  fen: string;
  userColor: "white" | "black";
  goal: "win" | "draw";
  /** 1 easy, 2 medium, 3 hard. */
  difficulty: 1 | 2 | 3;
  /** 2-4 plain sentences: what actually happens in the tablebase line below. */
  idea: string;
  /** SAN of the user's own moves along `line`, in tablebase-optimal order ("Show me"). */
  keyMoves: string[];
  /** SAN of both sides' moves from `fen`; the user's moves are `keyMoves`. */
  line: string[];
  expectedResult: "win" | "draw";
  /** Set only if the engine (not the user) moves first from `fen`; otherwise the user is on move. */
  engineMovesFirst?: boolean;
  /** Play a fresh random placement of this basic mate instead of `fen`. */
  random?: RandomMate;
  sources?: string[];
}

export const ENDGAMES: readonly Endgame[] = [
  {
    id: "sq-win",
    title: "Rule of the square: the king is too far",
    category: "King and pawn",
    fen: "8/8/5k2/8/P7/8/8/7K w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "Draw an imaginary square from the pawn to its promotion square (here a4 to a8, so the square is four steps along each side). If the defending king cannot step into that square, the pawn simply runs home. The black king on f6 is outside the square, so push the pawn and queen it.",
    keyMoves: ["a5","a6","a7","a8=Q"],
    line: ["a5","Ke5","a6","Kd4","a7","Kc4","a8=Q"],
    expectedResult: "win",
  },
  {
    id: "sq-draw",
    title: "Rule of the square: catch the pawn",
    category: "King and pawn",
    fen: "8/8/3k4/8/P7/8/8/7K b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 1,
    idea: "Your king stands inside the pawn's square, so you can catch it. Head straight for the pawn with the king (Kc5, then Kb5) and capture it when it reaches a6; do not wait for the white king, it is too far away to help.",
    keyMoves: ["Kc5","Kb5","Kxa6"],
    line: ["Kc5","a5","Kb5","a6","Kxa6"],
    expectedResult: "draw",
  },
  {
    id: "key-squares",
    title: "King in front: take the opposition",
    category: "King and pawn",
    fen: "8/8/8/3k4/8/2K5/3P4/8 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "Your king on c3 is beside the pawn on d2 and one rank ahead of it, and Kd3 takes the opposition: the kings face each other on d3 and d5 with one square between them and Black is to move, so the black king has to give way. Then bring your king up in front of the pawn (Ke4, a sideways step to Kd4, then Ke5), keeping the black king away. Push the pawn (d3) only once your king is ahead of it.",
    keyMoves: ["Kd3","Ke4","Kd4","Ke5","d3"],
    line: ["Kd3","Kc5","Ke4","Kd6","Kd4","Kc6","Ke5","Kd7","d3"],
    expectedResult: "win",
  },
  {
    id: "opposition-key",
    title: "Opposition and the key squares",
    category: "King and pawn",
    fen: "8/4k3/8/3K4/4P3/8/8/8 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "With the white pawn on e4 the key squares are the three squares on the sixth rank in front of it: if your king reaches one of them the pawn queens by force. Ke5 takes the opposition against the black king on e7, and after Kd7 you step round with Kf6, onto a key square, and then walk the king and pawn up the board.",
    keyMoves: ["Ke5","Kf6","Kf7","e5","e6"],
    line: ["Ke5","Kd7","Kf6","Kd8","Kf7","Kc7","e5","Kb6","e6"],
    expectedResult: "win",
  },
  {
    id: "king-6th",
    title: "King on the 6th in front of the pawn",
    category: "King and pawn",
    fen: "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "A king on the sixth rank in front of its pawn wins whoever is on move. Here your own king on e6 blocks the pawn on e5, so step aside with Kd6; the pawn then advances (e6+ when Black plays Kf7) and your king escorts it to the queening square e8.",
    keyMoves: ["Kd6","e6+","Kd7","e7","e8=Q"],
    line: ["Kd6","Kf7","e6+","Kf8","Kd7","Kg7","e7","Kf6","e8=Q"],
    expectedResult: "win",
  },
  {
    id: "outside-passed",
    title: "Outside passed pawn",
    category: "King and pawn",
    fen: "8/6pp/4k3/8/P2K4/8/6PP/8 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "Your a-pawn is a passed pawn far from the kingside pawns, so the black king cannot both stop it and guard its own pawns. Push it (a5, a6): the black king has to chase it (Kd6, Kc7, Kb6) and takes it on a6, which costs it many moves. Meanwhile your king goes the other way (Ke5, Kf5, Ke6, Kf7) and starts to eat the kingside pawns (Kxg7) while the black king is too far away to help.",
    keyMoves: ["a5","a6","Ke5","Kf5","Ke6","Kf7","Kxg7"],
    line: ["a5","Kd6","a6","Kc7","Ke5","Kb6","Kf5","Kxa6","Ke6","h5","Kf7","Kb5","Kxg7","Kc4"],
    expectedResult: "win",
  },
  {
    id: "opposition-draw",
    title: "Defender takes the opposition",
    category: "King and pawn",
    fen: "4k3/8/8/4K3/4P3/8/8/8 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 2,
    idea: "You are the defender and it is your move: the only move that draws is Ke7, taking the opposition against the white king on e5 and standing in front of the pawn. Keep your king in front of the pawn and match the white king: after Kd5 reply Kd7 (the kings face each other again), and when the pawn advances (e5) go back to e7. When the pawn reaches e6 step back to e8 and wait; after Kd6 Kd8, e7+ Ke8 and Ke6 White has made no progress and it is stalemate.",
    keyMoves: ["Ke7","Kd7","Ke7","Ke8","Kd8","Ke8"],
    line: ["Ke7","Kd5","Kd7","e5","Ke7","e6","Ke8","Kd6","Kd8","e7+","Ke8","Ke6"],
    expectedResult: "draw",
  },
  {
    id: "rook-pawn-draw",
    title: "Rook pawn: run to the corner",
    category: "King and pawn",
    fen: "k7/8/K7/P7/8/8/8/8 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 2,
    idea: "With a rook pawn the defending king draws by reaching the corner in front of the pawn, because the pawn can never promote on a square your king holds. Your king is already in the corner and Kb8 is your only legal move. Then go back towards the corner (Ka7 once the white king has left, then Ka8) and take the pawn when it reaches a7.",
    keyMoves: ["Kb8","Ka7","Ka8"],
    line: ["Kb8","Kb5","Ka7","a6","Ka8","a7"],
    expectedResult: "draw",
  },
  {
    id: "lucena",
    title: "Lucena: build a bridge",
    category: "Rook endings",
    fen: "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 3,
    idea: "Your pawn is on b7 with your king in front of it on b8, and your rook on c1 shuts the black king off along the c-file, but Black's rook stops your king from stepping out. Check first (Rd1+), then put your rook on the fourth rank (Rd4) to start the bridge. Step the king out (Kc7); when Black checks (Rc2+), shelter on b6 and use the rook on b4 to block the checks. Once the bridge is built your king can walk out and the pawn queens.",
    keyMoves: ["Rd1+","Rd4","Kc7","Kb6","Rb4"],
    line: ["Rd1+","Ke7","Rd4","Ke6","Kc7","Rc2+","Kb6","Rf2","Rb4"],
    expectedResult: "win",
  },
  {
    id: "philidor",
    title: "Philidor: keep the rook on the 6th",
    category: "Rook endings",
    fen: "4k3/8/r7/3PK3/8/8/8/1R6 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 2,
    idea: "Defend by keeping your rook on the sixth rank, so the white king cannot step forward past it (Rg6 in the line). When the pawn does reach the sixth (d6), keep your king in front of it (Kd7) and drop your rook to the far side of the board (Rg2, then Ra2), ready to check from behind. Those checks leave the white king nowhere to hide, so White can make no progress.",
    keyMoves: ["Rg6","Kd7","Rg2","Ra2"],
    line: ["Rg6","d6","Kd7","Ra1","Rg2","Rb1","Ra2","Rc1"],
    expectedResult: "draw",
  },
  {
    id: "q-v-a-pawn",
    title: "Queen against a rook pawn: king in the corner",
    category: "Queen endings",
    fen: "8/8/8/4K3/4Q3/8/p7/k7 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 3,
    idea: "A rook pawn on the seventh draws against a queen when the attacking king is far away: the queen cannot win it without allowing stalemate or a queen trade. Your king sits on the pawn's promotion square and has one move, Kb2. If the queen then guards a1 (Qe1), promote anyway (a1=Q); after Qxa1+ you recapture with Kxa1 and only the bare kings are left, a draw.",
    keyMoves: ["Kb2","a1=Q","Kxa1"],
    line: ["Kb2","Qe1","a1=Q","Qxa1+","Kxa1"],
    expectedResult: "draw",
  },
  {
    id: "q-v-c-pawn",
    title: "Queen against a bishop pawn on the 7th",
    category: "Queen endings",
    fen: "8/8/8/4K3/4Q3/8/2p5/1k6 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 3,
    idea: "A bishop pawn on the seventh can also draw when the white king is far away, if your king stays right beside it. Kb2 holds here, and you meet each queen check by staying close to the pawn: after Qd4+ the move Kb1 holds, and after Qb4+ the move Ka2 holds. Several natural king moves lose, so check each one before you play it.",
    keyMoves: ["Kb2","Kb1","Ka2","Kb2"],
    line: ["Kb2","Qd4+","Kb1","Qb4+","Ka2","Qe1","Kb2"],
    expectedResult: "draw",
  },
  {
    id: "q-v-r",
    title: "Queen against rook",
    category: "Queen endings",
    fen: "8/8/8/8/5k2/8/2r3K1/Q7 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 3,
    idea: "A queen beats a lone rook, but it is a long job (up to about 29 moves from here). Your king starts in check from the rook on the second rank, so first step it out of range (Kh3). Then use checks (Qf1+, Qf3+, Qd1+, Qa1+) to drive the black king away from its rook while your own king comes up (Kg3, Kf3); the rook is won only much later, when a check also attacks it.",
    keyMoves: ["Kh3","Qf1+","Kg3","Qf3+","Qd1+","Kf3","Qa1+"],
    line: ["Kh3","Re2","Qf1+","Ke3","Kg3","Rc2","Qf3+","Kd4","Qd1+","Kc3","Kf3","Rd2","Qa1+","Kd3"],
    expectedResult: "win",
  },
  {
    id: "right-bishop",
    title: "Rook pawn and the right-coloured bishop",
    category: "Minor pieces",
    fen: "7k/8/5K2/7P/8/8/8/2B5 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "A rook pawn plus a bishop that controls its promotion corner wins: your dark-squared bishop covers h8. Bring the king up with Kg6: the black king can only shuffle between g8 and h8, so use a quiet bishop move (Ba3) to lose a tempo, then advance the pawn with check (h6, h7+).",
    keyMoves: ["Kg6","Ba3","h6","h7+"],
    line: ["Kg6","Kg8","Ba3","Kh8","h6","Kg8","h7+","Kh8"],
    expectedResult: "win",
  },
  {
    id: "wrong-bishop",
    title: "Wrong-coloured bishop: take the pawn",
    category: "Minor pieces",
    fen: "7k/7P/5K2/8/8/8/8/5B2 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 2,
    idea: "The pawn is on h7, but White's bishop is a light-squared bishop and the promotion square h8 is a dark square, so the bishop can never control it. Take the pawn at once with Kxh7: bishop and king against a bare king is a dead draw.",
    keyMoves: ["Kxh7"],
    line: ["Kxh7"],
    expectedResult: "draw",
  },
  {
    id: "opposite-bishops",
    title: "Opposite-coloured bishops: stay active",
    category: "Minor pieces",
    fen: "4k3/8/4b3/4P3/8/8/8/2B1K3 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 2,
    idea: "With bishops on opposite colours one extra pawn is usually not enough, because White's bishop can never attack or defend the squares your bishop controls. Play Ba2 to keep your light-squared bishop's eye on e6 along the a2-e6 diagonal, so the pawn cannot advance safely; if it steps to e6, take it (Bxe6). Then keep your bishop active and safe (Ba2, Bb1) and bishop against bishop is a dead draw.",
    keyMoves: ["Ba2","Bxe6","Ba2","Bb1"],
    line: ["Ba2","e6","Bxe6","Bb2","Ba2","Ba1","Bb1","Bb2"],
    expectedResult: "draw",
  },
  {
    id: "r-v-n",
    title: "Rook against knight: stay close",
    category: "Minor pieces",
    fen: "7k/6n1/8/8/8/8/4K3/R7 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 3,
    idea: "A lone knight can hold against a rook as long as the rook can never attack it and give check in the same move. Only a few moves draw from the position of the black knight on g7 (the tablebase confirms Nf5), and some natural-looking ones lose at once. Hop to the centre (Nf5), give a check with the knight (Nd4+), then keep it where the rook cannot attack it (Nf3).",
    keyMoves: ["Nf5","Nd4+","Nf3"],
    line: ["Nf5","Rb1","Nd4+","Kd1","Nf3","Ra1"],
    expectedResult: "draw",
  },
  {
    id: "r-v-b",
    title: "Rook against bishop: save the bishop",
    category: "Minor pieces",
    fen: "8/8/8/8/8/4k3/b7/R3K3 b - - 0 1",
    userColor: "black", goal: "draw", difficulty: 3,
    idea: "Rook against bishop is a draw with accurate play. The rook already attacks your bishop, so it must move away along its diagonal, at least as far as c4 (Bc4 here; a shorter move loses), and then hit the rook again when you can (Ba2 attacks Rb1) while keeping your king and bishop together. In a corner of the OPPOSITE colour to your bishop the bishop can step in front of the rook's checks; in a corner of its own colour it can't, and the rook mates, so never let the rook herd you into that corner.",
    keyMoves: ["Bc4","Ba2"],
    line: ["Bc4","Rb1","Ba2","Ra1"],
    expectedResult: "draw",
  },
  {
    id: "rook-cut-off",
    title: "Rook cut-off: shut the king in",
    category: "Basic mates",
    fen: "8/8/8/8/8/3k4/8/R3K3 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "Use the rook to cut the enemy king off along a rank (Ra4 stops the black king crossing the fourth rank). Keep the rook a long way from the black king so it can never be attacked (Rh4), and bring your own king up (Kf2). When the black king steps down a rank (Kc2) follow with the rook to shrink the box (Rh3).",
    keyMoves: ["Ra4","Rh4","Kf2","Rh3"],
    line: ["Ra4","Ke3","Rh4","Kd3","Kf2","Kc2","Rh3","Kb1"],
    expectedResult: "win",
  },
  {
    id: "krk",
    title: "King and rook against king",
    category: "Basic mates",
    fen: "8/8/8/4k3/8/8/8/R3K3 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "A rook alone cannot mate, so bring your own king up towards the enemy king instead of leaving it at home. Keep the rook a safe distance from the enemy king so it can never be captured. When the kings face each other with one square between them, a rook check along the enemy king's rank drives it back one rank, and you repeat this until the last check is given on the edge rank.",
    keyMoves: ["Ke2","Kf2","Ke3","Ke4","Kd4","Ra6+"],
    line: ["Ke2","Kd4","Kf2","Kc4","Ke3","Kc5","Ke4","Kc6","Kd4","Kd6","Ra6+","Kd7"],
    expectedResult: "win",
    random: "krk",
  },
  {
    id: "kqk",
    title: "King and queen against king",
    category: "Basic mates",
    fen: "8/8/8/3k4/8/8/8/Q3K3 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 1,
    idea: "Use the queen a knight's move away from the enemy king to box it in, then bring your king up. Watch for stalemate: always leave the enemy king a safe square until you deliver mate.",
    keyMoves: ["Qa6","Qa5","Qb4","Kf1","Kf2","Ke2"],
    line: ["Qa6","Ke4","Qa5","Kd3","Qb4","Ke3","Kf1","Kd3","Kf2","Kc2","Ke2","Kc1"],
    expectedResult: "win",
    random: "kqk",
  },
  {
    id: "stalemate-trap",
    title: "King and queen: avoid stalemate",
    category: "Basic mates",
    fen: "8/8/8/8/4K3/6Q1/8/7k w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "The black king on h1 is already boxed in and has no legal move: any king move by you, or Qf2, is stalemate and a draw. Release the net with a queen move that leaves it one square (Qg4 leaves h2), bring your king up (Kf3), and mate with Qg2#.",
    keyMoves: ["Qg4","Kf3","Qg2#"],
    line: ["Qg4","Kh2","Kf3","Kh1","Qg2#"],
    expectedResult: "win",
  },
  {
    id: "kbb",
    title: "Two bishops against king",
    category: "Basic mates",
    fen: "8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 2,
    idea: "Two bishops on opposite colours work side by side on adjacent diagonals to herd the king to the edge and then a corner, with your king helping. The mate happens in a corner.",
    keyMoves: ["Bb2+","Bg2+","Bd5","Ba1","Be5"],
    line: ["Bb2+","Ke4","Bg2+","Ke3","Bd5","Kd3","Ba1","Ke3","Be5","Kd3"],
    expectedResult: "win",
    random: "kbbk",
  },
  {
    id: "kbnk",
    title: "Bishop and knight against king",
    category: "Basic mates",
    fen: "8/8/8/4k3/8/8/8/4KBN1 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 3,
    idea: "This mate is only possible in a corner of the bishop's colour, and it can take up to 33 moves. Drive the king to the edge with the king, bishop and knight together, then along the edge towards a corner your bishop controls.",
    keyMoves: ["Ne2","Bg2+","Kd2","Ke3","Nf4","Bd5"],
    line: ["Ne2","Ke4","Bg2+","Ke5","Kd2","Kf5","Ke3","Ke5","Nf4","Kf5","Bd5","Ke5"],
    expectedResult: "win",
    random: "kbnk",
  },
  {
    id: "kbnk-wrong",
    title: "Bishop and knight: the wrong corner",
    category: "Basic mates",
    fen: "7k/8/4K3/8/2B5/5N2/8/8 w - - 0 1",
    userColor: "white", goal: "win", difficulty: 3,
    idea: "Your bishop is a light-squared bishop, so the mate must come in a light-square corner, but the black king starts in the dark-square corner h8. Do not let it settle there: use your king, knight and bishop together to drive it out along the h-file (in the line it goes to h5 and h4, then g3).",
    keyMoves: ["Kf6","Nh4","Ng6","Ba2","Bg8","Ne5","Bd5","Nd3","Kg6"],
    line: ["Kf6","Kh7","Nh4","Kh6","Ng6","Kh7","Ba2","Kh6","Bg8","Kh5","Ne5","Kh4","Bd5","Kg3","Nd3","Kg4","Kg6","Kh4"],
    expectedResult: "win",
  },
];
