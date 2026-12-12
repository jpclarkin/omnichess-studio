import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BotResultsCard } from "./BotResultsCard";
import { buildLocalGameRecord } from "../../services/localGames";

const g = (i: number, resultText: string) => buildLocalGameRecord({
  startedAt: 1e12 + i, endedAt: 1e12 + i + 1, playerColor: "w", resultText, sans: ["e4", "e5", "Nf3", "Nc6", "Bb5"],
  botName: "Stockfish", botStrength: "Engine Elo 1700", botId: "sf-elo-1700", botElo: 1700, timeCategory: "blitz", minutes: 5, increment: 0, openingName: null,
});

describe("BotResultsCard", () => {
  it("renders nothing without local games", () => {
    expect(renderToStaticMarkup(<BotResultsCard games={[]} />)).toBe("");
  });
  it("lists each level with W-D-L, score and the plain line", () => {
    const games = [1, 2, 3, 4, 5].map((i) => g(i, "Checkmate. White wins.")).concat(g(6, "Draw by repetition."));
    const html = renderToStaticMarkup(<BotResultsCard games={games} />);
    expect(html).toContain("How you score against the bots");
    expect(html).toContain("Engine Elo 1700");
    expect(html).toContain("5-1-0");
    expect(html).toContain("5.5/6");
    expect(html).toContain("about 1950 on the engine scale");
  });
});
