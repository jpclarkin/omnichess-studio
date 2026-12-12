import { describe, expect, it } from "vitest";
import { MAX_NOTE_CHARS, coachNoteLine, createMoveNotes, memoryNoteStore, noteKey, parseNote, parseStoredNote, type NoteStore } from "../services/moveNotes";
import { aiCoachService, type CoachPromptContext } from "../services/aiCoachService";

const FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
const mk = () => {
  let t = 1000;
  const store = memoryNoteStore();
  return { store, notes: createMoveNotes(store, { now: () => (t += 10) }) };
};

describe("noteKey", () => {
  it("uses gameId#ply for stored games", () => {
    expect(noteKey({ gameId: "chesscom:1", ply: 7, fen: FEN, san: "e5" })).toBe("chesscom:1#7");
  });
  it("hashes the position and move otherwise, ignoring move clocks", () => {
    const a = noteKey({ fen: FEN, san: "e5" });
    expect(a).toMatch(/^h:[0-9a-z]+$/);
    expect(noteKey({ gameId: null, fen: FEN.replace("0 1", "5 9"), san: "e5" })).toBe(a);
    expect(noteKey({ fen: FEN, san: "c5" })).not.toBe(a);
    expect(noteKey({ gameId: "g", fen: FEN, san: "e5" })).toBe(a); // no ply: falls back to the hash
  });
});

describe("validation", () => {
  const base = { id: "g#1", text: "x", createdAt: 1, updatedAt: 2, fen: FEN, san: "e4", gameId: "g", ply: 1 };
  it("accepts a good note and rejects junk", () => {
    expect(parseNote(base)).toEqual(base);
    expect(parseNote(null)).toBeNull();
    expect(parseNote({ ...base, id: "" })).toBeNull();
    expect(parseNote({ ...base, updatedAt: "now" })).toBeNull();
    expect(parseNote({ ...base, san: "" })).toBeNull();
    expect(parseNote({ ...base, ply: -3 })?.ply).toBeUndefined();
    expect(parseNote({ ...base, gameId: 4 })?.gameId).toBeNull();
  });
  it("trims text to the cap", () => {
    expect(parseNote({ ...base, text: "  " + "a".repeat(2000) })?.text).toHaveLength(MAX_NOTE_CHARS);
  });
  it("keeps tombstone and sent flags on stored rows", () => {
    const r = parseStoredNote({ ...base, deleted: true, sent: true });
    expect(r).toMatchObject({ deleted: true, sent: true, text: "" });
  });
});

describe("store", () => {
  it("puts, gets, edits (one note per position) and removes", async () => {
    const { notes } = mk();
    const t = { gameId: "g", ply: 3, fen: FEN, san: "e5" };
    const a = await notes.put(t, "  first ");
    expect(a).toMatchObject({ id: "g#3", text: "first", gameId: "g", ply: 3 });
    const b = await notes.put(t, "second");
    expect(b!.createdAt).toBe(a!.createdAt);
    expect(b!.updatedAt).toBeGreaterThan(a!.updatedAt);
    expect(await notes.all()).toHaveLength(1);
    expect((await notes.get("g#3"))?.text).toBe("second");
    expect(notes.peek("g#3")?.text).toBe("second");
    await notes.remove("g#3");
    expect(await notes.get("g#3")).toBeUndefined();
    expect(await notes.all()).toEqual([]);
  });
  it("empty text removes; unusable targets are ignored", async () => {
    const { notes } = mk();
    await notes.put({ gameId: "g", ply: 1, fen: FEN, san: "e4" }, "hi");
    expect(await notes.put({ gameId: "g", ply: 1, fen: FEN, san: "e4" }, "   ")).toBeNull();
    expect(await notes.all()).toEqual([]);
    expect(await notes.put({ fen: "", san: "e4" }, "x")).toBeNull();
  });
  it("persists across instances and emits events", async () => {
    const { store, notes } = mk();
    const seen: string[] = [];
    notes.subscribe((o) => seen.push(o));
    await notes.put({ fen: FEN, san: "e5" }, "kept");
    await notes.remove(noteKey({ fen: FEN, san: "e5" }));
    expect(seen).toEqual(["cloud", "local", "local"].slice(0, seen.length)); // first "cloud" is the initial load
    expect(seen.filter((s) => s === "local")).toHaveLength(2);
    await notes.put({ fen: FEN, san: "c5" }, "again");
    const again = createMoveNotes(store);
    expect((await again.all()).map((n) => n.text)).toEqual(["again"]);
  });
  it("survives a failing store", async () => {
    const bad: NoteStore = { all: async () => Promise.reject(new Error("x")), putMany: async () => Promise.reject(new Error("y")) };
    const notes = createMoveNotes(bad);
    expect(await notes.put({ fen: FEN, san: "e5" }, "still here")).toMatchObject({ text: "still here" });
    expect(notes.list()).toHaveLength(1);
  });
  it("ignores junk rows in storage", async () => {
    const store = memoryNoteStore();
    await store.putMany([{ id: "", junk: 1 } as never, { id: "g#1", text: "ok", createdAt: 1, updatedAt: 1, fen: FEN, san: "e4", gameId: "g", ply: 1 }]);
    expect((await createMoveNotes(store).all()).map((n) => n.id)).toEqual(["g#1"]);
  });
});

