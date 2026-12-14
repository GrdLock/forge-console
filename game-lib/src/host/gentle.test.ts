import { describe, expect, it } from "vitest";
import { parsePageMessage } from "./messages.ts";
import { gentleFrame } from "./page.ts";

describe("the gentle setting on the page", () => {
  it("clamps a frame's frights whatever the game sends", () => {
    const frame = {
      camera: { shake: 2 },
      room: { scare: 3, chroma: 0.8 },
    };
    expect(gentleFrame(frame)).toEqual({ camera: { shake: 0.3 }, room: { scare: 1, chroma: 0 } });
    expect(gentleFrame({ camera: { shake: 0.1 } })).toEqual({ camera: { shake: 0.1 } });
  });

  it("reaches the worker only as a plain true", () => {
    const start = {
      type: "start",
      code: "",
      modules: [],
      entry: "a",
      family: "horror",
      data: {},
      schemas: {},
      textKeys: [],
      seed: 1,
      assist: {},
      maxSaveBytes: 10,
    };
    expect(parsePageMessage({ ...start, gentle: true })).toMatchObject({ gentle: true });
    expect(parsePageMessage({ ...start, gentle: "yes" })).toMatchObject({ gentle: false });
  });
});
