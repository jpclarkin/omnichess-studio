import { describe, expect, it } from "vitest";
import { COACH_PANEL_POSITION, COACH_ROOT_RESERVE, shouldCloseCoachOnKey } from "./coachLayout";

const base = { key: "Escape", defaultPrevented: false, dialogOpen: false };

describe("shouldCloseCoachOnKey", () => {
  it("closes on a plain Escape", () => {
    expect(shouldCloseCoachOnKey(base)).toBe(true);
  });
  it("ignores other keys", () => {
    expect(shouldCloseCoachOnKey({ ...base, key: "Enter" })).toBe(false);
  });
  it("does not close when already handled, composing, or a dialog is open", () => {
    expect(shouldCloseCoachOnKey({ ...base, defaultPrevented: true })).toBe(false);
    expect(shouldCloseCoachOnKey({ ...base, isComposing: true })).toBe(false);
    expect(shouldCloseCoachOnKey({ ...base, dialogOpen: true })).toBe(false);
  });
});

describe("layout classes", () => {
  it("docks the panel below the header and keeps the 24rem width and reserve", () => {
    expect(COACH_PANEL_POSITION).toContain("lg:top-[var(--app-header-h");
    expect(COACH_PANEL_POSITION).not.toContain("lg:top-0");
    expect(COACH_PANEL_POSITION).toContain("lg:w-[24rem]");
    expect(COACH_ROOT_RESERVE).toContain("min-[1400px]:pr-[24rem]");
    // The Review board sizes itself from the width the page has left, so the reserve also narrows --page-w.
    expect(COACH_ROOT_RESERVE).toContain("[--page-w:calc(100vw_-_24rem)]");
  });
});
