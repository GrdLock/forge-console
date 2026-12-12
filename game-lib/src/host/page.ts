/**
 * The page side of a game: starts the worker, sends input, checks everything that comes back
 * (safety layer 4), watches the worker (layer 6) and gives the adapter checked scenes with the
 * words filled in. Typed against small interfaces, never DOM types, so it runs in tests.
 */
import { BUILTIN_MODELS, BUILTIN_MUSIC, BUILTIN_SOUNDS } from "../audio/library.ts";
import type { PadState } from "../core/input.ts";
import type { Bundle } from "../package/schema.ts";
import { PACKAGE_LIMITS } from "../package/limits.ts";
import { type SceneVocabulary, checkFrameScene, checkLevelScene } from "../scene/check.ts";
import { checkFrameScene3d, checkLevelScene3d } from "../scene/check3d.ts";
import type { LevelScene, RenderFrame } from "../scene/protocol.ts";
import type { LevelScene3D, RenderFrame3D } from "../scene/protocol3d.ts";
import { type TextArg, formatText } from "../text/table.ts";
import type { InputKind } from "../core/buttons.ts";
import { type AssistSettings, type StartMessage, parseWorkerMessage } from "./messages.ts";

export interface WorkerPort {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface SceneRenderer {
  showLevel(scene: LevelScene): void;
  showFrame(frame: RenderFrame): void;
}

/** What a 3D adapter gives the host (the manifest's `dimension` says which one is in use). */
export interface SceneRenderer3D {
  showLevel(scene: LevelScene3D): void;
  showFrame(frame: RenderFrame3D): void;
}

export interface GameApi {
  ready(): void;
  save(data: unknown): void;
  exit(reason: "quit" | "error", message?: string): void;
}

export interface Clock {
  now(): number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export const HOST_LIMITS = {
  /** No frame for this long while visible: the worker is dead or stuck. */
  silenceMs: 500,
  /** More faults than this in a play ends it. */
  maxFaults: 600,
} as const;

export interface GameHostOptions {
  readonly worker: WorkerPort;
  readonly bundle: Bundle;
  readonly renderer: SceneRenderer | SceneRenderer3D;
  readonly api: GameApi;
  readonly clock: Clock;
  readonly visible: () => boolean;
  /** Only true when shell main chose the test preload (unpackaged, non-release, adult). */
  readonly testBridge: boolean;
  readonly seed: number;
  readonly saved: unknown;
  readonly assist?: AssistSettings;
  /** Called once per second or so with the worker's step timing, for the dev overlay. */
  readonly onStats?: (stats: HostStats) => void;
  /** The input the player is using now, so hints name the right key or button. */
  readonly inputKind?: () => InputKind;
}

export interface HostStats {
  readonly faults: number;
  readonly stepMs: { readonly mean: number; readonly max: number };
}

export interface GameHost {
  sendInput(pad: PadState): void;
  pause(): void;
  resume(): void;
  /** The bot test interface of the running game; rejects unless the test bridge is on. */
  test(call: string, args?: unknown[]): Promise<unknown>;
  stop(): void;
  readonly faults: number;
  readonly running: boolean;
}

/** What a package may show: its own names plus the built-in library's. */
export function vocabularyFor(bundle: Bundle): SceneVocabulary {
  const byKind = (kind: "sound" | "music") =>
    Object.entries(bundle.manifest.assets)
      .filter(([, a]) => a.kind === kind)
      .map(([id]) => id);
  const keysOf = (schema: string): Set<string> => {
    const entry = Object.entries(bundle.manifest.data).find(([, d]) => d.schema === schema);
    const value = entry ? bundle.data[entry[0]] : undefined;
    return new Set(typeof value === "object" && value !== null ? Object.keys(value) : []);
  };
  return {
    text: bundle.text,
    looks: keysOf("looks"),
    sounds: new Set([...BUILTIN_SOUNDS, ...byKind("sound")]),
    music: new Set([...BUILTIN_MUSIC, ...byKind("music")]),
    themes: keysOf("tiles"),
    backgrounds: keysOf("backgrounds"),
    models: new Set([...BUILTIN_MODELS, ...keysOf("models")]),
    environments: keysOf("environments"),
  };
}

export function createGameHost(options: GameHostOptions): GameHost {
  const { worker, bundle, renderer, api, clock } = options;
  const vocab = vocabularyFor(bundle);
  const is3d = bundle.manifest.dimension === "3d";
  const maxSave = Math.min(bundle.manifest.save.maxBytes, PACKAGE_LIMITS.saveBytes);
  let faults = 0;
  let running = true;
  let paused = false;
  let ready = false;
  /** When the oldest message still unanswered by a frame was sent; null when none is owed. */
  let owedSince: number | null = null;
  let nextTestId = 1;
  let stats = { mean: 0, max: 0 };
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();

  const fail = (message: string) => {
    if (!running) return;
    running = false;
    clock.clearInterval(watchdog);
    worker.terminate();
    for (const p of pending.values()) p.reject(new Error("the game stopped"));
    pending.clear();
    api.exit("error", message);
  };
  const count = (n: number) => {
    faults += n;
    if (faults > HOST_LIMITS.maxFaults) fail("This game stopped.");
  };

  const watchdog = clock.setInterval(() => {
    // Judge the worker, not the page: only a message the worker was sent and never answered
    // counts. A page that sends nothing (its frame loop is throttled or paused) never trips this.
    if (!running || !ready || paused || !options.visible()) {
      owedSince = null;
      return;
    }
    if (owedSince !== null && clock.now() - owedSince > HOST_LIMITS.silenceMs) {
      fail("This game stopped.");
    }
  }, 100);

  worker.onerror = () => fail("This game stopped.");
  worker.onmessage = (event) => {
    if (!running) return;
    const msg = parseWorkerMessage(event.data);
    if (!msg) return count(1);
    switch (msg.type) {
      case "ready":
        ready = true;
        api.ready();
        break;
      case "level": {
        // A scene of the other dimension is a fault, whatever the game says it is.
        if (is3d !== (msg.scene.type === "level3d")) return count(1);
        if (is3d) {
          const checked = checkLevelScene3d(msg.scene, vocab);
          count(checked.faults.length);
          if (checked.scene) (renderer as SceneRenderer3D).showLevel(checked.scene);
        } else {
          const checked = checkLevelScene(msg.scene, vocab);
          count(checked.faults.length);
          if (checked.scene) (renderer as SceneRenderer).showLevel(checked.scene);
        }
        break;
      }
      case "frame": {
        owedSince = null;
        if (is3d !== (msg.scene.type === "frame3d")) return count(1);
        const words = (t: { key: string; args?: readonly TextArg[] }) =>
          formatText(vocab.text, t.key, t.args, options.inputKind?.() ?? "gamepad");
        stats = msg.stepMs;
        if (is3d) {
          const checked = checkFrameScene3d(msg.scene, vocab);
          count(checked.faults.length);
          if (checked.scene && running) {
            (renderer as SceneRenderer3D).showFrame({
              ...checked.scene,
              texts: checked.scene.texts.map((t) => ({ ...t, text: words(t) })),
            });
            options.onStats?.({ faults, stepMs: stats });
          }
        } else {
          const checked = checkFrameScene(msg.scene, vocab);
          count(checked.faults.length);
          if (checked.scene && running) {
            (renderer as SceneRenderer).showFrame({
              ...checked.scene,
              texts: checked.scene.texts.map((t) => ({ ...t, text: words(t) })),
            });
            options.onStats?.({ faults, stepMs: stats });
          }
        }
        break;
      }
      case "save": {
        const size = JSON.stringify(msg.data)?.length ?? Infinity;
        if (size <= maxSave) api.save(msg.data);
        else count(1);
        break;
      }
      case "exit":
        running = false;
        clock.clearInterval(watchdog);
        worker.terminate();
        api.exit("quit");
        break;
      case "stopped":
        fail("This game stopped.");
        break;
      case "testResult": {
        const p = pending.get(msg.id);
        if (p) {
          pending.delete(msg.id);
          if (msg.error !== undefined) p.reject(new Error(msg.error));
          else p.resolve(msg.value);
        }
        break;
      }
    }
  };

  const startMessage: StartMessage = {
    type: "start",
    code: bundle.code,
    modules: bundle.manifest.modules.map((m) => m.path),
    entry: bundle.manifest.entry,
    family: bundle.manifest.family,
    data: bundle.data,
    schemas: Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    ),
    textKeys: Object.keys(bundle.text),
    save: options.saved,
    seed: options.seed,
    assist: options.assist ?? { invulnerable: false },
    test: options.testBridge,
    maxSaveBytes: maxSave,
  };
  worker.postMessage(startMessage);

  let seq = 0;
  return {
    sendInput(pad) {
      if (!running) return;
      owedSince ??= clock.now();
      worker.postMessage({ type: "input", seq: ++seq, pad });
    },
    pause() {
      paused = true;
      if (running) worker.postMessage({ type: "pause" });
    },
    resume() {
      paused = false;
      owedSince = null;
      if (running) worker.postMessage({ type: "resume" });
    },
    test(call, args = []) {
      if (!options.testBridge || !running) return Promise.reject(new Error("no test interface"));
      const id = nextTestId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage({ type: "test", id, call, args });
      });
    },
    stop() {
      if (!running) return;
      running = false;
      clock.clearInterval(watchdog);
      worker.terminate();
    },
    get faults() {
      return faults;
    },
    get running() {
      return running;
    },
  };
}
