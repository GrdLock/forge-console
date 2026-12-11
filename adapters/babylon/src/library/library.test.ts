/** The built-in library in the adapter: models, sounds, and the kit's default feedback. */
import { Document, WebIO } from "@gltf-transform/core";
import { SAMPLES, TEMPLATES } from "@forge/game-kit";
import { afterEach, describe, expect, it } from "vitest";
import { LoadAssetContainerAsync, NullEngine, Scene } from "../babylon.ts";
import type { SoundPlayer } from "../audio.ts";
import type { RunningGame } from "../game.ts";
import { run, startTestGame } from "../testing/harness.ts";
import { type LibraryManifest, fileUrl, libraryName } from "./manifest.ts";
import { animationsOf, fitScale, loadModelLibrary, modelLibraryFrom } from "./models.ts";
import { createLibrarySound } from "./sounds.ts";

/** A 1 × 2 × 1 box standing 3 m off the origin, with two clips. */
async function boxGlb(): Promise<Uint8Array> {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const p = [
    [-0.5, 3, -0.5],
    [0.5, 3, -0.5],
    [0.5, 5, -0.5],
    [-0.5, 5, 0.5],
  ].flat();
  const position = doc
    .createAccessor()
    .setType("VEC3")
    .setArray(new Float32Array(p))
    .setBuffer(buffer);
  const indices = doc
    .createAccessor()
    .setType("SCALAR")
    .setArray(new Uint16Array([0, 1, 2, 0, 2, 3]))
    .setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute("POSITION", position).setIndices(indices);
  const node = doc.createNode("box").setMesh(doc.createMesh("box").addPrimitive(prim));
  doc.createScene("scene").addChild(node);
  for (const name of ["Idle", "Run", "Extra"]) {
    const times = doc
      .createAccessor()
      .setType("SCALAR")
      .setArray(new Float32Array([0, 1]))
      .setBuffer(buffer);
    const values = doc
      .createAccessor()
      .setType("VEC3")
      .setArray(new Float32Array([0, 0, 0, 0, 0.1, 0]))
      .setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(times).setOutput(values);
    const channel = doc
      .createAnimationChannel()
      .setTargetNode(node)
      .setTargetPath("translation")
      .setSampler(sampler);
    doc.createAnimation(name).addSampler(sampler).addChannel(channel);
  }
  return new WebIO().writeBinary(doc);
}

const MANIFEST: LibraryManifest = {
  version: 1,
  models: {
    box: { file: "models/box.glb", source: "test", animations: { idle: "Idle", move: "Run" } },
  },
  sounds: { ding: { file: "sounds/ding.ogg", source: "test" } },
  music: { tune: { file: "music/tune.ogg", source: "test" } },
};

async function boxLibrary(scene: Scene) {
  const container = await LoadAssetContainerAsync(await boxGlb(), scene, {
    pluginExtension: ".glb",
  });
  return modelLibraryFrom(new Map([["box", { entry: MANIFEST.models.box!, container }]]));
}

describe("manifest helpers", () => {
  it("reads library names and joins URLs", () => {
    expect(libraryName("lib:cat")).toBe("cat");
    expect(libraryName("gen:abc")).toBeUndefined();
    expect(fileUrl("/library/", "/models/cat.glb")).toBe("/library/models/cat.glb");
  });
});

describe("model library", () => {
  it("fits a copy to the height asked for, feet on the ground, centred", async () => {
    const scene = new Scene(new NullEngine());
    const library = await boxLibrary(scene);
    const model = library.model("lib:box", 1.6, scene)!;
    model.computeWorldMatrix(true);
    const { min, max } = model.getHierarchyBoundingVectors(true);
    expect(max.y - min.y).toBeCloseTo(1.6, 3);
    expect(min.y).toBeCloseTo(0, 3);
    expect((min.x + max.x) / 2).toBeCloseTo(0, 3);
    scene.dispose();
  });

  it("fills a level object's box: as tall, turned and stretched to its long side", async () => {
    const scene = new Scene(new NullEngine());
    const library = await boxLibrary(scene);
    // The box model is 1 × 2 × 1; a 2 × 1 × 6 wall wants it half as tall and stretched.
    const model = library.model("lib:box", [2, 1, 6], scene)!;
    model.computeWorldMatrix(true);
    const { min, max } = model.getHierarchyBoundingVectors(true);
    expect(max.y - min.y).toBeCloseTo(1, 3);
    expect(max.x - min.x).toBeCloseTo(2, 3);
    expect(max.z - min.z).toBeCloseTo(6, 3);
    expect((min.x + max.x) / 2).toBeCloseTo(0, 3);
    expect((min.z + max.z) / 2).toBeCloseTo(0, 3);
    scene.dispose();
  });

  it("fit rules: longest side for a size, box height plus a quarter turn for a box", () => {
    // A flat pad 2 wide, 0.2 tall: size 1 makes it 1 wide, not 10.
    expect(fitScale([2, 0.2, 1], 1).scale).toEqual([0.5, 0.5, 0.5]);
    // An arch wide in x, placed in a box long in z, turns and spans the box.
    const arch = fitScale([1.5, 1, 0.3], [2, 3, 8]);
    expect(arch.turn).toBe(true);
    expect(arch.scale[1]).toBe(3);
    expect(arch.scale[0] * 1.5).toBeCloseTo(8, 6); // model x becomes world z
    // A palm whose crown is wider than its trunk box keeps its shape.
    expect(fitScale([1, 1.4, 1], [1, 7, 1]).scale).toEqual([5, 5, 5]);
  });

  it("renames mapped clips to the kit's names and leaves the rest out", async () => {
    const scene = new Scene(new NullEngine());
    const library = await boxLibrary(scene);
    const a = library.model("lib:box", 1, scene)!;
    const b = library.model("lib:box", 1, scene)!;
    expect(
      animationsOf(a)
        .map((g) => g.name)
        .sort(),
    ).toEqual(["idle", "move"]);
    expect(animationsOf(a)[0]).not.toBe(animationsOf(b)[0]); // each copy has its own
    scene.dispose();
  });

  it("knows nothing else: placeholders stand in", async () => {
    const scene = new Scene(new NullEngine());
    const library = await boxLibrary(scene);
    expect(library.model("lib:cat", 1, scene)).toBeNull();
    expect(library.model("gen:box", 1, scene)).toBeNull();
    scene.dispose();
  });

  it("a file that won't load is reported and shown as a placeholder", async () => {
    const scene = new Scene(new NullEngine());
    const library = await loadModelLibrary(
      scene,
      { player: { model: "lib:box" } },
      {
        baseUrl: "http://127.0.0.1:9/none",
        manifest: MANIFEST,
      },
    );
    expect([...library.failed.keys()]).toEqual(["box"]);
    expect(library.model("lib:box", 1, scene)).toBeNull();
    scene.dispose();
  });
});

