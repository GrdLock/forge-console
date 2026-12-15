import { describe, expect, it } from "vitest";
import type { SceneVocabulary } from "./check.ts";
import { checkFrameScene3d, checkLevelScene3d } from "./check3d.ts";
import { checkFrameScene, checkLevelScene } from "./check.ts";

const vocab: SceneVocabulary = {
  text: { "hud.lap": "Lap {0} of {1}", "name.rufus": "Rufus" },
  looks: new Set(["icon"]),
  sounds: new Set(["go"]),
  music: new Set(["happy-tune"]),
  themes: new Set(),
  backgrounds: new Set(),
  models: new Set(["kart-acorn", "lib:kart", "tree"]),
  environments: new Set(["meadow"]),
};

const road = (n = 4) => ({
  id: "main",
  closed: true,
  n,
  pos: Array.from({ length: n * 3 }, (_, i) => i),
  up: Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)),
  side: Array.from({ length: n * 3 }, (_, i) => (i % 3 === 0 ? 1 : 0)),
  width: Array(n).fill(14),
  surf: Array(n).fill(0),
  edgeL: Array(n).fill(1),
  edgeR: Array(n).fill(1),
  flags: Array(n).fill(0),
});
const level = (over: Record<string, unknown> = {}) => ({
  type: "level3d",
  environment: "meadow",
  roads: [road()],
  parts: [],
  scenery: [{ model: "tree", t: [1, 2, 3, 0, 1, 4, 5, 6, 0, 1] }],
  music: "happy-tune",
  ...over,
});
const text = (over: Record<string, unknown> = {}) => ({
  key: "hud.lap",
  args: [1, 3],
  x: 10,
  y: 10,
  space: "screen",
  anchor: "l",
  size: 30,
  ...over,
});
const obj = (over: Record<string, unknown> = {}) => ({
  id: "p1",
  model: "kart-acorn",
  parts: ["lib:kart"],
  x: 1,
  y: 2,
  z: 3,
  f: [0, 0, 1],
  u: [0, 1, 0],
  ...over,
});
const frame = (over: Record<string, unknown> = {}) => ({
  type: "frame3d",
  tick: 1,
  camera: { x: 0, y: 5, z: -10, tx: 0, ty: 0, tz: 0, fov: 70, roll: 0, shake: 0 },
  objects: [obj()],
  effects: [],
  markers: [],
  engine: { pitch: 1, volume: 0.5 },
  texts: [text()],
  hud: [],
  sounds: [],
  overlay: { fade: 0, dim: 0 },
  minimap: true,
  ...over,
});

