import { describe, expect, it } from "vitest";
import { noteAreaMinHeight } from "./MoveNoteControl";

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
    expect(noteAreaMinHeight(false, null)).toBeUndefined();
  });
});
