import { describe, expect, it } from "vitest";
import { NOTE_AREA_FLOOR, noteAreaMinHeight } from "./noteArea";

describe("note area keeps one height across delete / undo (no page jump)", () => {
  const held = 98; // the editor's height captured when Delete is pressed
  it("holds the editor's height in every non-editing state", () => {
    const addButton = noteAreaMinHeight(false, held); // note gone, "Add a note"
    const deletedWithUndo = noteAreaMinHeight(false, held); // toast showing in the reserved line below
    const restoredNote = noteAreaMinHeight(false, held); // Undo put the note back
    expect(addButton).toBe(held);
    expect(deletedWithUndo).toBe(held);
    expect(restoredNote).toBe(held);
  });
  it("does not constrain the editor itself or a control that never deleted anything", () => {
    expect(noteAreaMinHeight(true, held)).toBeUndefined();
    expect(noteAreaMinHeight(false, null)).toBe(NOTE_AREA_FLOOR);
  });
  it("gives 'Add a note' and the saved note the same floor from the start, before any edit", () => {
    expect(noteAreaMinHeight(false, null)).toBe(58);
    expect(noteAreaMinHeight(false, 30)).toBe(58);
  });
});
