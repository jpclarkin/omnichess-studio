import { afterEach, describe, expect, it, vi } from "vitest";
import { loadRepertoire, loadRepertoireStamped, saveRepertoire, saveRepertoireAt } from "../services/repertoire";
import {
  mergeRepertoireSide,
  syncRepertoire,
  type CloudRepertoireRow,
  type RepertoireCloud,
  type RepertoireLocal,
} from "../services/repertoireSync";

function stubStorage(initial: Record<string, string> = {}) {
  const store = { ...initial };
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  });
  return store;
}

describe("mergeRepertoireSide", () => {
  it("uploads local-only data and ignores empty local-only", () => {
    expect(mergeRepertoireSide({ text: "1. e4", at: 0 }, null)).toEqual({ kind: "upload" });
    expect(mergeRepertoireSide({ text: "", at: 0 }, null)).toEqual({ kind: "none" });
  });
  it("downloads remote-only data into an empty local", () => {
    expect(mergeRepertoireSide({ text: "", at: 0 }, { text: "1. d4", at: 50 })).toEqual({ kind: "download", backupLocal: false });
  });
  it("newer side wins", () => {
    expect(mergeRepertoireSide({ text: "a", at: 20 }, { text: "b", at: 10 })).toEqual({ kind: "upload" });
    expect(mergeRepertoireSide({ text: "a", at: 10 }, { text: "b", at: 20 })).toEqual({ kind: "download", backupLocal: false });
  });
  it("empty text with a newer time is a deliberate removal, both ways", () => {
    expect(mergeRepertoireSide({ text: "", at: 20 }, { text: "b", at: 10 })).toEqual({ kind: "upload" });
    expect(mergeRepertoireSide({ text: "a", at: 10 }, { text: "", at: 20 })).toEqual({ kind: "download", backupLocal: false });
  });
  it("equal text only adopts the cloud time", () => {
    expect(mergeRepertoireSide({ text: "a", at: 5 }, { text: "a", at: 9 })).toEqual({ kind: "none", adoptAt: 9 });
    expect(mergeRepertoireSide({ text: "a", at: 9 }, { text: "a", at: 9 })).toEqual({ kind: "none" });
  });
  it("cloud wins ties, and unstamped local text is backed up when replaced", () => {
    expect(mergeRepertoireSide({ text: "a", at: 9 }, { text: "b", at: 9 })).toEqual({ kind: "download", backupLocal: false });
    expect(mergeRepertoireSide({ text: "a", at: 0 }, { text: "b", at: 9 })).toEqual({ kind: "download", backupLocal: true });
  });
});

describe("repertoire storage migration", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads data saved before timestamps existed, as unstamped", () => {
    stubStorage({ omnichess_repertoire_v1: JSON.stringify({ w: "1. e4", b: "1. d4" }) });
    expect(loadRepertoire()).toEqual({ w: "1. e4", b: "1. d4" });
    expect(loadRepertoireStamped()).toEqual({ w: "1. e4", b: "1. d4", wAt: 0, bAt: 0 });
  });
  it("stamps only the saved color and keeps the other color's text", () => {
    const store = stubStorage({ omnichess_repertoire_v1: JSON.stringify({ w: "1. e4", b: "1. d4" }) });
    expect(saveRepertoireAt("b", "1. c4", 123)).toBeNull();
    expect(loadRepertoireStamped()).toEqual({ w: "1. e4", b: "1. c4", wAt: 0, bAt: 123 });
    expect(JSON.parse(store.omnichess_repertoire_v1)).toMatchObject({ w: "1. e4", b: "1. c4" });
  });
  it("ignores bogus timestamps", () => {
    stubStorage({ omnichess_repertoire_v1: JSON.stringify({ w: "x", wAt: "soon", bAt: -5 }) });
    expect(loadRepertoireStamped()).toEqual({ w: "x", b: "", wAt: 0, bAt: 0 });
  });
  it("saveRepertoire stamps the time", () => {
    stubStorage();
    saveRepertoire("w", "1. e4");
    expect(loadRepertoireStamped().wAt).toBeGreaterThan(0);
  });
});

function memLocal(init: Partial<ReturnType<RepertoireLocal["load"]>> = {}, failSave = false) {
  const state = { w: "", b: "", wAt: 0, bAt: 0, ...init };
  const backups: Record<string, string> = {};
  const local: RepertoireLocal = {
    load: () => ({ ...state }),
    save: (c, pgn, at) => {
      if (failSave) return "Couldn't save to browser storage";
      state[c] = pgn;
      state[c === "w" ? "wAt" : "bAt"] = at;
      return null;
    },
    backup: (c, pgn) => {
      backups[c] = pgn;
    },
  };
  return { state, backups, local };
}

