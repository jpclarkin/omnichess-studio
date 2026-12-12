import { describe, expect, it } from "vitest";
import { RESOURCES, RESOURCES_CHECKED_ON, resourcesFor } from "./resources";
import type { FocusId } from "../services/coachPlan";

const FOCUS_IDS: FocusId[] = ["hung_material", "missed_tactic", "mates", "opening", "endgame", "positional", "time_trouble", "conversion"];

describe("resources data", () => {
  it("has unique ids and a verification date", () => {
    const ids = RESOURCES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(RESOURCES_CHECKED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const r of RESOURCES) expect(r.checkedOn).toBe(RESOURCES_CHECKED_ON);
  });

  it("every link is https with no tracking params", () => {
    for (const r of RESOURCES) {
      if (!r.url) continue;
      const u = new URL(r.url);
      expect(u.protocol, r.id).toBe("https:");
      expect(u.search, r.id).not.toMatch(/utm_|fbclid|gclid|ref=|aff|tag=|pp=|si=|feature=/i);
    }
  });

  it("every resource has a title, source, note and focus area", () => {
    for (const r of RESOURCES) {
      expect(r.title.length, r.id).toBeGreaterThan(3);
      expect(r.source.length, r.id).toBeGreaterThan(2);
      expect(r.note.length, r.id).toBeGreaterThan(10);
      expect(r.focus.length, r.id).toBeGreaterThan(0);
      expect(["fetched", "search"]).toContain(r.verified);
    }
  });

  it("every focus area has at least 3 resources, a video and a non-video", () => {
    for (const f of FOCUS_IDS) {
      const list = resourcesFor(f);
      expect(list.length, f).toBeGreaterThanOrEqual(3);
      expect(list.some((r) => r.kind === "video"), f).toBe(true);
      expect(list.some((r) => r.kind !== "video"), f).toBe(true);
    }
  });

  it("resourcesFor filters and limits", () => {
    expect(resourcesFor("endgame", { kind: "video" }).every((r) => r.kind === "video")).toBe(true);
    expect(resourcesFor("endgame", { freeOnly: true }).every((r) => r.free)).toBe(true);
    expect(resourcesFor("endgame", { limit: 2 })).toHaveLength(2);
  });
});
