import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// The builder only previews until "Save as a new chapter" is pressed; these guard the cues that say so.
const src = readFileSync(new URL("./TheoryBuilder.tsx", import.meta.url), "utf8");

describe("Build from theory: unsaved preview and saved confirmation", () => {
  it("tells the user the preview is not saved, inside the review block", () => {
    const review = src.slice(src.indexOf("{shown && kept && summary && ("));
    expect(review).toMatch(/Not saved yet\./);
    expect(review.indexOf("Not saved yet.")).toBeLessThan(review.indexOf("Save as a new chapter"));
  });
  it("warns before the page is closed or the colour switched while a build is unsaved", () => {
    expect(src).toContain('addEventListener("beforeunload"');
    expect(src).toMatch(/unsaved && !window\.confirm\(/);
  });
  it("shows a persistent confirmation after saving, with a way to practise it", () => {
    expect(src).toMatch(/Saved to your \$\{colourName\(colour\)\} repertoire/);
    expect(src).toContain("Practise it in My improvement");
    // The confirmation is cleared when a new build starts.
    expect(src).toMatch(/setSavedNote\(null\)/);
  });
  it("keeps the section mounted when collapsed so closing it cannot drop an unsaved build", () => {
    expect(src).toMatch(/hidden=\{!open\}/);
    expect(src).toContain("onUnsavedChange={setUnsaved}");
    expect(src).toContain(">Not saved<");
  });
});
