import { describe, it, expect } from "vitest";
import { parseLastTab } from "../services/lastTab";
import { accountsRequest } from "../services/accountsRequest";
import { accountNotFoundMessage, isAccountNotFoundMessage } from "../services/platforms";

describe("parseLastTab", () => {
  it("restores safe tabs", () => {
    for (const t of ["training", "puzzles", "openings", "pass-play"]) expect(parseLastTab(t)).toBe(t);
  });
  it("falls back to Play for review, unknown, or missing values", () => {
    for (const t of ["analysis", "bogus", "", null, undefined]) expect(parseLastTab(t)).toBe("vs-computer");
  });
});

describe("accountsRequest", () => {
  it("is remembered until consumed once, and notifies subscribers", () => {
    let n = 0;
    const off = accountsRequest.subscribe(() => n++);
    expect(accountsRequest.consume()).toBe(false);
    accountsRequest.request();
    expect(n).toBe(1);
    expect(accountsRequest.consume()).toBe(true);
    expect(accountsRequest.consume()).toBe(false);
    off();
  });
});

describe("account not found message", () => {
  it("is actionable and recognizable, and network errors are not mistaken for it", () => {
    const m = accountNotFoundMessage("Lichess", " jc961 ");
    expect(m).toContain('"jc961"');
    expect(m).toMatch(/spelling.*renamed/);
    expect(isAccountNotFoundMessage(m)).toBe(true);
    expect(isAccountNotFoundMessage("Couldn't reach Lichess. Check your connection and try again.")).toBe(false);
    expect(isAccountNotFoundMessage("Lichess rate limit hit; try again in a minute.")).toBe(false);
  });
});
