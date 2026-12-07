import { describe, expect, it } from "vitest";
import { currentDrill, nextDrillId } from "../services/coachPlan";
import type { MistakeExample } from "../services/insights";

const d = (id: string) => ({ id }) as MistakeExample;

describe("drill selection", () => {
  const list = [d("a"), d("b"), d("c")];

  it("starts at the first drill", () => {
    expect(currentDrill(list, null)?.id).toBe("a");
    expect(currentDrill([], null)).toBeNull();
  });

  it("stays on the pinned drill when the list is re-sorted or grows (new analysis landing)", () => {
    expect(currentDrill([d("c"), d("a"), d("x"), d("b")], "b")?.id).toBe("b");
  });

  it("falls back to the first drill if the pinned one disappeared", () => {
    expect(currentDrill([d("x"), d("y")], "b")?.id).toBe("x");
  });

  it("advances only relative to the current drill and wraps", () => {
    expect(nextDrillId(list, "a")).toBe("b");
    expect(nextDrillId(list, "c")).toBe("a");
    expect(nextDrillId(list, "gone")).toBe("a");
    expect(nextDrillId([], "a")).toBeNull();
  });
});
