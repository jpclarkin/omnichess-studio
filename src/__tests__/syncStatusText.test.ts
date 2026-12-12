import { describe, it, expect } from "vitest";
import { analysisProgressText, inlineSyncStatus, queueNote, relativeTimeAgo } from "../services/syncStatusText";

describe("inlineSyncStatus", () => {
  it("is null without accounts or without a message when idle", () => {
    expect(inlineSyncStatus({ phase: "idle", message: "No new games." }, false)).toBeNull();
    expect(inlineSyncStatus({ phase: "idle", message: "" }, true)).toBeNull();
  });
  it("classifies busy, error and ok", () => {
    expect(inlineSyncStatus({ phase: "fetching", message: "Checking for new games…" }, true)?.kind).toBe("busy");
    expect(inlineSyncStatus({ phase: "analyzing", message: "Analyzing 1 of 4…" }, true)?.kind).toBe("busy");
    expect(inlineSyncStatus({ phase: "error", message: "Chess.com: nope" }, true)).toEqual({ kind: "error", text: "Chess.com: nope" });
    expect(inlineSyncStatus({ phase: "idle", message: "No new games." }, true)).toEqual({ kind: "ok", text: "No new games." });
  });
  it("falls back to a default text while busy with no message", () => {
    expect(inlineSyncStatus({ phase: "fetching", message: "" }, true)?.text).toBe("Checking for new games…");
  });
});

describe("analysisProgressText", () => {
  it("adds speed and ETA only when known", () => {
    expect(analysisProgressText({ done: 2, total: 5, analyzedCount: 10, gameCount: 20, perMin: null, etaLabel: null })).toBe(
      "Analyzed 2 of 5 queued · 10 of 20 stored games done",
    );
    expect(analysisProgressText({ done: 4, total: 5, analyzedCount: 12, gameCount: 20, perMin: 3.456, etaLabel: "1 min" })).toBe(
      "Analyzed 4 of 5 queued · 12 of 20 stored games done · 3.5 games/min · about 1 min left",
    );
  });
});

describe("inline analysis text and queueNote", () => {
  it("uses the analysis text only while analyzing", () => {
    expect(inlineSyncStatus({ phase: "analyzing", message: "Analyzing 1 of 4…" }, true, "Analyzed 1 of 4 queued")?.text).toBe("Analyzed 1 of 4 queued");
    expect(inlineSyncStatus({ phase: "idle", message: "Analysis complete." }, true, "x")?.text).toBe("Analysis complete.");
  });
  it("describes the queue", () => {
    expect(queueNote(0, false)).toBe("");
    expect(queueNote(1, false)).toBe("1 game isn't analyzed yet");
    expect(queueNote(5, true)).toBe("analysis paused · 5 games aren't analyzed yet");
    expect(queueNote(0, true)).toBe("analysis paused");
  });
});

describe("inlineSyncStatus fades transient results", () => {
  const T = 1_000_000_000_000;
  const done = { phase: "idle" as const, message: "No new games.", messageAt: T, lastSyncAt: T };
  it("shows the result for the first 15 seconds", () => {
    expect(inlineSyncStatus(done, true, undefined, T + 14_999)).toEqual({ kind: "ok", text: "No new games." });
  });
  it("then shows a neutral relative time", () => {
    expect(inlineSyncStatus(done, true, undefined, T + 15_000)).toEqual({ kind: "ok", text: "Last sync just now", neutral: true });
    expect(inlineSyncStatus(done, true, undefined, T + 24 * 60_000)).toEqual({ kind: "ok", text: "Last sync 24 min ago", neutral: true });
  });
  it("hides when there is no last sync time to report", () => {
    expect(inlineSyncStatus({ ...done, lastSyncAt: null }, true, undefined, T + 60_000)).toBeNull();
  });
  it("never fades errors or running work", () => {
    expect(inlineSyncStatus({ phase: "error", message: "Chess.com: nope", messageAt: T, lastSyncAt: T }, true, undefined, T + 3_600_000)?.kind).toBe("error");
    expect(inlineSyncStatus({ phase: "analyzing", message: "Analyzing 1 of 4…", messageAt: T, lastSyncAt: T }, true, undefined, T + 3_600_000)?.kind).toBe("busy");
  });
  it("formats relative times", () => {
    expect(relativeTimeAgo(null, T)).toBe("never");
    expect(relativeTimeAgo(T, T + 90 * 60_000)).toBe("2 h ago");
    expect(relativeTimeAgo(T, T + 3 * 86_400_000)).toBe("3 d ago");
  });
});
