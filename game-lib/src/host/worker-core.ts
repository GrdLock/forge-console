/**
 * The worker's logic, free of any real worker or SES so tests can drive it in Node: take the
 * game's code, run it in a compartment, step it at a fixed 60 Hz, post scenes, and stop itself
 * when it is too slow (safety layer 6). `worker.ts` is the real entry that wires SES and the
 * message port.
 */
import { STEP, STEP_MS } from "../core/math.ts";
import type { GameInstance, RuntimeFactory } from "../core/runtime.ts";
import { type PadState, NO_BUTTONS } from "../core/input.ts";
import {
  type PageMessage,
  type StartMessage,
  type WorkerMessage,
  parsePageMessage,
} from "./messages.ts";

export const BUDGET = {
  /** A step over this is an overrun. */
  stepMs: 8,
  /** This many overruns in a row stop the game. */
  overrunsInARow: 30,
  /** One step over this stops the game at once. */
  hardStopMs: 250,
  /**
   * The step that starts a race, a level or a track builds the whole new world (roads, scenery,
   * a scene of thousands of numbers), once: it gets this long, and is not counted as an overrun.
   * A slow handheld CPU, a cold compartment or a throttled page takes several times a PC's time.
   */
  levelStepMs: 4000,
  /** Steps the worker will catch up per message. */
  maxCatchUp: 4,
} as const;

export interface CompartmentLike {
  evaluate(code: string): unknown;
}

export interface WorkerEnv {
  post(message: WorkerMessage): void;
  now(): number;
  /** A fresh sandbox whose only globals are these. */
  makeCompartment(globals: Record<string, unknown>): CompartmentLike;
  /** Freezes a value deeply (SES `harden`); tests pass an identity. */
  harden<T>(value: T): T;
  /** What `require("forge:lib")` gives. */
  readonly api: Record<string, unknown>;
  readonly runtimes: Readonly<Record<string, RuntimeFactory>>;
}

type ModuleFn = (require: (name: string) => unknown, exports: Record<string, unknown>) => void;

const isLib = (name: string): boolean => name === "forge:lib" || name.startsWith("forge:lib/");