describe("coach line", () => {
  it("is null without a note and quotes the student's words", () => {
    expect(coachNoteLine(undefined)).toBeNull();
    const n = { id: "a", text: "I should\nhave castled", createdAt: 1, updatedAt: 1, fen: FEN, san: "e4", gameId: null };
    expect(coachNoteLine(n)).toBe(`The student's own note about this position: "I should have castled"`);
    expect(coachNoteLine({ ...n, text: "x".repeat(900) })!.length).toBeLessThan(500);
  });
  it("appears in the system prompt only when provided", () => {
    const ctx = { board: null, engine: { status: "unavailable" } } as unknown as CoachPromptContext;
    const line = `The student's own note about this position: "castle first"`;
    expect(aiCoachService.generateSystemPrompt({ ...ctx, moveNote: line })).toContain(line);
    expect(aiCoachService.generateSystemPrompt(ctx)).not.toContain("own note");
  });
});

describe("noteLabel", () => {
  const n = { id: "g#5", text: "x", createdAt: 1, updatedAt: 1, fen: FEN, san: "Nf3", gameId: "g", ply: 5 };
  it("names the opponent and the move", async () => {
    const { noteLabel } = await import("../services/moveNotes");
    expect(noteLabel(n, { playerColor: "w", white: { name: "me" }, black: { name: "Bob" } })).toBe("vs Bob, move 3. Nf3");
    expect(noteLabel({ ...n, ply: 6, san: "Nc6" })).toBe("Move 3... Nc6");
  });
});

describe("undo a delete (R13-8)", () => {
  const target = { gameId: "g", ply: 3, fen: FEN, san: "e5" };
  it("remove returns the note and restore puts it back with its original createdAt", async () => {
    const { notes } = mk();
    const saved = (await notes.put(target, "keep the centre"))!;
    const removed = await notes.remove(saved.id);
    expect(removed?.text).toBe("keep the centre");
    expect(notes.peek(saved.id)).toBeUndefined();
    const back = await notes.restore(removed!);
    expect(back?.text).toBe("keep the centre");
    expect(back?.createdAt).toBe(saved.createdAt);
    expect(back!.updatedAt).toBeGreaterThan(saved.updatedAt);
    expect(notes.peek(saved.id)?.text).toBe("keep the centre");
  });
  it("the restored note is unsent and newer than the tombstone, so sync uploads it", async () => {
    const { notes } = mk();
    const saved = (await notes.put(target, "x"))!;
    await notes.markSent([{ id: saved.id, updatedAt: saved.updatedAt }]);
    const removed = (await notes.remove(saved.id))!;
    const [tomb] = await notes.unsent();
    expect(tomb.deleted).toBe(true);
    await notes.restore(removed);
    const [row] = await notes.unsent();
    expect(row.deleted).toBeUndefined();
    expect(row.text).toBe("x");
    expect(row.updatedAt).toBeGreaterThan(tomb.updatedAt);
  });
  it("does not overwrite a note written after the delete, and ignores a missing delete", async () => {
    const { notes } = mk();
    const saved = (await notes.put(target, "old"))!;
    const removed = (await notes.remove(saved.id))!;
    await notes.put(target, "new");
    expect(await notes.restore(removed)).toBeNull();
    expect(notes.peek(saved.id)?.text).toBe("new");
    expect(await notes.remove("nope")).toBeUndefined();
  });
});
