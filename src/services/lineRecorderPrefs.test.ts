import { describe, expect, it } from "vitest";
import { clearOpenRecorder, loadCourse, peekOpenRecorder, requestOpenRecorder, saveCourse } from "./lineRecorderPrefs";
import { clearPanel, OPEN_REQUEST_TTL_MS, peekPanel, requestPanel } from "./openPanelRequest";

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
  it("peek is idempotent under double reads (StrictMode) until cleared", () => {
    const s = fake();
    expect(peekOpenRecorder(s)).toBe(false);
    requestOpenRecorder(s);
    expect(peekOpenRecorder(s)).toBe(true);
    expect(peekOpenRecorder(s)).toBe(true);
    clearOpenRecorder(s);
    expect(peekOpenRecorder(s)).toBe(false);
  });
  it("tolerates missing or throwing storage", () => {
    expect(loadCourse(null)).toBe("");
    expect(peekOpenRecorder(null)).toBe(false);
    const bad = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
    expect(loadCourse(bad)).toBe("");
    expect(() => saveCourse("a", bad)).not.toThrow();
    expect(peekOpenRecorder(bad)).toBe(false);
    expect(() => clearOpenRecorder(bad)).not.toThrow();
  });
});

describe("openPanelRequest", () => {
  it("expires after the TTL and is panel specific", () => {
    const s = fake();
    requestPanel("k", "builder", s, 1000);
    expect(peekPanel("k", "builder", s, 1000 + OPEN_REQUEST_TTL_MS)).toBe(true);
    expect(peekPanel("k", "builder", s, 1001 + OPEN_REQUEST_TTL_MS)).toBe(false);
    expect(peekPanel("k", "recorder", s, 1000)).toBe(false);
    expect(peekPanel("k", "builder", s, 500)).toBe(false); // from the future
  });
  it("ignores the legacy '1' value and garbage", () => {
    const s = fake();
    s.setItem("k", "1");
    expect(peekPanel("k", "recorder", s)).toBe(false);
    s.setItem("k", "{bad");
    expect(peekPanel("k", "recorder", s)).toBe(false);
  });
  it("clear removes it", () => {
    const s = fake();
    requestPanel("k", "recorder", s);
    clearPanel("k", s);
    expect(peekPanel("k", "recorder", s)).toBe(false);
  });
});
