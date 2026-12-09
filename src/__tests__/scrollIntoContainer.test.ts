import { describe, it, expect } from "vitest";
import { scrollTopToReveal } from "../services/scrollIntoContainer";

describe("scrollTopToReveal", () => {
  it("does nothing when the child is fully visible", () => {
    expect(scrollTopToReveal(100, 300, 150, 180, 40)).toBe(40);
  });
  it("scrolls up when the child is above the container", () => {
    expect(scrollTopToReveal(100, 300, 80, 110, 40)).toBe(20);
  });
  it("scrolls down when the child is below the container", () => {
    expect(scrollTopToReveal(100, 300, 290, 320, 40)).toBe(60);
  });
  it("keeps the top of an oversized child visible", () => {
    expect(scrollTopToReveal(100, 300, 120, 500, 0)).toBe(20);
  });
});
