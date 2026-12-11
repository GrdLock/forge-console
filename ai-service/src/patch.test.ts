import { describe, expect, it } from "vitest";
import { applyPatch } from "./patch.ts";

const doc = { player: { jumpHeight: 2 }, entities: [{ id: "a" }, { id: "b" }] };

describe("applyPatch", () => {
  it("adds, replaces and removes without touching the input", () => {
    const r = applyPatch(doc, [
      { op: "replace", path: "/player/jumpHeight", value: 3 },
      { op: "add", path: "/entities/-", value: { id: "c" } },
      { op: "add", path: "/entities/0", value: { id: "z" } },
      { op: "remove", path: "/entities/1" },
      { op: "add", path: "/player/doubleJump", value: true },
    ]);
    expect(r).toEqual({
      ok: true,
      value: {
        player: { jumpHeight: 3, doubleJump: true },
        entities: [{ id: "z" }, { id: "b" }, { id: "c" }],
      },
    });
    expect(doc.player.jumpHeight).toBe(2);
  });

  it("explains bad paths", () => {
    expect(applyPatch(doc, [{ op: "replace", path: "/nope/x", value: 1 }])).toMatchObject({
      ok: false,
      error: expect.stringMatching(/nothing at "nope"/),
    });
    expect(applyPatch(doc, [{ op: "remove", path: "/entities/9" }])).toMatchObject({ ok: false });
    expect(applyPatch(doc, [{ op: "replace", path: "player", value: 1 }])).toMatchObject({
      ok: false,
    });
  });

  it("handles escaped keys", () => {
    const r = applyPatch({ "a/b": 1, "c~d": 2 }, [
      { op: "replace", path: "/a~1b", value: 5 },
      { op: "remove", path: "/c~0d" },
    ]);
    expect(r).toEqual({ ok: true, value: { "a/b": 5 } });
  });
});
