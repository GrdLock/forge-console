import { describe, expect, it } from "vitest";
import { type SceneVocabulary, checkFrameScene, checkLevelScene } from "./check.ts";

const vocab: SceneVocabulary = {
  text: { "hud.title": "Hello", "hud.sparks": "Sparks {0}", "name.lumi": "Lumi" },
  looks: new Set(["lumi", "spark"]),
  sounds: new Set(["jump", "pickup"]),
  music: new Set(["happy-tune"]),
  themes: new Set(["meadow"]),
  backgrounds: new Set(["sky"]),
};

const frame = (over: Record<string, unknown> = {}) => ({
  type: "frame",
  tick: 1,
  camera: { x: 1, y: 2, zoom: 1, shake: 0 },
  sprites: [{ id: "lumi", look: "lumi", x: 1, y: 2 }],
  tileEdits: [],
  texts: [{ key: "hud.title", x: 10, y: 10, space: "screen", anchor: "l", size: 30 }],
  hud: [],
  effects: [],
  sounds: [],
  overlay: { fade: 0, dim: 0 },
  ...over,
});
const text = (over: Record<string, unknown>) => ({
  key: "hud.title",
  x: 10,
  y: 10,
  space: "screen",
  anchor: "l",
  size: 30,
  ...over,
});

describe("the scene boundary (safety layer 4)", () => {
  it("passes a good frame untouched", () => {
    const r = checkFrameScene(frame(), vocab);
    expect(r.faults).toEqual([]);
    expect(r.scene?.sprites).toHaveLength(1);
    expect(r.scene?.texts).toHaveLength(1);
  });

  it("1. drops and counts a raw string used as a text key", () => {
    const r = checkFrameScene(frame({ texts: [text({ key: "Hello from the game code" })] }), vocab);
    expect(r.scene?.texts).toEqual([]);
    expect(r.faults).toHaveLength(1);
  });

  it("2. drops and counts an unknown key", () => {
    const r = checkFrameScene(frame({ texts: [text({ key: "hud.nope" })] }), vocab);
    expect(r.scene?.texts).toEqual([]);
    expect(r.faults).toHaveLength(1);
  });

  it("3. drops and counts a string argument", () => {
    const r = checkFrameScene(
      frame({ texts: [text({ key: "hud.sparks", args: ["sneaky"] })] }),
      vocab,
    );
    expect(r.scene?.texts).toEqual([]);
    expect(r.faults).toHaveLength(1);
  });

  it("4. drops and counts a key argument that is not a key", () => {
    const bad = checkFrameScene(frame({ texts: [text({ args: [{ key: "not.a.key" }] })] }), vocab);
    expect(bad.scene?.texts).toEqual([]);
    const good = checkFrameScene(
      frame({ texts: [text({ args: [{ key: "name.lumi" }, 3] })] }),
      vocab,
    );
    expect(good.scene?.texts).toHaveLength(1);
  });

  it("5. drops and counts a sprite with a look that is not listed", () => {
    const r = checkFrameScene(
      frame({ sprites: [{ id: "x", look: "picture-from-anywhere", x: 0, y: 0 }] }),
      vocab,
    );
    expect(r.scene?.sprites).toEqual([]);
    expect(r.faults).toHaveLength(1);
  });

  it("6. drops and counts an unknown sound, effect and music", () => {
    const r = checkFrameScene(
      frame({
        sounds: ["jump", "ring-a-bell"],
        effects: [
          { name: "boom", x: 0, y: 0 },
          { name: "pop", x: 0, y: 0 },
        ],
      }),
      vocab,
    );
    expect(r.scene?.sounds).toEqual(["jump"]);
    expect(r.scene?.effects).toHaveLength(1);
    expect(r.faults).toHaveLength(2);
    const level = checkLevelScene(
      {
        type: "level",
        width: 1,
        height: 1,
        tiles: [0],
        theme: "meadow",
        background: "sky",
        music: "evil.ogg",
      },
      vocab,
    );
    expect(level.scene).toBeNull();
  });

  it("7. drops non-finite and out-of-bounds numbers and over-cap counts", () => {
    const r = checkFrameScene(
      frame({
        sprites: [
          { id: "a", look: "lumi", x: Infinity, y: 0 },
          { id: "b", look: "lumi", x: 1e9, y: 0 },
          { id: "c", look: "lumi", x: NaN, y: 0 },
        ],
      }),
      vocab,
    );
    expect(r.scene?.sprites).toEqual([]);
    expect(r.faults).toHaveLength(3);
    const many = Array.from({ length: 1200 }, (_, i) => ({
      id: `s${i}`,
      look: "spark",
      x: 0,
      y: 0,
    }));
    const capped = checkFrameScene(frame({ sprites: many }), vocab);
    expect(capped.scene?.sprites).toHaveLength(1000);
    expect(capped.faults).toContain("too many sprites");
  });

  it("8. survives garbage with an empty result and a fault", () => {
    for (const junk of [null, "nonsense", 7, [], { type: "frame", sprites: "x", texts: 5 }]) {
      const r = checkFrameScene(junk, vocab);
      expect(r.scene === null || (r.scene.sprites.length === 0 && r.scene.texts.length === 0)).toBe(
        true,
      );
      expect(r.faults.length).toBeGreaterThan(0);
    }
    expect(
      checkLevelScene({ type: "level", width: 2, height: 2, tiles: [1] }, vocab).scene,
    ).toBeNull();
  });

  it("accepts a good level scene", () => {
    const r = checkLevelScene(
      {
        type: "level",
        width: 2,
        height: 1,
        tiles: [0, 1],
        theme: "meadow",
        background: "sky",
        music: null,
      },
      vocab,
    );
    expect(r.scene?.dark).toBe(false);
    expect(r.faults).toEqual([]);
  });
});