describe("a game with library models", () => {
  let game: RunningGame | null = null;
  afterEach(() => {
    game?.dispose();
    game = null;
  });

  it("shows models on the player, entities and level objects, and animates them", async () => {
    const json = structuredClone(SAMPLES["cat-cloud-jump"]) as {
      player: { model: string };
      level: { id: string; model?: string }[];
      entities: { model?: string }[];
    };
    json.player.model = "lib:box";
    for (const e of json.entities) e.model = "lib:box";
    json.level.find((o) => o.id === "flag")!.model = "lib:box";
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const assets = await boxLibrary(scene);
    game = await startTestGame(json, { engine, scene, assets } as never);
    run(game, 30);

    const flag = game.node("flag")!;
    expect((flag as unknown as { isVisible: boolean }).isVisible).toBe(false);
    expect(flag.getChildren()[0]!.metadata).toMatchObject({ forgeLibrary: "box" });

    const fish = game.node("fish-1") ?? game.node("fish")!;
    const model = fish.getChildren()[0]!;
    const groups = animationsOf(model as never);
    expect(groups.find((g) => g.name === "move")?.isPlaying).toBe(true);
  });
});

describe("feedback", () => {
  let game: RunningGame | null = null;
  afterEach(() => {
    game?.dispose();
    game = null;
  });

  function spySound() {
    const played: string[] = [];
    const sound: SoundPlayer = { play: (s) => played.push(s), music: () => {}, dispose: () => {} };
    return { played, sound };
  }

  it("plays the kit's sounds for collecting, jumping and starting", async () => {
    const { played, sound } = spySound();
    game = await startTestGame(TEMPLATES["platformer-3d"], { sound });
    run(game, 60);
    game.placePlayer([0, 1, 2]);
    run(game, 3);
    expect(played).toContain("lib:go");
    expect(played).toContain("lib:pickup");
  });

  it("can be turned off", async () => {
    const { played, sound } = spySound();
    game = await startTestGame(TEMPLATES["platformer-3d"], { sound, feedback: false });
    run(game, 60);
    game.placePlayer([0, 1, 2]);
    run(game, 3);
    expect(played).toEqual([]);
  });
});

describe("library sounds", () => {
  function fakeAudio() {
    const started: string[] = [];
    const ctx = {
      state: "running",
      currentTime: 0,
      destination: {},
      createGain: () => ({
        gain: {
          value: 1,
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          cancelScheduledValues() {},
        },
        connect: (n: unknown) => n,
      }),
      createBufferSource: () => {
        const src = {
          buffer: null as unknown,
          loop: false,
          connect: (n: unknown) => n,
          start: () =>
            started.push(`${(src.buffer as { name: string }).name}${src.loop ? " (loop)" : ""}`),
          stop: () => {},
        };
        return src;
      },
      decodeAudioData: async (data: ArrayBuffer) => ({ name: new TextDecoder().decode(data) }),
      resume: async () => {},
      close: async () => {},
    };
    return { ctx, started };
  }

  it("plays loaded sounds and loops music; unknown sounds fall back", async () => {
    const { ctx, started } = fakeAudio();
    const fallback: string[] = [];
    const player = createLibrarySound({
      baseUrl: "/lib",
      manifest: MANIFEST,
      context: () => ctx as never,
      fetch: (async (url: string) => new Response(url.split("/").pop())) as never,
      fallback: { play: (s) => fallback.push(s), music: () => {}, dispose: () => {} },
    });
    await player.preload({
      world: { music: "lib:tune" },
      rules: [{ do: [{ sound: "lib:ding" }] }],
    });
    player.play("lib:ding");
    player.play("lib:boing");
    player.music("lib:tune");
    player.music("lib:tune"); // already playing: no restart
    expect(started).toEqual(["ding.ogg", "tune.ogg (loop)"]);
    expect(fallback).toEqual(["lib:boing"]);
    player.dispose();
  });
});
