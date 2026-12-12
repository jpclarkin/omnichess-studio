import { describe, expect, it } from "vitest";
import { ACTION_BTN, ACTION_GROUP, ACTION_ROW, RECORDER_BOARD, RECORDER_LAYOUT, REVIEW_BOARD_STICKY } from "./reviewLayout";

describe("review and recorder layout classes", () => {
  it("action buttons never wrap inside a label; the rows wrap by whole buttons", () => {
    expect(ACTION_BTN).toContain("whitespace-nowrap");
    expect(ACTION_BTN).toContain("shrink-0");
    expect(ACTION_ROW).toContain("flex-wrap");
    expect(ACTION_GROUP).toContain("flex-wrap");
  });
  it("review board column is sticky below the header only on tall windows", () => {
    expect(REVIEW_BOARD_STICKY).toContain("lg:[@media(min-height:760px)]:sticky");
    expect(REVIEW_BOARD_STICKY).toContain("var(--app-header-h");
    expect(REVIEW_BOARD_STICKY).toContain("self-start");
    expect(REVIEW_BOARD_STICKY).not.toMatch(/(^|\s)sticky/); // never unconditional
  });
  it("recorder board is at least 320px and goes beside the controls by container width", () => {
    expect(RECORDER_LAYOUT).toContain("grid-cols-1");
    expect(RECORDER_LAYOUT).toContain("@[40rem]:grid-cols-[minmax(320px,420px)");
    expect(RECORDER_BOARD).toContain("min-w-[min(100%,320px)]");
    expect(RECORDER_BOARD).toContain("max-w-[420px]");
  });
});