function memCloud(rows: CloudRepertoireRow[] = []) {
  const calls = { upsert: [] as CloudRepertoireRow[][] };
  const cloud: RepertoireCloud = {
    fetch: async () => rows.map((r) => ({ ...r })),
    upsert: async (r) => {
      calls.upsert.push(r);
      return r;
    },
  };
  return { cloud, calls };
}

describe("syncRepertoire", () => {
  it("first sync with local-only data uploads it and stamps it", async () => {
    const { state, local } = memLocal({ w: "1. e4", b: "" });
    const { cloud, calls } = memCloud();
    const r = await syncRepertoire(cloud, local, () => 1000);
    expect(r).toEqual({ uploaded: ["w"], downloaded: [] });
    expect(calls.upsert[0]).toEqual([{ color: "w", pgn: "1. e4", at: 1000 }]);
    expect(state.wAt).toBe(1000);
  });
  it("remote-only data downloads into an empty local", async () => {
    const { state, local } = memLocal();
    const { cloud, calls } = memCloud([{ color: "b", pgn: "1. d4", at: 500 }]);
    const r = await syncRepertoire(cloud, local);
    expect(r).toEqual({ uploaded: [], downloaded: ["b"] });
    expect(state).toMatchObject({ b: "1. d4", bAt: 500 });
    expect(calls.upsert).toHaveLength(0);
  });
  it("last write wins per color independently", async () => {
    const { state, local } = memLocal({ w: "new w", wAt: 900, b: "old b", bAt: 100 });
    const { cloud } = memCloud([
      { color: "w", pgn: "old w", at: 200 },
      { color: "b", pgn: "new b", at: 800 },
    ]);
    const r = await syncRepertoire(cloud, local);
    expect(r).toEqual({ uploaded: ["w"], downloaded: ["b"] });
    expect(state).toMatchObject({ w: "new w", b: "new b", bAt: 800 });
  });
  it("a newer cloud removal empties local; a newer local removal uploads empty text", async () => {
    const a = memLocal({ w: "x", wAt: 10 });
    await syncRepertoire(memCloud([{ color: "w", pgn: "", at: 20 }]).cloud, a.local);
    expect(a.state.w).toBe("");
    const b = memLocal({ w: "", wAt: 30 });
    const c = memCloud([{ color: "w", pgn: "x", at: 20 }]);
    await syncRepertoire(c.cloud, b.local);
    expect(c.calls.upsert[0]).toEqual([{ color: "w", pgn: "", at: 30 }]);
  });
  it("backs up unstamped local text before the cloud replaces it", async () => {
    const { state, backups, local } = memLocal({ w: "legacy" });
    await syncRepertoire(memCloud([{ color: "w", pgn: "cloud", at: 5 }]).cloud, local);
    expect(state.w).toBe("cloud");
    expect(backups.w).toBe("legacy");
  });
  it("keeps the time the server stored", async () => {
    const { state, local } = memLocal({ w: "x", wAt: 5000 });
    const cloud: RepertoireCloud = { fetch: async () => [], upsert: async () => [{ color: "w", pgn: "x", at: 4000 }] };
    await syncRepertoire(cloud, local);
    expect(state.wAt).toBe(4000);
  });
  it("fetch failure leaves local data untouched and rejects", async () => {
    const { state, local } = memLocal({ w: "mine", wAt: 7 });
    const cloud: RepertoireCloud = { fetch: async () => Promise.reject(new Error("offline")), upsert: async () => [] };
    await expect(syncRepertoire(cloud, local)).rejects.toThrow("offline");
    expect(state).toMatchObject({ w: "mine", wAt: 7 });
  });
  it("upload failure keeps local data unstamped so the next sync retries", async () => {
    const { state, local } = memLocal({ w: "mine" });
    const cloud: RepertoireCloud = { fetch: async () => [], upsert: async () => Promise.reject(new Error("RLS denied")) };
    await expect(syncRepertoire(cloud, local, () => 9)).rejects.toThrow("RLS denied");
    expect(state).toMatchObject({ w: "mine", wAt: 0 });
  });
  it("surfaces a local write failure", async () => {
    const { local } = memLocal({}, true);
    await expect(syncRepertoire(memCloud([{ color: "w", pgn: "x", at: 5 }]).cloud, local)).rejects.toThrow(/Couldn't save/);
  });
  it("refuses to upload text over the size limit", async () => {
    const { local } = memLocal({ w: "x".repeat(1_500_001) });
    const { cloud, calls } = memCloud();
    await expect(syncRepertoire(cloud, local)).rejects.toThrow(/too large/);
    expect(calls.upsert).toHaveLength(0);
  });
});
