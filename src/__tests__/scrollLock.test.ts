import { describe, expect, it } from "vitest";
import { lockScroll } from "../services/scrollLock";

describe("lockScroll", () => {
  it("hides overflow and restores the previous value", () => {
    const el = { style: { overflow: "auto" } };
    const release = lockScroll(el);
    expect(el.style.overflow).toBe("hidden");
    release();
    expect(el.style.overflow).toBe("auto");
  });

  it("release is idempotent", () => {
    const el = { style: { overflow: "" } };
    const a = lockScroll(el);
    const b = lockScroll(el);
    a();
    a();
    expect(el.style.overflow).toBe("hidden");
    b();
    expect(el.style.overflow).toBe("");
  });

  it("keeps the lock until the last holder releases", () => {
    const el = { style: { overflow: "scroll" } };
    const a = lockScroll(el);
    const b = lockScroll(el);
    a();
    expect(el.style.overflow).toBe("hidden");
    b();
    expect(el.style.overflow).toBe("scroll");
  });
});
