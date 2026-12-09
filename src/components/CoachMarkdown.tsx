import React from "react";
import { parseMarkdown, type Inline } from "../services/miniMarkdown";

function renderInline(nodes: Inline[]): React.ReactNode {
  return nodes.map((n, i) => {
    switch (n.type) {
      case "text":
        return <React.Fragment key={i}>{n.text}</React.Fragment>;
      case "code":
        return <code key={i} className="font-mono bg-black/30 px-1 rounded text-emerald-200 break-all">{n.text}</code>;
      case "bold":
        return <strong key={i} className="font-semibold text-white">{renderInline(n.children)}</strong>;
      case "italic":
        return <em key={i}>{renderInline(n.children)}</em>;
    }
  });
}

/** Renders coach text as React elements (never as HTML). */
export const CoachMarkdown: React.FC<{ text: string }> = ({ text }) => (
  <div className="space-y-2 font-sans [overflow-wrap:anywhere]">
    {parseMarkdown(text).map((b, i) => {
      if (b.type === "heading") {
        return (
          <p key={i} className={b.level <= 2 ? "font-bold text-white text-sm" : "font-semibold text-white"}>
            {renderInline(b.children)}
          </p>
        );
      }
      if (b.type === "list") {
        const Tag = b.ordered ? "ol" : "ul";
        return (
          <Tag key={i} className={`${b.ordered ? "list-decimal" : "list-disc"} pl-5 space-y-1`}>
            {b.items.map((it, j) => (
              <li key={j}>{renderInline(it)}</li>
            ))}
          </Tag>
        );
      }
      return <p key={i}>{renderInline(b.children)}</p>;
    })}
  </div>
);
