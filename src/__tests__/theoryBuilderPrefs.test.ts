import { describe, expect, it } from "vitest";
import { clearOpenTheoryBuilder, peekOpenTheoryBuilder, requestOpenTheoryBuilder } from "../services/theoryBuilderPrefs";
import { peekOpenRecorder, requestOpenRecorder } from "../services/lineRecorderPrefs";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe("theory builder open request", () => {
  it("peek never clears; only clear does; expires after 60 s", () => {
    const s = memory();
    expect(peekOpenTheoryBuilder(s)).toBe(false);
    requestOpenTheoryBuilder(s, 0);
    expect(peekOpenTheoryBuilder(s, 10)).toBe(true);
    expect(peekOpenTheoryBuilder(s, 20)).toBe(true);
    expect(peekOpenTheoryBuilder(s, 61_000)).toBe(false);
    clearOpenTheoryBuilder(s);
    expect(peekOpenTheoryBuilder(s, 30)).toBe(false);
  });
  it("the two requests do not interfere", () => {
    const s = memory();
    requestOpenTheoryBuilder(s);
    expect(peekOpenRecorder(s)).toBe(false);
    requestOpenRecorder(s);
    expect(peekOpenRecorder(s)).toBe(true);
  });
  it("never throws without storage", () => {
    requestOpenTheoryBuilder(null);
    expect(peekOpenTheoryBuilder(null)).toBe(false);
  });
});
