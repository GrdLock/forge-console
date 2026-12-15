/**
 * Runs a game package on a page: the worker, the library's page host, the Pixi renderer and the
 * pad. Used by the device's game page and by the 2D dev page, so both play a game the same way.
 */
import type { Bundle, InputKind } from "@forge/game-lib";
import { type GameApi, type GameHost, createGameHost, synthesised } from "@forge/game-lib/host";
import { createPadReader } from "./input.ts";
import { type PixiRenderer, createPixiRenderer } from "./renderer.ts";

interface LibraryManifest {
  sounds: Record<string, { file: string; volume?: number }>;
  music: Record<string, { file: string; volume?: number }>;
}

export interface PackagePageOptions {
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
}

export interface PackagePage {
  readonly host: GameHost;
  readonly renderer: PixiRenderer;
  /** Time between animation frames in ms, newest last: for fps measurement. */
  readonly frames: number[];
  readonly info: { fps: number; stepMs: { mean: number; max: number }; faults: number };
}

export async function runPackagePage(options: PackagePageOptions): Promise<PackagePage> {
  const { bundle, libraryUrl } = options;
  const manifest = (await (await fetch(`${libraryUrl}/manifest.json`)).json()) as LibraryManifest;
  const entry = (kind: "sound" | "music", name: string) =>
    (kind === "sound" ? manifest.sounds : manifest.music)[name];
  const renderer = await createPixiRenderer({
    host: options.stage,
    bundle,
    libraryUrl,
    audio: {
      url: (kind, name) => {
        const e = entry(kind, name);
        return e ? `${libraryUrl}/${e.file}` : undefined;
      },
      samples: (kind, name) => synthesised(bundle, kind, name),
      volume: (kind, name) => entry(kind, name)?.volume ?? 1,
    },
  });
  for (const p of renderer.problems) options.debug?.(p);
  const pads = createPadReader(window, options.inputKind);
  pads.onGesture(() => renderer.audio.unlock());

  const info = { fps: 0, stepMs: { mean: 0, max: 0 }, faults: 0 };
  const host = createGameHost({
    worker: options.worker as never,
    bundle,
    renderer,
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
  return { host, renderer, frames, info };
}
