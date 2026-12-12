import { describe, expect, it } from "vitest";
import { createMoveNotes, memoryNoteStore, type MoveNotes } from "../services/moveNotes";
import {
  NOTES_PULL_OVERLAP_MS,
  isMissingNotesTable,
  notesPullStartIso,
  notesStatusText,
  syncMoveNotes,
  toCloudNoteRow,
  type CloudNoteRow,
  type NotesCloud,
} from "../services/moveNotesSync";
import type { CursorStore } from "../services/practiceSync";

const FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
const T = (n: number) => ({ gameId: "g", ply: n, fen: FEN, san: "e5" });

function device(start: number) {
  let t = start;
  return createMoveNotes(memoryNoteStore(), { now: () => (t += 10) });
}
function fakeCloud(opts: { failUpsert?: boolean; missing?: boolean } = {}) {
  const rows = new Map<string, CloudNoteRow>();
  let clock = 1_800_000_000_000;
  const cloud: NotesCloud & { rows: typeof rows; batches: number[] } = {
    rows,
    batches: [],
    async upsert(batch) {
      if (opts.missing) throw new Error('relation "public.move_notes" does not exist');
      if (opts.failUpsert) throw new Error("network down");
      cloud.batches.push(batch.length);
      for (const r of batch) rows.set(r.id, { ...r, updated_at: new Date(Math.min(Date.parse(r.updated_at!), clock++)).toISOString() });
    },
    async fetchSince(since, limit) {
      if (opts.missing) throw new Error('relation "public.move_notes" does not exist');
      return [...rows.values()]
        .filter((r) => !since || Date.parse(r.updated_at!) >= Date.parse(since))
        .sort((a, b) => Date.parse(a.updated_at!) - Date.parse(b.updated_at!))
        .slice(0, limit);
    },
  };
  return cloud;
}
const cursor = (): CursorStore & { value: string | null } => {
  const c = { value: null as string | null, get: () => c.value, set: (v: string) => void (c.value = v) };
  return c;
};
const texts = async (n: MoveNotes) => (await n.all()).map((x) => x.text).sort();

describe("syncMoveNotes", () => {
  it("uploads unsent notes in batches and marks them sent", async () => {
    const a = device(1000);
    for (let i = 1; i <= 230; i++) await a.put(T(i), `n${i}`);
    const cloud = fakeCloud();
    const r = await syncMoveNotes(cloud, a, cursor());
    expect(r.uploaded).toBe(230);
    expect(cloud.batches).toEqual([100, 100, 30]);
    expect(await a.unsent()).toHaveLength(0);
    expect((await syncMoveNotes(cloud, a, cursor())).uploaded).toBe(0);
  });
  it("a second device downloads them", async () => {
    const cloud = fakeCloud();
    const a = device(1000);
    await a.put(T(1), "from A");
    await syncMoveNotes(cloud, a, cursor());
    const b = device(5000);
    const r = await syncMoveNotes(cloud, b, cursor());
    expect(r.downloaded).toBe(1);
    expect(await texts(b)).toEqual(["from A"]);
    expect(await b.unsent()).toHaveLength(0);
  });
  it("last write wins by updatedAt, in both directions", async () => {
    const cloud = fakeCloud();
    const a = device(1000);
    const b = device(1000);
    await a.put(T(1), "A old");
    await syncMoveNotes(cloud, a, cursor());
    await syncMoveNotes(cloud, b, cursor());
    await b.put(T(1), "B newer"); // later than A's edit
    await syncMoveNotes(cloud, b, cursor());
    await syncMoveNotes(cloud, a, cursor());
    expect(await texts(a)).toEqual(["B newer"]);
    // An older local edit loses to the newer cloud copy and is not uploaded over it.
    const c = device(0);
    await c.put(T(1), "C ancient");
    await syncMoveNotes(cloud, c, cursor());
    expect(await texts(c)).toEqual(["B newer"]);
    expect([...cloud.rows.values()][0].note).toMatchObject({ text: "B newer" });
  });
  it("deletes sync as tombstones", async () => {
    const cloud = fakeCloud();
    const a = device(1000);
    const b = device(1000);
    await a.put(T(1), "to delete");
    await syncMoveNotes(cloud, a, cursor());
    await syncMoveNotes(cloud, b, cursor());
    await a.remove("g#1");
    await syncMoveNotes(cloud, a, cursor());
    expect([...cloud.rows.values()][0].deleted).toBe(true);
    await syncMoveNotes(cloud, b, cursor());
    expect(await b.all()).toEqual([]);
  });
  it("keeps notes local and unsent when the upload fails or the table is missing", async () => {
    const a = device(1000);
    await a.put(T(1), "local");
    await expect(syncMoveNotes(fakeCloud({ failUpsert: true }), a, cursor())).rejects.toThrow("network down");
    expect(await a.unsent()).toHaveLength(1);
    const err = await syncMoveNotes(fakeCloud({ missing: true }), a, cursor()).catch((e: Error) => e);
    expect(isMissingNotesTable((err as Error).message)).toBe(true);
    expect(await texts(a)).toEqual(["local"]);
    expect((await syncMoveNotes(fakeCloud(), a, cursor())).uploaded).toBe(1); // retried later
  });
  it("an edit made during an upload stays unsent", async () => {
    const a = device(1000);
    const first = await a.put(T(1), "v1");
    await a.put(T(1), "v2");
    await a.markSent([{ id: "g#1", updatedAt: first!.updatedAt }]);
    expect(await a.unsent()).toHaveLength(1);
  });
  it("ignores malformed cloud rows", async () => {
    const cloud = fakeCloud();
    cloud.rows.set("x", { id: "x", note: { nope: 1 }, deleted: false, updated_at: new Date(2e9).toISOString() });
    const a = device(1000);
    expect((await syncMoveNotes(cloud, a, cursor())).downloaded).toBe(0);
  });
  it("saves the pull cursor and starts a day before it", async () => {
    const cloud = fakeCloud();
    const a = device(1_700_000_000_000);
    await a.put(T(1), "x");
    const c = cursor();
    await syncMoveNotes(cloud, a, c); // pulls first, so the cursor moves on the next run
    await syncMoveNotes(cloud, a, c);
    expect(c.value).toBeTruthy();
    expect(Date.parse(notesPullStartIso(c.value)!)).toBe(Date.parse(c.value!) - NOTES_PULL_OVERLAP_MS);
    expect(notesPullStartIso(null)).toBeNull();
  });
  it("serialises a note to a cloud row", async () => {
    const a = device(1000);
    await a.put(T(2), "hi");
    const row = toCloudNoteRow((await a.unsent())[0]);
    expect(row).toMatchObject({ id: "g#2", deleted: false, note: { text: "hi", gameId: "g", ply: 2 } });
    expect(row.note).not.toHaveProperty("sent");
  });
});

describe("notesStatusText", () => {
  it("shows waiting counts and errors", () => {
    expect(notesStatusText({ notesError: null, notesUnsent: 0 })).toBe("");
    expect(notesStatusText({ notesError: null, notesUnsent: 3 })).toBe("Notes: 3 waiting");
    expect(notesStatusText({ notesError: "cloud table missing", notesUnsent: 3 })).toBe("Notes: cloud table missing · 3 waiting");
  });
});
