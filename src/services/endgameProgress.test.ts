import { describe, expect, it } from "vitest";
import { applyEndgameResult, betterResult, goalAchieved, parseEndgameProgress } from "./endgameProgress";
import { buildPlayPosition, endgameDoneCount, endgameStatus, endgameSummaryTitle, groupByCategory } from "../components/improve/EndgameSet";
import { ENDGAMES } from "../data/endgames";

describe("endgame progress", () => {
  it("counts attempts and keeps the best result", () => {
    let p = applyEndgameResult({}, "a", "lost", 1);
    p = applyEndgameResult(p, "a", "won", 2);
    p = applyEndgameResult(p, "a", "drew", 3);
    expect(p.a).toEqual({ attempts: 3, best: "won", last: 3 });
  });
  it("does not mutate the input", () => {
    const base = {};
    applyEndgameResult(base, "a", "won");
    expect(base).toEqual({});
  });
  it("orders results", () => {
    expect(betterResult("drew", "lost")).toBe("drew");
    expect(betterResult("lost", "drew")).toBe("drew");
  });
  it("goal achieved: win needs a win, draw accepts a draw or win", () => {
    expect(goalAchieved("win", "drew")).toBe(false);
    expect(goalAchieved("win", "won")).toBe(true);
    expect(goalAchieved("draw", "drew")).toBe(true);
    expect(goalAchieved("draw", "lost")).toBe(false);
    expect(goalAchieved("draw", undefined)).toBe(false);
  });
  it("parses defensively", () => {
    expect(parseEndgameProgress("nope")).toEqual({});
    expect(parseEndgameProgress("[1]")).toEqual({});
    expect(parseEndgameProgress(JSON.stringify({ a: { attempts: 2, best: "won", last: 5 }, b: { best: "x" } }))).toEqual({ a: { attempts: 2, best: "won", last: 5 } });
  });
});

describe("endgame UI helpers", () => {
  it("summary title counts achieved goals", () => {
    const win = ENDGAMES.find((e) => e.goal === "win")!;
    const p = applyEndgameResult({}, win.id, "won");
    expect(endgameDoneCount(p)).toBe(1);
    expect(endgameSummaryTitle(p)).toBe(`Must-know endgames (1/${ENDGAMES.length} done)`);
  });
  it("groups every position once", () => {
    expect(groupByCategory().flatMap((g) => g.items).length).toBe(ENDGAMES.length);
  });
  it("status hints at practising again", () => {
    expect(endgameStatus("win", undefined)).toBe("");
    expect(endgameStatus("win", { attempts: 2, best: "drew", last: 0 })).toMatch(/Practise again/);
    expect(endgameStatus("win", { attempts: 1, best: "won", last: 0 })).toBe("Goal achieved");
  });
  it("builds the play payload", () => {
    const e = ENDGAMES[0];
    expect(buildPlayPosition(e)).toEqual({ fen: e.fen, userColor: e.userColor, label: e.title, source: "endgame_set", returnTo: "endgames", endgameId: e.id });
    expect(buildPlayPosition(e, 1500).botElo).toBe(1500);
  });
});
