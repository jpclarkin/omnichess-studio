import { describe, it, expect } from "vitest";
import { terminationText, storedGameBanner, reviewSideLabel, formatPlayer, storedResultLine, gameResultLabel } from "./gameLabels";

describe("terminationText", () => {
  it("maps Chess.com and Lichess values", () => {
    expect(terminationText("timeout", "win")).toBe("won on time");
    expect(terminationText("outoftime", "loss")).toBe("lost on time");
    expect(terminationText("resigned", "win")).toBe("won by resignation");
    expect(terminationText("resign", "loss")).toBe("lost by resignation");
    expect(terminationText("checkmated", "loss")).toBe("lost by checkmate");
    expect(terminationText("mate", "win")).toBe("won by checkmate");
    expect(terminationText("abandoned", "win")).toBe("won by abandonment");
    expect(terminationText("agreed", "draw")).toBe("drawn by agreement");
    expect(terminationText("repetition", "draw")).toBe("drawn by repetition");
    expect(terminationText("stalemate", "draw")).toBe("drawn by stalemate");
    expect(terminationText("insufficient", "draw")).toBe("drawn by insufficient material");
    expect(terminationText("50move", "draw")).toBe("drawn by the 50-move rule");
    expect(terminationText("timevsinsufficient", "draw")).toMatch(/time ran out/);
  });
  it("never leaks raw codes for known values and degrades for unknown", () => {
    expect(terminationText("", "win")).toBe("won");
    expect(terminationText("weird_thing", "loss")).toBe("lost (weird thing)");
  });
});

describe("storedGameBanner", () => {
  it("uses usernames, ratings and readable result", () => {
    const text = storedGameBanner({
      white: { name: "danielmm123", rating: 1500 },
      black: { name: "jc961", rating: null },
      outcome: "loss",
      termination: "outoftime",
    });
    expect(text).toBe("danielmm123 (1500) vs jc961 • You lost on time");
    expect(formatPlayer({ name: "a", rating: 0 })).toBe("a");
  });
});

describe("reviewSideLabel", () => {
  const players = { w: { name: "danielmm123", rating: 1500 }, b: { name: "jc961", rating: 1400 } };
  it("uses stored players", () => {
    expect(reviewSideLabel("b", { players, engine: null, playerColor: "b" })).toEqual({ name: "jc961", sub: "Black • 1400" });
  });
  it("labels the engine as Stockfish", () => {
    expect(reviewSideLabel("b", { players: null, engine: { level: "Club" }, playerColor: "w" })).toEqual({ name: "Stockfish", sub: "Club" });
    expect(reviewSideLabel("w", { players: null, engine: { level: "Club" }, playerColor: "w" }).name).toBe("You");
  });
});

describe("storedResultLine", () => {
  it("phrases wins, losses, draws and aborts", () => {
    expect(storedResultLine({ outcome: "win", termination: "timeout" })).toBe("You won on time");
    expect(storedResultLine({ outcome: "loss", termination: "resigned" })).toBe("You lost by resignation");
    expect(storedResultLine({ outcome: "draw", termination: "repetition" })).toBe("Game drawn by repetition");
    expect(storedResultLine({ outcome: "draw", termination: "aborted" })).toBe("Game aborted");
  });
});

describe("gameResultLabel", () => {
  it("reads naturally for the Games table", () => {
    expect(gameResultLabel({ outcome: "loss", termination: "outoftime" })).toBe("Lost on time");
    expect(gameResultLabel({ outcome: "win", termination: "resign" })).toBe("Won by resignation");
    expect(gameResultLabel({ outcome: "win", termination: "mate" })).toBe("Won by checkmate");
    expect(gameResultLabel({ outcome: "draw", termination: "stalemate" })).toBe("Drawn by stalemate");
    expect(gameResultLabel({ outcome: "draw", termination: "repetition" })).toBe("Drawn by repetition");
    expect(gameResultLabel({ outcome: "draw", termination: "agreed" })).toBe("Drawn by agreement");
    expect(gameResultLabel({ outcome: "draw", termination: "insufficient" })).toBe("Drawn by insufficient material");
    expect(gameResultLabel({ outcome: "draw", termination: "timevsinsufficient" })).toBe("Drawn (time ran out, insufficient material)");
    expect(gameResultLabel({ outcome: "draw", termination: "timevalue" })).toBe("Drawn (time ran out, insufficient material)");
    expect(gameResultLabel({ outcome: "draw", termination: "50move" })).toBe("Drawn by the 50-move rule");
  });
});
