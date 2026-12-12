import { describe, expect, it } from "vitest";
import { plural } from "./plural";

describe("plural", () => {
  it("pluralizes by count", () => {
    expect(plural(1, "game")).toBe("1 game");
    expect(plural(0, "game")).toBe("0 games");
    expect(plural(3, "game")).toBe("3 games");
    expect(plural(2, "analyzed game")).toBe("2 analyzed games");
    expect(`${2} of ${plural(3, "game")}`).toBe("2 of 3 games");
    expect(`${1} of ${plural(1, "game")}`).toBe("1 of 1 game");
  });
});
