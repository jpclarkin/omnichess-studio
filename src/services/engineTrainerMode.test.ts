import { beforeEach, describe, expect, it } from "vitest";
import { loadTrainerMode, parseTrainerMode, saveTrainerMode, TRAINER_MODE_KEY } from "./engineTrainerMode";

function fakeStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
}

describe("engine trainer sub-mode", () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: unknown }).localStorage = fakeStorage();
  });
  it("defaults to match and ignores junk", () => {
    expect(parseTrainerMode(null)).toBe("match");
    expect(parseTrainerMode("nope")).toBe("match");
    expect(parseTrainerMode("eval")).toBe("eval");
  });
  it("persists the choice", () => {
    expect(loadTrainerMode()).toBe("match");
    saveTrainerMode("eval");
    expect(localStorage.getItem(TRAINER_MODE_KEY)).toBe("eval");
    expect(loadTrainerMode()).toBe("eval");
  });
});
