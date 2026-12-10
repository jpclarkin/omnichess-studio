import { describe, expect, it } from "vitest";
import { deletionSummary, groupByAccount, ownName } from "../services/accountGames";
import type { GameRecord, Platform } from "../services/gameTypes";

function game(id: string, platform: Platform, me: string, color: "w" | "b", endTime: number, analyzed = false): GameRecord {
  const mine = { name: me, rating: 1500 };
  const theirs = { name: "opponent", rating: 1500 };
  return {
    id, platform, url: "", endTime, timeClass: "blitz", initialSeconds: 300, rated: true,
    white: color === "w" ? mine : theirs, black: color === "w" ? theirs : mine, playerColor: color,
    outcome: "win", termination: "resigned", eco: null, openingName: null, pgn: "1. e4 e5",
    analysis: analyzed ? ({} as never) : null,
  };
}

const none = { chesscomUsername: "", lichessUsername: "" };

describe("ownName", () => {
  it("is the name on the user's own side", () => {
    expect(ownName(game("a", "lichess", "Me", "b", 1))).toBe("Me");
    expect(ownName(game("a", "lichess", "Me", "w", 1))).toBe("Me");
  });
});

describe("groupByAccount", () => {
  it("groups by platform and username, ignoring case, and counts analyzed games and the date range", () => {
    const groups = groupByAccount(
      [game("lichess:1", "lichess", "OldName", "w", 100, true), game("lichess:2", "lichess", "oldname", "b", 300), game("chess.com:1", "chess.com", "OldName", "w", 200)],
      none
    );
    expect(groups).toHaveLength(2);
    const li = groups.find((g) => g.platform === "lichess")!;
    expect(li).toMatchObject({ count: 2, analyzed: 1, firstEndTime: 100, lastEndTime: 300 });
    expect(li.ids.sort()).toEqual(["lichess:1", "lichess:2"]);
  });

  it("never mixes the same name on two platforms", () => {
    const groups = groupByAccount([game("a", "lichess", "sam", "w", 1), game("b", "chess.com", "sam", "w", 2)], none);
    expect(groups.map((g) => g.platform).sort()).toEqual(["chess.com", "lichess"]);
  });

  it("leaves out local games and games with no name", () => {
    expect(groupByAccount([game("l", "local", "me", "w", 1), game("x", "lichess", "  ", "w", 2)], none)).toEqual([]);
  });

  it("marks only the accounts still set up for syncing", () => {
    const groups = groupByAccount([game("a", "lichess", "Current", "w", 5), game("b", "lichess", "Old", "w", 9), game("c", "chess.com", "Current", "w", 1)], {
      chesscomUsername: "",
      lichessUsername: "current",
    });
    expect(groups.find((g) => g.username === "Current" && g.platform === "lichess")?.syncing).toBe(true);
    expect(groups.find((g) => g.username === "Old")?.syncing).toBe(false);
    expect(groups.find((g) => g.platform === "chess.com")?.syncing).toBe(false);
  });

  it("lists the most recently active account first and uses the most common spelling", () => {
    const groups = groupByAccount(
      [game("a", "lichess", "Zed", "w", 10), game("b", "lichess", "Amy", "w", 20), game("c", "lichess", "amy", "w", 21), game("d", "lichess", "Amy", "w", 22)],
      none
    );
    expect(groups.map((g) => g.username)).toEqual(["Amy", "Zed"]);
  });
});

describe("deletionSummary", () => {
  it("states the count, where it is removed from, and that the sites are untouched", () => {
    const lines = deletionSummary({ count: 1, analyzed: 0 }, false);
    expect(lines[0]).toBe("This permanently removes 1 game from this browser.");
    expect(lines.at(-1)).toBe("Nothing is deleted on Chess.com or Lichess.");
  });

  it("mentions the cloud copy and the lost analysis", () => {
    const lines = deletionSummary({ count: 12, analyzed: 5 }, true);
    expect(lines[0]).toContain("12 games");
    expect(lines[0]).toContain("cloud copy");
    expect(lines[1]).toContain("5 have been analyzed");
  });
});
