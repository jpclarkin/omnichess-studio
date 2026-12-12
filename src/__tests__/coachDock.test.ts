import { describe, expect, it } from "vitest";
import { coachPlacement, openAfterTabChange, parseReviewTab, resolveCoachView, reviewTabKeyTarget } from "../components/coachLayout";

describe("coachPlacement", () => {
  it("uses the tab in Game Review between 1024 and 1399px", () => {
    expect(coachPlacement(1024, "analysis")).toBe("tab");
    expect(coachPlacement(1200, "analysis")).toBe("tab");
    expect(coachPlacement(1399, "analysis")).toBe("tab");
  });
  it("keeps the sheet below 1024 and the docked drawer from 1400", () => {
    expect(coachPlacement(1023, "analysis")).toBe("drawer");
    expect(coachPlacement(1400, "analysis")).toBe("drawer");
    expect(coachPlacement(390, "analysis")).toBe("drawer");
  });
  it("uses the drawer outside Game Review", () => {
    expect(coachPlacement(1200, "vs-computer")).toBe("drawer");
    expect(coachPlacement(1200, "pass-play")).toBe("drawer");
  });
});

describe("reviewTabKeyTarget", () => {
  it("moves between the two tabs with arrows, wrapping", () => {
    expect(reviewTabKeyTarget("ArrowRight", "engine")).toBe("coach");
    expect(reviewTabKeyTarget("ArrowRight", "coach")).toBe("engine");
    expect(reviewTabKeyTarget("ArrowLeft", "engine")).toBe("coach");
    expect(reviewTabKeyTarget("ArrowLeft", "coach")).toBe("engine");
  });
  it("supports Home/End and ignores other keys", () => {
    expect(reviewTabKeyTarget("Home", "coach")).toBe("engine");
    expect(reviewTabKeyTarget("End", "engine")).toBe("coach");
    expect(reviewTabKeyTarget("a", "engine")).toBeNull();
    expect(reviewTabKeyTarget("Enter", "engine")).toBeNull();
  });
});

describe("parseReviewTab", () => {
  it("accepts only 'coach' and falls back to engine", () => {
    expect(parseReviewTab("coach")).toBe("coach");
    expect(parseReviewTab("engine")).toBe("engine");
    expect(parseReviewTab(null)).toBe("engine");
    expect(parseReviewTab("Coach")).toBe("engine");
    expect(parseReviewTab({})).toBe("engine");
  });
});

describe("single coach-open flag across placements", () => {
  const W = [900, 1023, 1024, 1280, 1399, 1400, 1470];
  it("keeps open across every width change in Review", () => {
    for (const a of W) for (const b of W) {
      expect(resolveCoachView(a, "analysis", true).open).toBe(true);
      expect(resolveCoachView(b, "analysis", false).open).toBe(false);
    }
  });
  it("placement: tab only at 1024-1399 in Review", () => {
    expect(resolveCoachView(1023, "analysis", true).placement).toBe("drawer");
    expect(resolveCoachView(1024, "analysis", true).placement).toBe("tab");
    expect(resolveCoachView(1399, "analysis", true).placement).toBe("tab");
    expect(resolveCoachView(1400, "analysis", true).placement).toBe("drawer");
    expect(resolveCoachView(1280, "vs-computer", true).placement).toBe("drawer");
  });
  it("open drawer at 1400 narrows to an active Coach tab; Engine tab means closed", () => {
    expect(resolveCoachView(1280, "analysis", true).tab).toBe("coach");
    expect(resolveCoachView(1280, "analysis", false).tab).toBe("engine");
    expect(resolveCoachView(1470, "analysis", false).open).toBe(false);
  });
  it("tab changes set the open flag", () => {
    expect(openAfterTabChange("coach")).toBe(true);
    expect(openAfterTabChange("engine")).toBe(false);
  });
});