describe("the 3D scene boundary (safety layer 4)", () => {
  it("passes a good level and frame", () => {
    expect(checkLevelScene3d(level(), vocab)).toMatchObject({ faults: [] });
    const r = checkFrameScene3d(frame(), vocab);
    expect(r.faults).toEqual([]);
    expect(r.scene?.objects).toHaveLength(1);
  });

  it("drops an object with an unknown model or a part that is not a model", () => {
    const r = checkFrameScene3d(
      frame({
        objects: [obj({ model: "nope" }), obj({ id: "q", parts: ["lib:evil"] }), obj({ id: "r" })],
      }),
      vocab,
    );
    expect(r.scene?.objects.map((o) => o.id)).toEqual(["r"]);
    expect(r.faults.length).toBe(2);
  });

  it("refuses an unknown environment, an unknown model in scenery, an unknown music", () => {
    expect(checkLevelScene3d(level({ environment: "x" }), vocab).scene).toBeNull();
    expect(checkLevelScene3d(level({ music: "evil" }), vocab).scene).toBeNull();
    const r = checkLevelScene3d(level({ scenery: [{ model: "nope", t: [0, 0, 0, 0, 1] }] }), vocab);
    expect(r.scene?.scenery).toEqual([]);
    expect(r.faults).toContain("bad scenery");
  });

  it("takes a level's look by name only: a time of day and a surface kind", () => {
    const ok = checkLevelScene3d(level({ look: { time: 0.8, ground: "sand" } }), vocab);
    expect(ok.scene?.look).toEqual({ time: 0.8, ground: "sand" });
    expect(ok.faults).toEqual([]);
    expect(checkLevelScene3d(level(), vocab).scene).not.toHaveProperty("look");
    for (const look of [
      { ground: "lava" },
      { ground: "../../etc/passwd" },
      { time: 2 },
      { time: "noon" },
      { texture: "http://x/y.png" },
      "grass",
    ]) {
      const r = checkLevelScene3d(level({ look }), vocab);
      expect(r.faults).toContain("bad level look");
      // a bad word never reaches the renderer
      expect(JSON.stringify(r.scene?.look ?? {})).not.toMatch(/lava|etc|http|noon/);
    }
  });

  it("drops text that is not a known key, and string or unknown-key arguments", () => {
    const r = checkFrameScene3d(
      frame({
        texts: [
          text({ key: "Hello there" }),
          text({ args: ["3"] }),
          text({ args: [{ key: "x" }] }),
          text(),
        ],
      }),
      vocab,
    );
    expect(r.scene?.texts).toHaveLength(1);
    expect(r.faults.length).toBe(3);
  });

  it("drops a sound, an effect, a hud look and a marker that are not allowed", () => {
    const r = checkFrameScene3d(
      frame({
        sounds: ["go", "evil"],
        effects: [
          { name: "boost", x: 0, y: 0, z: 0 },
          { name: "meteor", x: 0, y: 0, z: 0 },
        ],
        hud: [
          { look: "icon", x: 1, y: 1 },
          { look: "evil", x: 1, y: 1 },
        ],
        markers: [
          { road: 0, s: 1, lat: 0, color: "#ff0000", player: true },
          { road: 0, s: 1, lat: 0, color: "red", player: false },
        ],
      }),
      vocab,
    );
    expect(r.scene?.sounds).toEqual(["go"]);
    expect(r.scene?.effects).toHaveLength(1);
    expect(r.scene?.hud).toHaveLength(1);
    expect(r.scene?.markers).toHaveLength(1);
    expect(r.faults.length).toBe(4);
  });

  it("drops non-finite and out-of-bounds numbers", () => {
    const r = checkFrameScene3d(
      frame({
        objects: [
          obj({ x: Number.NaN }),
          obj({ id: "b", y: 1e9 }),
          obj({ id: "c", scale: 0 }),
          obj({ id: "d" }),
        ],
        camera: { x: 0, y: 5, z: -10, tx: 0, ty: 0, tz: 0, fov: 500, roll: 0, shake: 0 },
      }),
      vocab,
    );
    expect(r.scene?.objects.map((o) => o.id)).toEqual(["d"]);
    expect(r.scene?.camera.fov).toBe(60);
    expect(r.faults.length).toBe(4);
  });

  it("caps objects, effects and scenery, and refuses a broken road", () => {
    const many = Array.from({ length: 400 }, (_, i) => obj({ id: `o${i}` }));
    expect(checkFrameScene3d(frame({ objects: many }), vocab).scene?.objects).toHaveLength(300);
    const bad = road();
    (bad.pos as number[]).pop();
    expect(checkLevelScene3d(level({ roads: [bad] }), vocab).scene).toBeNull();
    const huge = { model: "tree", t: Array(5 * 30001).fill(1) };
    expect(checkLevelScene3d(level({ scenery: [huge] }), vocab).faults).toContain(
      "too much scenery",
    );
  });

  it("garbage gives no scene and a fault", () => {
    for (const junk of [null, "x", 3, [], { type: "frame3d", camera: 5 }]) {
      expect(checkFrameScene3d(junk, vocab).faults.length).toBeGreaterThan(0);
    }
    expect(checkLevelScene3d(null, vocab).scene).toBeNull();
  });

  it("a 2D checker refuses 3D scenes and the other way round", () => {
    expect(checkFrameScene(frame(), vocab).scene).toBeNull();
    expect(checkLevelScene(level(), vocab).scene).toBeNull();
    expect(checkFrameScene3d({ type: "frame", camera: {} }, vocab).scene).toBeNull();
    expect(checkLevelScene3d({ type: "level" }, vocab).scene).toBeNull();
  });
});

describe("a general game's 3D world (session 14b)", () => {
  const block = { x: 0, y: 1, z: 0, w: 2, h: 2, d: 2 };
  it("passes blocks, ramps and a ground grid, and drops bad ones with a fault", () => {
    const good = checkLevelScene3d(
      level({
        blocks: [{ ...block, surface: "wood", tint: "#aa8844", ramp: "east" }],
        ground: {
          w: 10,
          d: 10,
          cols: 2,
          palette: [{ surface: "grass" }, {}],
          cells: [0, 1, -1, 0],
        },
      }),
      vocab,
    );
    expect(good.faults).toEqual([]);
    expect(good.scene?.blocks?.[0]).toMatchObject({ ramp: "east", surface: "wood" });
    expect(good.scene?.ground?.cells).toEqual([0, 1, -1, 0]);
    for (const bad of [
      { ...block, ramp: "up" },
      { ...block, surface: "lava" },
      { ...block, w: 0 },
      { ...block, tint: "red" },
      { ...block, x: Infinity },
    ]) {
      const r = checkLevelScene3d(level({ blocks: [bad, block] }), vocab);
      expect(r.faults).toEqual(["bad block"]);
      expect(r.scene?.blocks).toHaveLength(1);
    }
    const over = checkLevelScene3d(level({ blocks: new Array(2100).fill(block) }), vocab);
    expect(over.scene?.blocks).toHaveLength(2000);
    expect(over.faults.length).toBeGreaterThan(0);
    for (const cells of [[0, 2, 0, 0], [0, 1, 0], ["hi"], new Array(7000).fill(0)]) {
      const r = checkLevelScene3d(
        level({ ground: { w: 10, d: 10, cols: 2, palette: [{}, {}], cells } }),
        vocab,
      );
      expect(r.faults).toEqual(["bad ground cells"]);
      expect(r.scene?.ground).toEqual({ w: 10, d: 10 });
    }
  });
});
