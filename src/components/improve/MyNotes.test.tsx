import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("My notes list (no layout space created or removed by delete/undo)", () => {
  const src = readFileSync(join(process.cwd(), "src/components/improve/MyNotes.tsx"), "utf8");
  it("holds the deleted row's place with a placeholder of the same height carrying the Undo message", () => {
    expect(src).toMatch(/rows\.splice\(/);
    expect(src).toMatch(/style=\{\{ minHeight: hole!\.height \}\}/);
    expect(src).toMatch(/Note deleted/);
  });
  it("has no second Undo line below the list", () => {
    expect((src.match(/Note deleted/g) ?? []).length).toBe(1);
  });
});
