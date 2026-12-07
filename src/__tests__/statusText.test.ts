import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { statusLine, statusText } from "../services/statusText";

const at = (sans: string[]) => {
  const g = new Chess();
  for (const s of sans) g.move(s);
  return g;
};

describe("statusText", () => {
  it("follows the position's ply, not the game length", () => {
    expect(statusLine(new Chess())).toBe("White to move, Move 1");
    expect(statusLine(at(["e4"]))).toBe("Black to move, Move 1");
    expect(statusLine(at(["e4", "e5", "Nf3", "Nc6"]))).toBe("White to move, Move 3");
    expect(statusLine(at(["e4", "e5", "Nf3"]))).toBe("Black to move, Move 2");
  });

  it("reports check", () => {
    const g = at(["e4", "f6", "Qh5+"]);
    expect(statusText(g).checkText).toBe(" — In Check");
    expect(statusLine(g)).toBe("Black to move — In Check, Move 2");
  });

  it("reports checkmate", () => {
    const g = at(["f3", "e5", "g4", "Qh4#"]);
    expect(statusText(g).turnText).toBe("Checkmate — Black wins");
    expect(statusText(g).checkText).toBe("");
  });

  it("reports stalemate and other draws", () => {
    const stale = new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
    expect(statusText(stale).turnText).toBe("Stalemate — draw");
    const kk = new Chess("8/8/4k3/8/8/4K3/8/8 w - - 0 1");
    expect(statusText(kk).turnText).toBe("Draw");
  });
});