function dirOf(path: string): string[] {
  return path.split("/").slice(0, -1);
}
function resolve(from: string, spec: string): string {
  const parts = dirOf(from);
  for (const seg of spec.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

export interface WorkerCore {
  onMessage(raw: unknown): void;
}

export function createWorkerCore(env: WorkerEnv): WorkerCore {
  let instance: GameInstance | null = null;
  let testMode = false;
  let maxSaveBytes = 0;
  let stopped = false;
  let paused = false;
  let last = 0;
  let carry = 0;
  let overruns = 0;
  let pad: PadState = NO_BUTTONS;
  // What was pressed on any input since the last step. The page sends an input per display frame
  // (120 a second on some screens) and the game steps 60 a second, so a short press could arrive
  // and be gone before a step runs; the next step sees it as pressed.
  let pending: PadState = NO_BUTTONS;
  let steps = 0;
  let total = 0;
  let max = 0;

  const stop = (reason: "error" | "slow", ms?: number) => {
    stopped = true;
    env.post({ type: "stopped", reason, ...(ms === undefined ? {} : { ms: Math.round(ms) }) });
  };

  function start(msg: StartMessage): void {
    const compartment = env.makeCompartment({
      forge: env.harden(env.api),
      console: env.harden({}),
    });
    const table = compartment.evaluate(msg.code);
    if (!Array.isArray(table) || table.length !== msg.modules.length)
      throw new Error("bad module table");
    const cache = new Map<string, Record<string, unknown>>();
    const load = (path: string): Record<string, unknown> => {
      const cached = cache.get(path);
      if (cached) return cached;
      const index = msg.modules.indexOf(path);
      const fn = table[index] as ModuleFn | undefined;
      if (index < 0 || typeof fn !== "function") throw new Error("no such module");
      const exports: Record<string, unknown> = {};
      cache.set(path, exports);
      fn((name) => {
        if (typeof name !== "string") throw new Error("bad require");
        if (isLib(name)) return env.api;
        if (name.startsWith("./") || name.startsWith("../")) return load(resolve(path, name));
        throw new Error("modules may import only the library and the game's own modules");
      }, exports);
      return exports;
    };
    const entry = load(msg.entry);
    const factory = env.runtimes[msg.family];
    if (!factory) throw new Error("unknown game family");
    testMode = msg.test;
    maxSaveBytes = msg.maxSaveBytes;
    instance = factory({
      definition: entry.default,
      data: msg.data,
      schemas: msg.schemas,
      textKeys: new Set(msg.textKeys),
      textLengths: msg.textLengths ?? {},
      save: msg.save,
      seed: msg.seed,
      assist: msg.assist,
      gentle: msg.gentle === true,
      maxSaveBytes: msg.maxSaveBytes,
    });
    last = env.now();
    env.post({ type: "ready" });
  }

  function onInput(seq: number): void {
    if (!instance || stopped || paused) return;
    const now = env.now();
    carry = Math.min(carry + (now - last) / 1000, 0.1);
    last = now;
    let ran = 0;
    let frame: WorkerMessage | null = null;
    while (carry >= STEP - 1e-9 && ran < BUDGET.maxCatchUp) {
      const t0 = env.now();
      const out = instance.step(pending);
      pending = pad; // later steps in the same catch-up see what is held now
      const ms = env.now() - t0;
      ran++;
      carry -= STEP;
      const builds = out.scenes.some((sc) => sc.type === "level" || sc.type === "level3d");
      if (builds) {
        // a one-off build of a new world: not a slow step, and carry-over from it is dropped so
        // the game does not rush to catch up on the time it took
        carry = 0;
        last = env.now();
        if (ms > BUDGET.levelStepMs) return stop("slow", ms);
      } else {
        steps++;
        total += ms;
        max = Math.max(max, ms);
        if (ms > BUDGET.hardStopMs) return stop("slow", ms);
        overruns = ms > BUDGET.stepMs ? overruns + 1 : 0;
        if (overruns >= BUDGET.overrunsInARow) return stop("slow", ms);
      }
      for (const scene of out.scenes) {
        if (scene.type === "level" || scene.type === "level3d")
          env.post({ type: "level", scene, ms: Math.round(ms) });
        else
          frame = {
            type: "frame",
            seq,
            scene,
            stepMs: { mean: steps ? total / steps : 0, max },
          };
      }
      if (out.save !== undefined) {
        const size = JSON.stringify(out.save)?.length ?? 0;
        if (size <= maxSaveBytes) env.post({ type: "save", data: out.save });
      }
      if (out.exit) {
        env.post({ type: "exit", reason: "quit" });
        break;
      }
    }
    if (ran > 0) pending = NO_BUTTONS; // what was pressed has been seen once; the next input re-adds a held button
    if (frame) env.post(frame);
  }

  function onTest(id: number, call: string, args: unknown[]): void {
    if (!instance || !testMode) return;
    try {
      const target = instance.test as unknown as Record<string, unknown>;
      const fn = Object.hasOwn(target, call) ? target[call] : undefined;
      if (typeof fn !== "function") throw new Error("no such test call");
      env.post({
        type: "testResult",
        id,
        value: (fn as (...a: unknown[]) => unknown).apply(target, args),
      });
    } catch (error) {
      env.post({
        type: "testResult",
        id,
        error: error instanceof Error ? error.message : "failed",
      });
    }
  }

  return {
    onMessage(raw) {
      const msg: PageMessage | null = parsePageMessage(raw);
      if (!msg || stopped) return;
      try {
        switch (msg.type) {
          case "start":
            if (!instance) start(msg);
            break;
          case "input":
            pad = msg.pad;
            pending = orPad(pending, msg.pad);
            onInput(msg.seq);
            break;
          case "pause":
            paused = true;
            break;
          case "resume":
            paused = false;
            last = env.now();
            carry = 0;
            break;
          case "test":
            onTest(msg.id, msg.call, msg.args);
            break;
        }
      } catch {
        // Never forward the game's own error text: it could carry words nobody screened.
        stop("error");
      }
    },
  };
}

function orPad(a: PadState, b: PadState): PadState {
  return {
    up: a.up || b.up,
    down: a.down || b.down,
    left: a.left || b.left,
    right: a.right || b.right,
    a: a.a || b.a,
    b: a.b || b.b,
    x: a.x || b.x,
    y: a.y || b.y,
    l: a.l || b.l,
    r: a.r || b.r,
    start: a.start || b.start,
  };
}

export { STEP, STEP_MS };
