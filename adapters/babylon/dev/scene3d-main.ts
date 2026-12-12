/**
 * The 3D scene harness: runs the game library's racing runtime on the page's main thread with
 * the library's own test fixture (tracks a, b and c) and draws it with the scene renderer, using
 * the small models and environments in demo/. For looking at the renderer without a game
 * package. `?track=a|b|c`, `&env=env|env-snow|env-night`, `&stress=30000` adds that many extra
 * scenery instances, `&drive=1` steers with the keyboard instead of the game's pilot.
 */
import type { Bundle } from "@forge/game-lib";
import { Engine } from "@babylonjs/core/Engines/engine.js";
import { createRacingRuntime } from "../../../game-lib/src/racing/runtime.ts";
import { fixtureContext } from "../../../game-lib/src/racing/fixture.ts";
import type { RenderFrame3D } from "../src/scene3d/lib.ts";
import { createSceneRenderer3d, type OverlayContext } from "../src/scene3d/index.ts";
import { createPadReader } from "../src/input/pad-reader.ts";
import environments from "./demo/environments.json";
import models from "./demo/models.json";
import { createTools3d, sleep } from "./tools3d.ts";

const params = new URLSearchParams(location.search);
const stage = document.querySelector<HTMLElement>("#stage")!;
const debug = document.querySelector<HTMLElement>("#debug")!;

const canvas = document.createElement("canvas");
canvas.width = 1280;
canvas.height = 720;
const layer = document.createElement("canvas");
layer.width = 1280;
layer.height = 720;
layer.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
stage.append(canvas, layer);
const fit = () => {
  const k = Math.min(innerWidth / 1280, innerHeight / 720);
  stage.style.transform = `translate(-50%, -50%) scale(${k})`;
};
addEventListener("resize", fit);
fit();

const engine = new Engine(canvas, true, { adaptToDeviceRatio: false, antialias: true });
engine.setSize(1280, 720);
const library = (await (await fetch("/library/manifest.json")).json()) as never;

const bundle = {
  manifest: {
    data: {
      "models.json": { schema: "models" },
      "environments.json": { schema: "environments" },
    },
  },
  data: { "models.json": models, "environments.json": environments },
} as unknown as Bundle;

const renderer = createSceneRenderer3d({
  engine,
  overlay: layer.getContext("2d") as unknown as OverlayContext,
  bundle,
  library: { baseUrl: "/library", manifest: library },
});

// ---- the game: the library's racing runtime on the fixture, stepped at 60 Hz ----------------------
const runtime = createRacingRuntime(fixtureContext());
const track = params.get("track") ?? "a";
const envName = params.get("env") ?? "env";
const stress = Number(params.get("stress") ?? 0);
runtime.test.start(track, { seed: 1 });
const pads = createPadReader();
const drive = params.get("drive") === "1";

/** Extra scenery for the speed test: `count` trees, pines and rocks scattered round the track. */
function stressBatches(count: number): { model: string; t: number[] }[] {
  const out = ["tree", "pine", "rock"].map((model) => ({ model, t: [] as number[] }));
  let seed = 7;
  const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < count; i++) {
    const b = out[i % 3]!;
    b.t.push((rand() - 0.5) * 1800, 0, (rand() - 0.2) * 1600, rand() * 360, 0.8 + rand() * 0.9);
  }
  return out;
}

const resolveTexts = (frame: Record<string, unknown>): RenderFrame3D => {
  const texts = (frame.texts as { key: string; args?: unknown[] }[]).map((t) => ({
    ...t,
    text: [t.key, ...(t.args ?? [])].join(" "),
  }));
  return { ...frame, texts } as unknown as RenderFrame3D;
};

let acc = 0;
let last = performance.now();
const stepMs: number[] = [];
const loop = (now: number): void => {
  acc += Math.min(100, now - last);
  last = now;
  while (acc >= 1000 / 60) {
    acc -= 1000 / 60;
    const t0 = performance.now();
    const out = runtime.step(drive ? pads.read() : runtime.test.pilot());
    stepMs.push(performance.now() - t0);
    if (stepMs.length > 600) stepMs.shift();
    for (const scene of out.scenes) {
      if (scene.type === "level3d") {
        renderer.showLevel({
          ...scene,
          environment: envName,
          scenery: stress > 0 ? [...scene.scenery, ...stressBatches(stress)] : scene.scenery,
        });
      } else if (scene.type === "frame3d") {
        renderer.showFrame(resolveTexts(scene as unknown as Record<string, unknown>));
      }
    }
  }
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

const tools = createTools3d({ renderer, canvas, overlay: layer });
setInterval(() => {
  const s = renderer.stats;
  const mean = stepMs.reduce((a, b) => a + b, 0) / Math.max(1, stepMs.length);
  debug.textContent =
    `render ${s.renderMs.toFixed(1)} ms  sim ${mean.toFixed(2)} ms  objects ${s.objects}` +
    `  scenery ${s.sceneryMeshes}  effects ${s.effects}  tris ${s.level?.triangles ?? 0}`;
}, 500);

Object.assign(window, { __scene3d: { renderer, runtime, tools, sleep } });
