import { describe, expect, it } from "vitest";
import { consumeOpenTheoryBuilder, peekOpenTheoryBuilder, requestOpenTheoryBuilder } from "../services/theoryBuilderPrefs";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe("theory builder one-shot flag", () => {
  it("peek does not clear, consume does, once", () => {
    const s = memory();
    expect(consumeOpenTheoryBuilder(s)).toBe(false);
    requestOpenTheoryBuilder(s);
    expect(peekOpenTheoryBuilder(s)).toBe(true);
    expect(peekOpenTheoryBuilder(s)).toBe(true);
    expect(consumeOpenTheoryBuilder(s)).toBe(true);
    expect(consumeOpenTheoryBuilder(s)).toBe(false);
  });
  it("never throws without storage", () => {
    requestOpenTheoryBuilder(null);
    expect(peekOpenTheoryBuilder(null)).toBe(false);
    expect(consumeOpenTheoryBuilder(null)).toBe(false);
  });
});
