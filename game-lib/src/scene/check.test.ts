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
          { name: "kaboom", x: 0, y: 0 },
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

  describe("the top-down view, lights and typed text", () => {
    const level = (over: Record<string, unknown> = {}) => ({
      type: "level",
      width: 2,
      height: 1,
      tiles: [0, 1],
      theme: "meadow",
      background: "sky",
      music: null,
      ...over,
    });

    it("a level without a view is a side view, unchanged", () => {
      const r = checkLevelScene(level(), vocab);
      expect(r.scene).not.toBeNull();
      expect("view" in (r.scene ?? {})).toBe(false);
    });

    it("accepts a top view and refuses an unknown one", () => {
      expect(checkLevelScene(level({ view: "top" }), vocab).scene?.view).toBe("top");
      const bad = checkLevelScene(level({ view: "iso" }), vocab);
      expect(bad.scene).toBeNull();
      expect(bad.faults).toContain("unknown view");
    });

    it("refuses a tile code over the top-down maximum in a top view only", () => {
      expect(checkLevelScene(level({ view: "top", tiles: [0, 64] }), vocab).scene).toBeNull();
      expect(checkLevelScene(level({ tiles: [0, 64] }), vocab).scene).not.toBeNull();
    });

    it("drops and counts bad lights, and caps the list at 16", () => {
      const lights = [
        { x: 1, y: 1, r: 3, flicker: 0.5 },
        { x: 1, y: 1, r: 99 },
        { x: "a", y: 1, r: 2 },
        ...Array.from({ length: 20 }, () => ({ x: 2, y: 2, r: 2 })),
      ];
      const r = checkFrameScene(frame({ overlay: { fade: 0, dim: 0.5, lights } }), vocab);
      expect(r.scene?.overlay.lights).toHaveLength(14);
      expect(r.faults.length).toBeGreaterThanOrEqual(3);
    });

    it("typed and wrapped text: integers in range, otherwise dropped", () => {
      const ok = checkFrameScene(frame({ texts: [text({ chars: 5, wrap: 600 })] }), vocab);
      expect(ok.scene?.texts[0]?.chars).toBe(5);
      for (const over of [
        { chars: 1.5 },
        { chars: -1 },
        { wrap: 10 },
        { wrap: 5000 },
        { wrap: "x" },
      ]) {
        const r = checkFrameScene(frame({ texts: [text(over)] }), vocab);
        expect(r.scene?.texts).toEqual([]);
        expect(r.faults).toHaveLength(1);
      }
    });

    it("typing and wrapping only cut a text taken from the table", () => {
      // a hostile line still has to name a key; the words always come from the screened table
      const r = checkFrameScene(frame({ texts: [text({ key: "not a key", chars: 3 })] }), vocab);
      expect(r.scene?.texts).toEqual([]);
    });

    it("accepts the new effects and refuses unknown ones", () => {
      const e = (name: string) => ({ name, x: 1, y: 1 });
      const r = checkFrameScene(
        frame({ effects: [e("leaves"), e("ripple"), e("gust"), e("bomb")] }),
        vocab,
      );
      expect(r.scene?.effects).toHaveLength(3);
    });
  });

  describe("the shooter's additions (session 13b)", () => {
    const level = (over: Record<string, unknown> = {}) => ({
      type: "level",
      width: 4,
      height: 2,
      tiles: [0, 1, 2, 47, 3, 4, 5, 6],
      theme: "meadow",
      background: "sky",
      music: null,
      dark: false,
      ...over,
    });

    it("takes an aerial view with codes up to its maximum", () => {
      const r = checkLevelScene(level({ view: "aerial" }), vocab);
      expect(r.faults).toEqual([]);
      expect(r.scene?.view).toBe("aerial");
    });

    it("refuses an aerial code over the maximum and an unknown view", () => {
      expect(
        checkLevelScene(level({ view: "aerial", tiles: [0, 1, 2, 48, 3, 4, 5, 6] }), vocab).scene,
      ).toBeNull();
      expect(checkLevelScene(level({ view: "sideways" }), vocab).scene).toBeNull();
    });

    it("leaves side and top levels as they were", () => {
      expect(checkLevelScene(level(), vocab).scene?.view).toBeUndefined();
      expect(checkLevelScene(level({ view: "top" }), vocab).scene?.view).toBe("top");
    });

    it("passes bullets of known looks", () => {
      const r = checkFrameScene(frame({ bullets: [{ look: "spark", xy: [1, 2, 3, 4] }] }), vocab);
      expect(r.faults).toEqual([]);
      expect(r.scene?.bullets).toEqual([{ look: "spark", xy: [1, 2, 3, 4] }]);
    });

    it("drops and counts bad bullet groups", () => {
      for (const g of [
        { look: "nope", xy: [1, 2] },
        { look: "spark", xy: [1, 2, 3] },
        { look: "spark", xy: [1, Number.NaN] },
        { look: "spark", xy: [1, 9999] },
        { look: "spark", xy: ["1", "2"] },
        { look: "spark" },
        { look: "spark", xy: [1, 2], ang: [1, 2] },
        { look: "spark", xy: [1, 2], ang: [99] },
        "spark",
      ]) {
        const r = checkFrameScene(frame({ bullets: [g] }), vocab);
        expect(r.scene?.bullets).toBeUndefined();
        expect(r.faults).toHaveLength(1);
      }
    });

    it("passes a turn per bullet", () => {
      const r = checkFrameScene(
        frame({ bullets: [{ look: "spark", xy: [1, 2, 3, 4], ang: [0, 1.5] }] }),
        vocab,
      );
      expect(r.faults).toEqual([]);
      expect(r.scene?.bullets?.[0]?.ang).toEqual([0, 1.5]);
    });

    it("caps bullet groups and positions, counting what it drops", () => {
      const many = Array.from({ length: 20 }, () => ({ look: "spark", xy: [1, 1] }));
      const r = checkFrameScene(frame({ bullets: many }), vocab);
      expect(r.scene?.bullets).toHaveLength(16);
      expect(r.faults).toContain("too many bulletGroups");
      const xy = Array.from({ length: 2000 * 2 }, () => 1);
      const r2 = checkFrameScene(frame({ bullets: [{ look: "spark", xy }] }), vocab);
      expect(r2.scene?.bullets?.[0]?.xy).toHaveLength(1600 * 2);
      expect(r2.faults).toContain("too many bullets");
    });

    it("checks a sprite's flash and lift", () => {
      const sp = (over: Record<string, unknown>) => ({
        id: "a",
        look: "lumi",
        x: 1,
        y: 1,
        ...over,
      });
      const ok = checkFrameScene(frame({ sprites: [sp({ flash: 0.5, lift: 3 })] }), vocab);
      expect(ok.faults).toEqual([]);
      for (const over of [{ flash: 2 }, { flash: -0.1 }, { lift: 7 }, { lift: "high" }]) {
        const r = checkFrameScene(frame({ sprites: [sp(over)] }), vocab);
        expect(r.scene?.sprites).toEqual([]);
        expect(r.faults).toHaveLength(1);
      }
    });

    it("accepts the shooter's effects", () => {
      const names = ["boom", "boom-big", "spark", "shock", "gears", "smoke", "streak"];
      const r = checkFrameScene(
        frame({ effects: names.map((name) => ({ name, x: 1, y: 1 })) }),
        vocab,
      );
      expect(r.scene?.effects).toHaveLength(7);
      expect(r.faults).toEqual([]);
    });
  });
});
