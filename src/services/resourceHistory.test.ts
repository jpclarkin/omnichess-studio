import { describe, expect, it } from "vitest";
import { parseHistory, priorPicks, recordPick, recordedPick, RESOURCE_HISTORY_CAP, type ResourceHistoryEntry } from "./resourceHistory";
import { pickResource } from "./coachPlan";
import { resourcesFor } from "../data/resources";

const e = (week: string, focus: string, resourceId: string): ResourceHistoryEntry => ({ week, focus, resourceId });

describe("parseHistory", () => {
  it("returns [] for null, junk and non-arrays", () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory("")).toEqual([]);
    expect(parseHistory("{not json")).toEqual([]);
    expect(parseHistory('{"a":1}')).toEqual([]);
  });
  it("drops malformed entries and duplicate week+focus", () => {
    const raw = JSON.stringify([e("2026-12-07", "mates", "a"), null, 5, { week: 1 }, e("2026-12-07", "mates", "b"), { week: "w", focus: "f", resourceId: "" }]);
    expect(parseHistory(raw)).toEqual([e("2026-12-07", "mates", "a")]);
  });
  it("caps to the newest entries", () => {
    const many = Array.from({ length: 100 }, (_, i) => e(`2026-01-${String(i).padStart(3, "0")}`, "mates", `r${i}`));
    const out = parseHistory(JSON.stringify(many));
    expect(out).toHaveLength(RESOURCE_HISTORY_CAP);
    expect(out[out.length - 1].resourceId).toBe("r99");
  });
});

describe("recordPick / priorPicks", () => {
  it("the first pick for a week+focus sticks", () => {
    const h1 = recordPick([], "w1", "mates", "a");
    const h2 = recordPick(h1, "w1", "mates", "b");
    expect(recordedPick(h2, "w1", "mates")).toBe("a");
    expect(h2).toHaveLength(1);
  });
  it("recordPick keeps at most the cap", () => {
    let h: ResourceHistoryEntry[] = [];
    for (let i = 0; i < RESOURCE_HISTORY_CAP + 5; i++) h = recordPick(h, `w${String(i).padStart(3, "0")}`, "mates", `r${i}`);
    expect(h).toHaveLength(RESOURCE_HISTORY_CAP);
  });
  it("priorPicks is oldest-first, limited to earlier weeks, one focus and the window", () => {
    const h = [e("w1", "mates", "a"), e("w2", "mates", "b"), e("w2", "endgame", "x"), e("w3", "mates", "c"), e("w9", "mates", "future")];
    expect(priorPicks(h, "w3", "mates")).toEqual(["a", "b"]);
    expect(priorPicks(h, "w9", "mates", 2)).toEqual(["b", "c"]);
  });
});

describe("pickResource rotation", () => {
  const focus = "mates" as const;
  const pool = resourcesFor(focus, { freeOnly: true }).filter((r) => (r.kind === "video" || r.kind === "article") && r.url);

  it("avoids ids picked in the last 6 weeks while the pool allows", () => {
    expect(pool.length).toBeGreaterThan(6);
    let h: ResourceHistoryEntry[] = [];
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      const week = `2026-0${i + 1}-01`;
      const r = pickResource(focus, week, new Set(), h)!;
      expect(seen).not.toContain(r.id);
      seen.push(r.id);
      h = recordPick(h, week, focus, r.id);
    }
  });
  it("when every item was used recently, picks the least recently used", () => {
    const h = pool.map((r, i) => e(`2026-01-${String(i + 1).padStart(2, "0")}`, focus, r.id));
    const r = pickResource(focus, "2026-06-01", new Set(), h.slice(-pool.length))!;
    expect(r.id).toBe(pool[0].id);
  });
  it("is stable within a week once recorded, even if history later grows", () => {
    const first = pickResource(focus, "2026-12-07", new Set(), [])!;
    const h = recordPick([], "2026-12-07", focus, first.id);
    expect(pickResource(focus, "2026-12-07", new Set(), h)!.id).toBe(first.id);
    const h2 = [e("2026-11-30", focus, pool[0].id), ...h];
    expect(pickResource(focus, "2026-12-07", new Set(), h2)!.id).toBe(first.id);
  });
  it("is deterministic without history", () => {
    expect(pickResource(focus, "2026-12-07")!.id).toBe(pickResource(focus, "2026-12-07")!.id);
  });
});
