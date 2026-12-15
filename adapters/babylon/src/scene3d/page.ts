/**
 * Runs a 3D game package on a page: the worker, the library's page host, the Babylon scene
 * renderer and the pad. Used by the device's game page and by the dev page, so both play a game
 * the same way. The 3D twin of the 2D adapter's `runPackagePage`.
 */
import type { Bundle, InputKind } from "@forge/game-lib";
import { type GameApi, type GameHost, createGameHost, synthesised } from "@forge/game-lib/host";
import { Engine } from "@babylonjs/core/Engines/engine.js";
import { createPadReader } from "../input/pad-reader.ts";
import { type LibraryManifest } from "../library/manifest.ts";
import { createAudio3d } from "./audio.ts";
import { type Quality, type SceneRenderer3d, createSceneRenderer3d } from "./renderer.ts";
import type { Tier, TierSettings } from "./quality.ts";
import { OVERLAY_H, OVERLAY_W } from "./overlay-layout.ts";
import type { OverlayContext } from "./overlay.ts";

export interface PackagePage3dOptions {
  readonly stage: HTMLElement;
  readonly bundle: Bundle;
  /** Where the built-in library is served (`/library`). */
  readonly libraryUrl: string;
  readonly worker: Worker;
  readonly api: GameApi;
  readonly saved: unknown;
  readonly seed?: number;
  readonly assist?: boolean;
  /** Play the game's gentle setting (the shell says so in kid mode). */
  readonly gentle?: boolean;
  /** Open the bot's test interface. Only a page whose host allowed the test hook passes true. */
  readonly testBridge?: boolean;
  /** The input hints name before anything is pressed (the device page: "device"). */
  readonly inputKind?: InputKind;
  /** Called when the host says the game has stopped (a worker failure, say). */
  readonly onStopped?: (message: string) => void;
  /** Dev log lines: why a game stopped, how long a level took to build. Never shown to a player. */
  readonly debug?: (line: string) => void;
  /** `low` for weak GPUs (fewer particles, no weather), `high` for the best look. */
  readonly quality?: Quality;
  /** Overrides of the tier's settings, for tuning (the dev page's `?x=` parameter). */
  readonly settings?: Partial<TierSettings>;
  /** The look tier to start at (default Medium). */
  readonly tier?: Tier;
  /** Step down by itself when frames take too long (the device's setting). */
  readonly autoTier?: boolean;
}

export interface PackagePage3d {
  readonly host: GameHost;
  readonly renderer: SceneRenderer3d;
  readonly canvas: HTMLCanvasElement;
  /** Time between animation frames in ms, newest last: for fps measurement. */
  readonly frames: number[];
  readonly info: { fps: number; stepMs: { mean: number; max: number }; faults: number };
}

export async function runPackagePage3d(options: PackagePage3dOptions): Promise<PackagePage3d> {
  const { bundle, libraryUrl, stage } = options;
  // Until the first frame is drawn (loading the library, compiling shaders, building the world)
  // the page shows a soft sky with three bouncing dots, so it is never a flat colour. No words:
  // only the game's own screened text may reach the screen.
  stage.style.position = stage.style.position || "relative";
  const loading = document.createElement("div");
  loading.style.cssText =
    "position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;" +
    "gap:22px;background:linear-gradient(#8fd0ff,#dff2ff 70%,#bfe8a8)";
  loading.innerHTML =
    "<style>@keyframes forge-bounce{0%,80%,100%{transform:translateY(0);opacity:.55}" +
    "40%{transform:translateY(-26px);opacity:1}}</style>" +
    [0, 1, 2]
      .map(
        (i) =>
          `<i style="width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 4px 0 #4a8fc4;` +
          `animation:forge-bounce 1.1s ${i * 0.16}s infinite ease-in-out"></i>`,
      )
      .join("");
  stage.append(loading);
  const manifest = (await (await fetch(`${libraryUrl}/manifest.json`)).json()) as LibraryManifest;
  const entry = (kind: "sound" | "music", name: string) =>
    (kind === "sound" ? manifest.sounds : manifest.music)[name];

  const canvas = document.createElement("canvas");
  canvas.width = OVERLAY_W;
  canvas.height = OVERLAY_H;
  canvas.style.display = "block";
  const layer = document.createElement("canvas");
  layer.width = OVERLAY_W;
  layer.height = OVERLAY_H;
  layer.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
  stage.style.position = stage.style.position || "relative";
  stage.append(canvas, layer);
  const engine = new Engine(canvas, true, {
    adaptToDeviceRatio: false,
    antialias: true,
    powerPreference: "high-performance",
  });
  engine.setSize(OVERLAY_W, OVERLAY_H);

  const audio = createAudio3d({
    url: (kind, name) => {
      const e = entry(kind, name);
      return e ? `${libraryUrl}/${e.file}` : undefined;
    },
    samples: (kind, name) => synthesised(bundle, kind, name),
    volume: (kind, name) => entry(kind, name)?.volume ?? 1,
  });
  const renderer = createSceneRenderer3d({
    engine,
    overlay: layer.getContext("2d") as unknown as OverlayContext,
    bundle,
    audio,
    library: { baseUrl: libraryUrl, manifest },
    ...(options.quality ? { quality: options.quality } : {}),
    ...(options.tier ? { tier: options.tier } : {}),
    ...(options.settings ? { settings: options.settings } : {}),
    ...(options.autoTier ? { autoTier: true } : {}),
    onTier: (t, why) => options.debug?.(`look tier now ${t} (${why})`),
  });
  const pads = createPadReader(window, options.inputKind);
  pads.onGesture(() => audio.unlock());

  const info = { fps: 0, stepMs: { mean: 0, max: 0 }, faults: 0 };
  const host = createGameHost({
    worker: options.worker as never,
    bundle,
    renderer: {
      showLevel: (scene: Parameters<typeof renderer.showLevel>[0]) => renderer.showLevel(scene),
      showFrame: (frame: Parameters<typeof renderer.showFrame>[0]) => {
        renderer.showFrame(frame);
        loading.remove();
      },
    },
    api: options.api,
    clock: {
      now: () => performance.now(),
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (h) => clearInterval(h as number),
    },
    visible: () => document.visibilityState === "visible",
    testBridge: options.testBridge === true,
    seed: options.seed ?? Math.floor(Math.random() * 1e9),
    saved: options.saved,
    assist: { invulnerable: options.assist === true },
    gentle: options.gentle === true,
    inputKind: () => pads.kind,
    ...(options.debug ? { debug: options.debug } : {}),
    onStats: (s) => {
      info.faults = s.faults;
      info.stepMs = s.stepMs;
    },
  });

  const frames: number[] = [];
  let last = performance.now();
  let counted = 0;
  let fpsAt = last;
  const tick = (now: number): void => {
    frames.push(now - last);
    if (frames.length > 40000) frames.splice(0, 10000);
    last = now;
    if (host.running) host.sendInput(pads.read());
    counted++;
    if (now - fpsAt > 500) {
      info.fps = (counted * 1000) / (now - fpsAt);
      counted = 0;
      fpsAt = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { host, renderer, canvas, frames, info };
}
