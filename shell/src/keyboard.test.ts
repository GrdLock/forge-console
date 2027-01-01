/** The on-screen keyboard's keys and editing (session 23b). */
import { describe, expect, it } from "vitest";
import { edit, keyRows } from "../ui/keyboard.ts";

const keys = (page: "letters" | "symbols" | "digits", capitals = false) =>
  keyRows(page, capitals).flat();

describe("the on-screen keyboard", () => {
  it("can type every printable ASCII character", () => {
    const all = new Set([...keys("letters"), ...keys("letters", true), ...keys("symbols"), " "]);
    for (let code = 32; code < 127; code++) {
      const c = String.fromCharCode(code);
      expect(all.has(c), JSON.stringify(c)).toBe(true);
    }
  });

  it("gives number fields the ten digits and nothing else", () => {
    expect(keys("digits").sort()).toEqual([..."0123456789"]);
  });

  it("types at the caret and over a selection", () => {
    expect(edit("cat", 1, 1, "h")).toEqual({ value: "chat", caret: 2 });
    expect(edit("cat", 0, 3, "d")).toEqual({ value: "d", caret: 1 });
  });

  it("deletes the selection, or the character before the caret", () => {
    expect(edit("chat", 2, 2, "")).toEqual({ value: "cat", caret: 1 });
    expect(edit("chat", 1, 3, "")).toEqual({ value: "ct", caret: 1 });
    expect(edit("chat", 0, 0, "")).toEqual({ value: "chat", caret: 0 });
  });

  it("keeps to the field's length", () => {
    expect(edit("1234", 4, 4, "5", 4)).toEqual({ value: "1234", caret: 4 });
    expect(edit("1234", 0, 4, "5", 4)).toEqual({ value: "5", caret: 1 });
  });
});
