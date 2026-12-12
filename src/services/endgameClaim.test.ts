import { describe, expect, it } from "vitest";
import { claimOffer, materialSignature, userCategory, type ClaimInput } from "./endgameClaim";

const START = "8/8/5k2/8/P7/8/8/7K w - - 0 1";
const base: ClaimInput = { goal: "win", user: "w", startFen: START, fen: START, userMoves: 1, gameOver: false, tablebase: { category: "win", dtm: 25 } };

describe("claimOffer: win", () => {
  it("is not offered on an unchanged position, however winning", () => {
    expect(claimOffer(base)).toBeNull();
  });
  it("is offered once the pawn has queened (material changed)", () => {
    expect(claimOffer({ ...base, fen: "Q7/8/8/8/8/2k5/8/7K b - - 0 1", tablebase: { category: "loss", dtm: -20 } })).toBe("win");
  });
  it("is offered when mate is near", () => {
    expect(claimOffer({ ...base, tablebase: { category: "win", dtm: 9 } })).toBe("win");
    expect(claimOffer({ ...base, tablebase: { category: "win", dtm: 13 } })).toBeNull();
  });
  it("needs a user move, a tablebase answer, a won position and a running game", () => {
    const q = { ...base, fen: "Q7/8/8/8/8/2k5/8/7K b - - 0 1", tablebase: { category: "loss", dtm: -20 } };
    expect(claimOffer({ ...q, userMoves: 0 })).toBeNull();
    expect(claimOffer({ ...q, tablebase: null })).toBeNull();
    expect(claimOffer({ ...q, tablebase: { category: "draw", dtm: 0 } })).toBeNull();
    expect(claimOffer({ ...q, tablebase: { category: "cursed-win", dtm: null } })).toBeNull();
    expect(claimOffer({ ...q, gameOver: true })).toBeNull();
  });
  it("is not offered when the position is lost for the user", () => {
    expect(claimOffer({ ...base, fen: "Q7/8/8/8/8/2k5/8/7K w - - 0 1", tablebase: { category: "loss", dtm: -4 } })).toBeNull();
  });
});

describe("claimOffer: draw", () => {
  const draw: ClaimInput = { goal: "draw", user: "b", startFen: "8/8/3k4/8/P7/8/8/7K b - - 0 1", fen: "8/8/8/8/8/8/8/k5K1 b - - 0 20", userMoves: 12, gameOver: false, tablebase: { category: "draw", dtm: 0 } };
  it("needs a dead position and 10 moves", () => {
    expect(claimOffer(draw)).toBe("draw");
    expect(claimOffer({ ...draw, userMoves: 9 })).toBeNull();
    expect(claimOffer({ ...draw, fen: "8/8/8/8/8/1b6/P7/k5KR b - - 0 20" })).toBeNull();
  });
  it("is not offered when the tablebase says it is not a draw", () => {
    expect(claimOffer({ ...draw, tablebase: { category: "win", dtm: 3 } })).toBeNull();
  });
});

describe("helpers", () => {
  it("userCategory flips for the side not to move", () => {
    expect(userCategory("8/8/8/8/8/8/8/k5K1 w - - 0 1", "w", "win")).toBe("win");
    expect(userCategory("8/8/8/8/8/8/8/k5K1 b - - 0 1", "w", "win")).toBe("loss");
    expect(userCategory("8/8/8/8/8/8/8/k5K1 b - - 0 1", "w", "draw")).toBe("draw");
  });
  it("materialSignature ignores placement", () => {
    expect(materialSignature("8/8/8/8/8/8/8/k5K1 w - - 0 1")).toBe(materialSignature("k7/8/8/8/8/8/8/6K1 b - - 0 1"));
  });
});
