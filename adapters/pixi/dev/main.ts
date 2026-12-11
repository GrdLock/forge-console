/**
 * The 2D game page: loads a game package, runs it in a worker and draws it with PixiJS.
 * `?game=lumi` picks a game, `&assist=1` makes the player unhurtable, `&test=1` opens the bot
 * interface (this dev page only; the device does that through its own test preload).
 */
import { type Bundle, type PadState, NO_BUTTONS, checkFrameScene } from "@forge/game-lib";
import { createGameHost, vocabularyFor } from "@forge/game-lib/host";
import { createPixiRenderer } from "../src/index.ts";

const params = new URLSearchParams(location.search);
const stage = document.querySelector<HTMLElement>("#stage")!;
const debug = document.querySelector<HTMLElement>("#debug")!;
const menu = document.querySelector<HTMLElement>("#menu")!;

const fit = () => {
  const k = Math.min(innerWidth / 1280, innerHeight / 720);
  stage.style.transform = `translate(-50%, -50%) scale(${k})`;
};
addEventListener("resize", fit);
fit();

const id = params.get("game");
if (!id) {
  const ids = (await (await fetch("/api/games")).json()) as string[];
  menu.hidden = false;
  menu.innerHTML = `<h2>Games</h2>${ids.map((g) => `<p><a href="?game=${g}">${g}</a></p>`).join("")}`;
  throw new Error("pick a game");
}

const response = await fetch(`/api/games/${encodeURIComponent(id)}`);
if (!response.ok) {
  debug.textContent = `Could not load ${id}: ${await response.text()}`;
  throw new Error("load failed");
}
const bundle = (await response.json()) as Bundle;
const library = (await (await fetch("/library/manifest.json")).json()) as {
  sounds: Record<string, { file: string; volume?: number }>;
  music: Record<string, { file: string; volume?: number }>;
};

const renderer = await createPixiRenderer({
  host: stage,
  bundle,
  audio: {
    url: (kind, name) => {
      const entry = (kind === "sound" ? library.sounds : library.music)[name];
      return entry ? `/library/${entry.file}` : undefined;
    },
    volume: (kind, name) => (kind === "sound" ? library.sounds : library.music)[name]?.volume ?? 1,
  },
});

// Keyboard and gamepad to the device pad, by position (A is the south button).
const keys = new Set<string>();
addEventListener("keydown", (e) => {
  keys.add(e.code);
  renderer.audio.unlock();
  if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("pointerdown", () => renderer.audio.unlock());
addEventListener("blur", () => keys.clear());

function readPad(): PadState {
  const k = (...codes: string[]) => codes.some((c) => keys.has(c));
  const gp = navigator.getGamepads?.().find((p) => p);
  const b = (i: number) => gp?.buttons[i]?.pressed ?? false;
  const ax = gp?.axes[0] ?? 0;
  const ay = gp?.axes[1] ?? 0;
  return {
    ...NO_BUTTONS,
    up: k("ArrowUp", "KeyW") || b(12) || ay < -0.5,
    down: k("ArrowDown", "KeyS") || b(13) || ay > 0.5,
    left: k("ArrowLeft", "KeyA") || b(14) || ax < -0.4,
    right: k("ArrowRight", "KeyD") || b(15) || ax > 0.4,
    a: k("Space") || b(0),
    b: k("KeyJ") || b(1),
    x: k("KeyK") || b(2),
    y: k("KeyL") || b(3),
    l: k("KeyQ") || b(4),
    r: k("KeyE") || b(5),
    start: k("Enter") || b(9),
  };
}

const saveKey = `forge:save:${bundle.manifest.id}`;
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(saveKey) ?? "null") as unknown;
  } catch {
    return null;
  }
})();

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
let stopped = "";
const info = { fps: 0, stepMs: { mean: 0, max: 0 }, faults: 0 };
const host = createGameHost({
  worker: worker as never,
  bundle,
  renderer,
  api: {
    ready() {},
    save(data) {
      localStorage.setItem(saveKey, JSON.stringify(data));
    },
    exit(reason, message) {
      stopped =
        reason === "error" ? (message ?? "stopped") : "The game ended. Reload to play again.";
    },
  },
  clock: {
    now: () => performance.now(),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as number),
  },
  visible: () => document.visibilityState === "visible",
  testBridge: params.get("test") === "1",
  seed: Number(params.get("seed") ?? 1),
  saved,
  assist: { invulnerable: params.get("assist") === "1" },
  onStats: (s) => {
    info.faults = s.faults;
    info.stepMs = s.stepMs;
  },
});

// `?debug=1` names every scene fault in the console.
if (params.get("debug") === "1") {
  const vocab = vocabularyFor(bundle);
  const inner = worker.onmessage;
  worker.onmessage = (e) => {
    const m = e.data as { type?: string; scene?: unknown };
    if (m.type === "frame") {
      const c = checkFrameScene(m.scene, vocab);
      if (c.faults.length) console.warn("scene faults:", [...new Set(c.faults)].join("; "));
    }
    inner?.call(worker, e);
  };
}

// Frame times for the fps runs: Playwright reads and resets `__forge.frames`.
const frames: number[] = [];
let lastFrame = performance.now();
let counted = 0;
let fpsAt = lastFrame;
function frame(now: number): void {
  frames.push(now - lastFrame);
  if (frames.length > 40000) frames.splice(0, 10000);
  lastFrame = now;
  host.sendInput(readPad());
  counted++;
  if (now - fpsAt > 500) {
    info.fps = (counted * 1000) / (now - fpsAt);
    counted = 0;
    fpsAt = now;
    debug.textContent = stopped
      ? stopped
      : `${info.fps.toFixed(0)} fps  step ${info.stepMs.mean.toFixed(2)} ms (max ${info.stepMs.max.toFixed(1)})` +
        `  sprites ${renderer.stats.drawn}  faults ${info.faults}`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

Object.assign(window, {
  __forge: {
    info,
    frames,
    resetFrames: () => frames.splice(0, frames.length),
    host,
    test: (call: string, args: unknown[] = []) => host.test(call, args),
  },
});
