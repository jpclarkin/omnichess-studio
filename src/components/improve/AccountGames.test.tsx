import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AccountsBody, type AccountsBodyProps } from "./AccountGames";
import { deleteTooltip, manageSubtitle } from "./busyNote";
import { isSyncBusy, settleStatus } from "../../services/syncService";
import type { AccountGroup } from "../../services/accountGames";

const group = (key: string, username: string): AccountGroup => ({
  key,
  platform: "chess.com",
  username,
  count: 3,
  analyzed: 2,
  firstEndTime: 1,
  lastEndTime: 2,
  ids: ["a", "b", "c"],
  syncing: false,
});

const base: AccountsBodyProps = {
  groups: [group("chess.com:a", "a"), group("chess.com:b", "b")],
  busy: false,
  working: false,
  done: null,
  confirming: null,
  alsoStop: false,
  setAlsoStop: () => {},
  error: null,
  cloudOn: false,
  onStart: () => {},
  onRemove: () => {},
  onCancel: () => {},
};

/** Direct children of the list container as "tag.class" strings (text and title attributes ignored). */
function childSequence(props: AccountsBodyProps): string[] {
  const html = renderToStaticMarkup(<AccountsBody {...props} />);
  const out: string[] = [];
  let depth = 0;
  for (const m of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*?)(\/?)>/g)) {
    const [, close, tag, attrs, selfClose] = m;
    const voidTag = selfClose === "/" || ["input", "br", "img"].includes(tag);
    if (close) {
      depth--;
      continue;
    }
    if (depth === 1) out.push(`${tag}.${/class="([^"]*)"/.exec(attrs)?.[1] ?? ""}`);
    if (!voidTag) depth++;
  }
  return out;
}

describe("Manage accounts list: no layout shift", () => {
  it("has identical direct children for idle and busy", () => {
    const idle = childSequence(base);
    const busy = childSequence({ ...base, busy: true });
    expect(busy).toEqual(idle);
    // status line, then one row per account: nothing else
    expect(idle).toHaveLength(1 + base.groups.length);
    expect(idle[0]).toMatch(/^p\..*\bh-4\b/);
    expect(idle.slice(1).every((c) => c.startsWith("div."))).toBe(true);
  });

  it("has identical direct children whether the 'done' message is set or not", () => {
    expect(childSequence({ ...base, done: "Deleted 3 games from Chess.com account a." })).toEqual(childSequence(base));
  });

  it("keeps Delete buttons present (disabled with a tooltip) while busy", () => {
    const html = renderToStaticMarkup(<AccountsBody {...base} busy />);
    expect((html.match(/Delete games/g) ?? []).length).toBe(2);
    expect((html.match(/disabled=""/g) ?? []).length).toBe(2);
    expect(html).toMatch(/title="Sync or analysis is running/);
  });

  it("never renders a separate busy note element", () => {
    expect(renderToStaticMarkup(<AccountsBody {...base} busy />)).not.toMatch(/Sync or analysis is running\. Deleting waits/);
  });

  it("shows the busy state in the one-line header subtitle", () => {
    expect(manageSubtitle(false).text).toMatch(/no longer use/);
    expect(manageSubtitle(true).text).toMatch(/deleting waits until it finishes/);
    expect(manageSubtitle(true).title).toMatch(/Sync or analysis is running/);
    expect(deleteTooltip(false)).toBeUndefined();
    expect(deleteTooltip(true)).toMatch(/Sync or analysis is running/);
  });
});

describe("sync busy derivation (R15-1)", () => {
  it("is busy only while fetching or analyzing", () => {
    for (const phase of ["idle", "error"] as const) expect(isSyncBusy({ phase })).toBe(false);
    for (const phase of ["fetching", "analyzing"] as const) expect(isSyncBusy({ phase })).toBe(true);
  });

  it("settleStatus returns a busy phase to idle (or error) and leaves settled ones alone", () => {
    expect(settleStatus({ phase: "analyzing" })).toEqual({ phase: "idle" });
    expect(settleStatus({ phase: "fetching" })).toEqual({ phase: "idle" });
    expect(settleStatus({ phase: "fetching" }, "boom")).toEqual({ phase: "error", message: "boom" });
    expect(settleStatus({ phase: "idle" })).toBeNull();
    expect(settleStatus({ phase: "error" })).toBeNull();
  });

  it("says 'syncing now' only while busy, and disables Delete only while busy", () => {
    const g = { ...group("chess.com:a", "a"), syncing: true };
    const idle = renderToStaticMarkup(<AccountsBody {...base} groups={[g]} />);
    expect(idle).not.toMatch(/syncing now/);
    expect(idle).not.toMatch(/disabled=""/);
    const busy = renderToStaticMarkup(<AccountsBody {...base} groups={[g]} busy />);
    expect(busy).toMatch(/syncing now/);
    expect(busy).toMatch(/disabled=""/);
  });
});

describe("global guard", () => {
  it("only busyNote.ts mentions the busy text (no other element can render it above moving content)", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && /Sync or analysis is running/.test(readFileSync(p, "utf8"))) hits.push(f);
      }
    };
    walk(join(process.cwd(), "src"));
    expect(hits).toEqual(["busyNote.ts"]);
  });
});
