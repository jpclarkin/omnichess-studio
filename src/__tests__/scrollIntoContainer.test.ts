import { describe, it, expect } from "vitest";
import { scrollLeftToReveal, scrollTopToReveal } from "../services/scrollIntoContainer";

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

describe("scrollLeftToReveal", () => {
  it("leaves scroll alone when the child is fully visible", () => {
    expect(scrollLeftToReveal(0, 300, 50, 150, 40, 0)).toBe(40);
  });
  it("scrolls right to reveal a child cut off at the right edge", () => {
    expect(scrollLeftToReveal(0, 300, 250, 400, 0, 0)).toBe(100);
  });
  it("scrolls left to reveal a child cut off at the left edge", () => {
    expect(scrollLeftToReveal(0, 300, -60, 40, 200, 0)).toBe(140);
  });
  it("adds padding on the revealed side", () => {
    expect(scrollLeftToReveal(0, 300, 250, 400, 0, 24)).toBe(124);
    expect(scrollLeftToReveal(0, 300, 10, 100, 100, 24)).toBe(86);
  });
  it("never goes below zero", () => {
    expect(scrollLeftToReveal(0, 300, -10, 80, 5, 24)).toBe(0);
  });
  it("aligns a too-wide child to the left edge", () => {
    expect(scrollLeftToReveal(0, 300, 100, 600, 0, 0)).toBe(100);
  });
});
