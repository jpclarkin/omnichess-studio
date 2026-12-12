import { describe, expect, it } from "vitest";
import { consumeOpenRecorder, loadCourse, peekOpenRecorder, requestOpenRecorder, saveCourse } from "./lineRecorderPrefs";

const fake = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe("lineRecorderPrefs", () => {
  it("remembers the course", () => {
    const s = fake();
    expect(loadCourse(s)).toBe("");
    saveCourse("Caro-Kann course", s);
    expect(loadCourse(s)).toBe("Caro-Kann course");
  });
  it("open flag is one-shot", () => {
    const s = fake();
    expect(consumeOpenRecorder(s)).toBe(false);
    requestOpenRecorder(s);
    expect(consumeOpenRecorder(s)).toBe(true);
    expect(consumeOpenRecorder(s)).toBe(false);
  });
  it("peeking does not clear the flag, so the page can pick the right tab first", () => {
    const s = fake();
    expect(peekOpenRecorder(s)).toBe(false);
    requestOpenRecorder(s);
    expect(peekOpenRecorder(s)).toBe(true);
    expect(peekOpenRecorder(s)).toBe(true);
    expect(consumeOpenRecorder(s)).toBe(true);
    expect(peekOpenRecorder(s)).toBe(false);
  });
  it("tolerates missing or throwing storage", () => {
    expect(loadCourse(null)).toBe("");
    expect(consumeOpenRecorder(null)).toBe(false);
    const bad = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
    expect(loadCourse(bad)).toBe("");
    expect(() => saveCourse("a", bad)).not.toThrow();
    expect(consumeOpenRecorder(bad)).toBe(false);
  });
});
