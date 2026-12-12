import { describe, expect, it } from "vitest";
import { ageLabel, resourceFooter, RESOURCES, RESOURCES_CHECKED_ON, resourcesFor } from "./resources";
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

  it("every focus area has a deep free pool: 6+ free items, 2+ videos, 2+ non-videos", () => {
    for (const f of FOCUS_IDS) {
      const free = resourcesFor(f, { freeOnly: true });
      expect(free.length, f).toBeGreaterThanOrEqual(6);
      expect(free.filter((r) => r.kind === "video").length, f).toBeGreaterThanOrEqual(2);
      expect(free.filter((r) => r.kind !== "video").length, f).toBeGreaterThanOrEqual(2);
      const pickable = free.filter((r) => (r.kind === "video" || r.kind === "article") && r.url);
      expect(pickable.length, f).toBeGreaterThanOrEqual(6);
    }
  });

  it("free flag matches kind: books are never free, every other item has a url", () => {
    for (const r of RESOURCES) {
      if (r.kind === "book") expect(r.free, r.id).toBe(false);
      else {
        expect(r.free, r.id).toBe(true);
        expect(r.url, r.id).toBeTruthy();
      }
    }
  });

  it("resourcesFor filters and limits", () => {
    expect(resourcesFor("endgame", { kind: "video" }).every((r) => r.kind === "video")).toBe(true);
    expect(resourcesFor("endgame", { freeOnly: true }).every((r) => r.free)).toBe(true);
    expect(resourcesFor("endgame", { limit: 2 })).toHaveLength(2);
  });
});

describe("ageLabel", () => {
  const at = (iso: string) => new Date(`${iso}T12:00:00`);
  it("reads this month, 1 month and plural months", () => {
    expect(ageLabel("2026-12-11", at("2026-12-20")).text).toBe("Links checked this month");
    expect(ageLabel("2026-12-11", at("2027-01-15")).text).toBe("Links checked 1 month ago");
    expect(ageLabel("2026-12-11", at("2027-02-15")).text).toBe("Links checked 2 months ago");
  });
  it("counts whole months (not yet reached the day of month)", () => {
    expect(ageLabel("2026-12-11", at("2027-01-10")).months).toBe(0);
  });
  it("is gentle until 3 months, then flags staleness", () => {
    const fresh = ageLabel("2026-12-11", at("2027-02-20"));
    expect(fresh.stale).toBe(false);
    expect(fresh.hint).toBeUndefined();
    const old = ageLabel("2026-12-11", at("2027-05-01"));
    expect(old.stale).toBe(true);
    expect(old.text).toBe("Links checked 4 months ago");
    expect(old.hint).toMatch(/older than 3 months/);
  });
  it("handles bad and future dates", () => {
    expect(ageLabel("nonsense", at("2027-05-01")).stale).toBe(false);
    expect(ageLabel("2030-01-01", at("2027-05-01")).months).toBe(0);
  });
});

describe("resourceFooter", () => {
  const at = (d: string) => new Date(`${d}T12:00:00`);
  it("says the check date once", () => {
    const t = resourceFooter("2026-12-11", at("2026-12-20"));
    expect(t).toBe("Links checked on 2026-12-11 (this month); sites change, so tell me if one is broken.");
    expect(t.match(/checked/g)).toHaveLength(1);
  });
  it("adds the stale hint for old links", () => {
    expect(resourceFooter("2026-12-11", at("2027-05-01"))).toContain("older than 3 months");
  });
});
