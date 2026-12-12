import { describe, expect, it } from "vitest";
import { coachPlacement, parseReviewTab, reviewTabKeyTarget } from "../components/coachLayout";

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
