import { describe, it, expect } from "vitest";
import { analysisProgressText, inlineSyncStatus, queueNote } from "../services/syncStatusText";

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
