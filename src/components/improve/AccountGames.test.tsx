import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BusyNoteSlot } from "./BusyNoteSlot";
import { busyNoteSlot } from "./busyNote";

describe("busy note slot (no layout shift when a sync starts)", () => {
  it("has the same class and aria in both states; only text and tooltip differ", () => {
    const a = busyNoteSlot(false);
    const b = busyNoteSlot(true);
    expect(a.className).toBe(b.className);
    expect(a.ariaLive).toBe(b.ariaLive);
    expect(a.className).toMatch(/\bh-4\b/);
    expect(a.className).toMatch(/\bshrink-0\b/);
    expect(a.text.length).toBeGreaterThan(0); // never an empty element
    expect(b.text).toMatch(/Deleting waits/);
  });

  it("renders the same element structure idle and busy", () => {
    const strip = (h: string) => h.replace(/ title="[^"]*"/, "").replace(/>[^<]*</, "><");
    const idle = renderToStaticMarkup(<BusyNoteSlot busy={false} />);
    const busy = renderToStaticMarkup(<BusyNoteSlot busy />);
    expect(idle).toMatch(/^<p /);
    expect(strip(idle)).toBe(strip(busy));
  });
});
