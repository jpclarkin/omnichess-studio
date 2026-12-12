import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { detectOpening, ecoTableReady } from "../data/openings";
import { openingLineForView } from "./openingLabel";

describe("openingLineForView", () => {
  it("uses the game's own history for a normal game", () => {
    const g = new Chess();
    g.move("e4"); g.move("e5");
    expect(openingLineForView(g)).toBe("e4 e5");
  });

  it("keeps the real line while an engine line is previewed", async () => {
    await ecoTableReady;
    const real = new Chess();
    real.move("e4"); real.move("e5"); real.move("Nf3");
    const preview = new Chess(real.fen());
    preview.move("Nc6");
    const line = openingLineForView(preview, real.history().join(" "));
    expect(line).toBe("e4 e5 Nf3");
    expect(detectOpening(line)?.name).toMatch(/King's Knight|Open Game/);
  });

  it("gives a FEN-started game no opening instead of A00", async () => {
    await ecoTableReady;
    const g = new Chess("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    const fenGame = new Chess("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2");
    fenGame.move("g4");
    expect(openingLineForView(fenGame)).toBe("");
    expect(detectOpening(openingLineForView(fenGame))).toBeNull();
    expect(openingLineForView(g)).toBe("");
  });
});
