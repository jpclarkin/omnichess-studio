import { describe, expect, it } from "vitest";
import { axisTicks } from "./chartAxis";

describe("axisTicks", () => {
  it("labels the top, middle and bottom of the range", () => {
    expect(axisTicks(1100, 1300)).toEqual({ top: 1300, mid: 1200, bottom: 1100 });
  });
  it("rounds to whole ratings", () => {
    expect(axisTicks(1101.4, 1298.6)).toEqual({ top: 1299, mid: 1200, bottom: 1101 });
  });
});
