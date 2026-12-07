import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown } from "../services/miniMarkdown";

describe("parseInline", () => {
  it("parses bold, italic and code", () => {
    expect(parseInline("a **b** *c* `d`")).toEqual([
      { type: "text", text: "a " },
      { type: "bold", children: [{ type: "text", text: "b" }] },
      { type: "text", text: " " },
      { type: "italic", children: [{ type: "text", text: "c" }] },
      { type: "text", text: " " },
      { type: "code", text: "d" },
    ]);
  });

  it("leaves unmatched markers as text", () => {
    expect(parseInline("2 * 3 and **open")).toEqual([{ type: "text", text: "2 * 3 and **open" }]);
  });

  it("keeps raw HTML as literal text", () => {
    expect(parseInline("<script>alert(1)</script>")).toEqual([{ type: "text", text: "<script>alert(1)</script>" }]);
    expect(parseInline("**<img src=x onerror=alert(1)>**")).toEqual([
      { type: "bold", children: [{ type: "text", text: "<img src=x onerror=alert(1)>" }] },
    ]);
  });
});

describe("parseMarkdown", () => {
  it("parses headings, paragraphs and lists", () => {
    const blocks = parseMarkdown("### Title\n\nHello\nworld\n\n- one\n- **two**\n\n1. first\n2. second");
    expect(blocks).toEqual([
      { type: "heading", level: 3, children: [{ type: "text", text: "Title" }] },
      { type: "paragraph", children: [{ type: "text", text: "Hello world" }] },
      {
        type: "list",
        ordered: false,
        items: [[{ type: "text", text: "one" }], [{ type: "bold", children: [{ type: "text", text: "two" }] }]],
      },
      { type: "list", ordered: true, items: [[{ type: "text", text: "first" }], [{ type: "text", text: "second" }]] },
    ]);
  });

  it("renders a script tag line as paragraph text, not markup", () => {
    expect(parseMarkdown("<script>x</script>")).toEqual([
      { type: "paragraph", children: [{ type: "text", text: "<script>x</script>" }] },
    ]);
  });

  it("does not leave ### or ** in the text of a typical coach reply", () => {
    const blocks = parseMarkdown("### Strategic Blueprint\n\n1. **Central Control**: support e4.");
    expect(JSON.stringify(blocks)).not.toMatch(/###|\*\*/);
  });
});
