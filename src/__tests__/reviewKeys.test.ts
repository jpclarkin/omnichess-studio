import { describe, expect, it } from "vitest";
import { reviewKeyStep } from "../services/reviewKeys";

const ev = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  target: { tagName: "BODY" },
  ...over,
});

describe("reviewKeyStep", () => {
  it("handles plain left/right arrows", () => {
    expect(reviewKeyStep(ev("ArrowLeft"))).toBe(-1);
    expect(reviewKeyStep(ev("ArrowRight"))).toBe(1);
  });

  it("ignores other keys", () => {
    expect(reviewKeyStep(ev("ArrowUp"))).toBeNull();
    expect(reviewKeyStep(ev("a"))).toBeNull();
  });

  it("ignores modifier combinations", () => {
    expect(reviewKeyStep(ev("ArrowLeft", { ctrlKey: true }))).toBeNull();
    expect(reviewKeyStep(ev("ArrowRight", { metaKey: true }))).toBeNull();
    expect(reviewKeyStep(ev("ArrowRight", { altKey: true }))).toBeNull();
  });

  it("ignores editable targets", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
      expect(reviewKeyStep(ev("ArrowLeft", { target: { tagName } }))).toBeNull();
    }
    expect(reviewKeyStep(ev("ArrowLeft", { target: { tagName: "DIV", isContentEditable: true } }))).toBeNull();
  });

  it("still handles buttons and a null target", () => {
    expect(reviewKeyStep(ev("ArrowLeft", { target: { tagName: "BUTTON" } }))).toBe(-1);
    expect(reviewKeyStep(ev("ArrowRight", { target: null }))).toBe(1);
  });
});
