import { describe, expect, it } from "vitest";
import { CLOUD_UNREACHABLE, friendlyCloudError, isNetworkError } from "../services/cloudErrors";
import { practiceStatusText } from "../services/practiceStatus";
import { notesStatusText } from "../services/moveNotesSync";

describe("friendlyCloudError", () => {
  it("maps network failures to one plain message", () => {
    for (const e of [new TypeError("Failed to fetch"), new Error("NetworkError when attempting to fetch resource."), "TypeError: Failed to fetch", new Error("Request timed out"), new Error("Load failed")]) {
      expect(friendlyCloudError(e)).toBe(CLOUD_UNREACHABLE);
      expect(isNetworkError(e)).toBe(true);
    }
  });
  it("keeps other errors but shortens them", () => {
    expect(friendlyCloudError(new Error("Invalid login credentials"))).toBe("Invalid login credentials");
    expect(friendlyCloudError(new Error("Error: permission denied"))).toBe("permission denied");
    const long = friendlyCloudError(new Error("x".repeat(500)));
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long.endsWith("…")).toBe(true);
    expect(isNetworkError(new Error("Invalid login credentials"))).toBe(false);
  });
  it("copes with empty and odd values", () => {
    expect(friendlyCloudError(undefined)).toMatch(/cloud/);
    expect(friendlyCloudError({})).toMatch(/cloud/);
  });
});

describe("status lines keep the waiting count beside an error", () => {
  it("practice", () => {
    expect(practiceStatusText({ practiceError: CLOUD_UNREACHABLE, practiceLastSyncAt: 5, practiceUnsent: 3 })).toBe(`${CLOUD_UNREACHABLE} · 3 waiting to upload`);
  });
  it("notes", () => {
    expect(notesStatusText({ notesError: CLOUD_UNREACHABLE, notesUnsent: 1 })).toBe(`Notes: ${CLOUD_UNREACHABLE} · 1 waiting`);
    expect(notesStatusText({ notesError: "boom", notesUnsent: 0 })).toBe("Notes: boom");
  });
});
