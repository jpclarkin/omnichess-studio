import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { MoveNote } from "../../services/moveNotes";
import { NotesListView } from "./NotesListView";
import { buildNoteRows, showNotesSection, type PendingDelete } from "../../services/noteRows";

const note = (id: string): MoveNote => ({ id, text: `text ${id}`, createdAt: 1, updatedAt: 2, fen: "f", san: "e4", gameId: null });
const noop = () => {};
const view = (notes: MoveNote[], pending: PendingDelete | null) =>
  renderToStaticMarkup(<NotesListView notes={notes} pending={pending} games={new Map()} onOpenGame={noop} onDelete={noop} onUndo={noop} />);

describe("My notes list: delete keeps an Undo row", () => {
  const pending: PendingDelete = { note: note("b"), index: 1, height: 48 };

  it("puts the placeholder where the deleted note was", () => {
    const rows = buildNoteRows([note("a"), note("c")], pending);
    expect(rows.map((r) => r.kind)).toEqual(["note", "hole", "note"]);
  });
  it("replaces the note in place while the list still has it", () => {
    const rows = buildNoteRows([note("a"), note("b"), note("c")], pending);
    expect(rows.map((r) => r.kind)).toEqual(["note", "hole", "note"]);
  });
  it("keeps the section and the Undo row when the last note was deleted", () => {
    expect(showNotesSection([], pending)).toBe(true);
    const html = view([], { note: note("a"), index: 0, height: 48 });
    expect(html).toMatch(/My notes/);
    expect(html).toMatch(/Note deleted/);
    expect(html).toMatch(/Undo/);
    expect(html).toMatch(/min-height:48px/);
  });
  it("renders nothing with no notes and nothing pending, and after the window ends", () => {
    expect(view([], null)).toBe("");
    expect(view([note("a")], null)).not.toMatch(/Note deleted/);
  });
  it("clamps an index past the end", () => {
    expect(buildNoteRows([note("a")], { note: note("z"), index: 9, height: 1 }).map((r) => r.kind)).toEqual(["note", "hole"]);
  });
});
