import { describe, expect, it } from "vitest";
import { loadPracticeLastSync, practiceStatusText, savePracticeLastSync, type MiniStorage } from "../services/practiceStatus";

function memory(initial: Record<string, string> = {}): MiniStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}
const fmt = (t: number) => `T${t}`;

describe("practiceStatusText", () => {
  it("always shows the waiting count, including 0", () => {
    expect(practiceStatusText({ practiceError: null, practiceLastSyncAt: 5, practiceUnsent: 0 }, fmt)).toBe("synced T5, 0 waiting to upload");
    expect(practiceStatusText({ practiceError: null, practiceLastSyncAt: 5, practiceUnsent: 12 }, fmt)).toBe("synced T5, 12 waiting to upload");
  });
  it("says not synced yet, still with the count", () => {
    expect(practiceStatusText({ practiceError: null, practiceLastSyncAt: null, practiceUnsent: 3 }, fmt)).toBe("not synced yet, 3 waiting to upload");
  });
  it("shows an error instead, with the count", () => {
    expect(practiceStatusText({ practiceError: "boom", practiceLastSyncAt: 5, practiceUnsent: 3 }, fmt)).toBe("boom · 3 waiting to upload");
  });
});

describe("last sync persistence", () => {
  it("survives a reload, per user", () => {
    const st = memory();
    const t = Date.now() - 1000;
    savePracticeLastSync("u1", t, st);
    expect(loadPracticeLastSync("u1", st)).toBe(t);
    expect(loadPracticeLastSync("u2", st)).toBeNull();
  });
  it("ignores junk and unavailable storage", () => {
    expect(loadPracticeLastSync("u", memory({ omnichess_practice_last_sync_v1_u: "nope" }))).toBeNull();
    expect(loadPracticeLastSync("u", memory({ omnichess_practice_last_sync_v1_u: "-5" }))).toBeNull();
    expect(loadPracticeLastSync("u", memory({ omnichess_practice_last_sync_v1_u: String(Date.now() + 1e12) }))).toBeNull();
    expect(loadPracticeLastSync("u", null)).toBeNull();
    const throwing: MiniStorage = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } };
    expect(loadPracticeLastSync("u", throwing)).toBeNull();
    expect(() => savePracticeLastSync("u", 1, throwing)).not.toThrow();
  });
});
