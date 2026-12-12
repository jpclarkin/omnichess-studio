import { describe, expect, it } from "vitest";
import { applyEndgameResult, betterResult, goalAchieved, parseEndgameProgress } from "./endgameProgress";
import { buildPlayPosition, endgameDoneCount, endgameStatus, endgameSummaryTitle, groupByCategory, parseOpenFlag, parseVariantSeeds, shownKeyMoves } from "./endgameSetView";
import { makeVariant, symmetryVariants } from "./endgameVariants";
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
    const p = buildPlayPosition(e, undefined, 1);
    expect(p).toMatchObject({ source: "endgame_set", returnTo: "endgames", endgameId: e.id });
    expect(p.label.startsWith(e.title)).toBe(true);
    expect(buildPlayPosition(e, 1500, 1).botElo).toBe(1500);
  });
  it("keeps the parent id for every variant and names the variant in the label", () => {
    const e = ENDGAMES.find((x) => x.id === "lucena")!;
    const labels = new Set<string>();
    for (let seed = 1; seed < 60; seed++) {
      const p = buildPlayPosition(e, undefined, seed);
      expect(p.endgameId).toBe("lucena");
      labels.add(p.label);
    }
    expect(labels.size).toBeGreaterThan(1);
  });
  it("shows transformed key moves for a variant and a note for a random placement", () => {
    const e = ENDGAMES.find((x) => x.id === "sq-win")!;
    expect(shownKeyMoves(e, null).moves).toEqual(e.keyMoves);
    const mirrored = symmetryVariants(e).find((v) => v.kind === "mirrored")!;
    expect(shownKeyMoves(e, mirrored).moves).toEqual(["h5", "h6", "h7", "h8=Q"]);
    const random = ENDGAMES.find((x) => x.random)!;
    const v = makeVariant(random, 3);
    expect(shownKeyMoves(random, v).moves).toEqual([]);
    expect(shownKeyMoves(random, v).note).toMatch(/random/i);
  });
  it("parses the session card state defensively", () => {
    expect(parseOpenFlag("1")).toBe(true);
    expect(parseOpenFlag("0")).toBe(false);
    expect(parseOpenFlag(null)).toBeNull();
    expect(parseVariantSeeds('{"a":5,"b":"x"}')).toEqual({ a: 5 });
    expect(parseVariantSeeds("nope")).toEqual({});
  });
});
