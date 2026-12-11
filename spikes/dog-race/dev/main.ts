/**
 * The spike's page: input in, scenes out. The simulation runs in ./worker.ts; this page only
 * reads the pad, checks each scene (safety layer 4) and hands it to the Pixi renderer.
 */
import { createRenderer } from "../render/renderer.ts";
import { type PadState, type Scene, type TrackShape, TEXT, checkScene } from "../src/index.ts";

const stage = document.querySelector<HTMLElement>("#stage")!;
const debug = document.querySelector<HTMLElement>("#debug")!;
const fit = () => {
  const k = Math.min(innerWidth / 1280, innerHeight / 720);
  stage.style.transform = `translate(-50%, -50%) scale(${k})`;
};
addEventListener("resize", fit);
fit();

const renderer = await createRenderer(stage, TEXT);

// Keyboard and gamepad to the device pad, by position (A is the south button).
const keys = new Set<string>();
addEventListener("keydown", (e) => {
  keys.add(e.code);
  if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());

function readPad(): PadState {
  const k = (...codes: string[]) => codes.some((c) => keys.has(c));
  const gp = navigator.getGamepads?.().find((p) => p);
  const b = (i: number) => gp?.buttons[i]?.pressed ?? false;
  const ax = gp?.axes[0] ?? 0;
  const ay = gp?.axes[1] ?? 0;
  return {
    up: k("ArrowUp", "KeyW") || b(12) || ay < -0.5,
    down: k("ArrowDown", "KeyS") || b(13) || ay > 0.5,
    left: k("ArrowLeft", "KeyA") || b(14) || ax < -0.4,
    right: k("ArrowRight", "KeyD") || b(15) || ax > 0.4,
    a: k("Space") || b(0) || b(7),
    b: k("KeyJ") || b(1) || b(6),
    start: k("Enter") || b(9),
  };
}

type WorkerMessage =
  | { type: "track"; shape: TrackShape; hardened: boolean }
  | { type: "scene"; seq: number; scene: Scene; stepMs: { mean: number; max: number } };

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
const sentAt = new Map<number, number>();
const stats = { faults: 0, lag: 0, stepMs: { mean: 0, max: 0 }, hardened: false, fps: 0 };
let seq = 0;
let frames = 0;
let fpsAt = performance.now();

worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
  const message = event.data;
  if (message.type === "track") {
    stats.hardened = message.hardened;
    renderer.setTrack(message.shape);
    return;
  }
  const checked = checkScene(message.scene, TEXT);
  stats.faults += checked.faults.length;
  renderer.draw(checked.scene);
  stats.stepMs = message.stepMs;
  const t = sentAt.get(message.seq);
  if (t !== undefined) stats.lag = stats.lag * 0.9 + (performance.now() - t) * 0.1;
  sentAt.delete(message.seq);
};
worker.onerror = (e) => {
  debug.textContent = `The game stopped: ${e.message}`;
};

function frame(): void {
  seq++;
  sentAt.set(seq, performance.now());
  if (sentAt.size > 120) sentAt.delete(sentAt.keys().next().value!);
  worker.postMessage({ type: "input", seq, pad: readPad() });
  frames++;
  const now = performance.now();
  if (now - fpsAt > 500) {
    stats.fps = (frames * 1000) / (now - fpsAt);
    frames = 0;
    fpsAt = now;
  }
  debug.textContent =
    `${stats.fps.toFixed(0)} fps  step ${stats.stepMs.mean.toFixed(3)} ms` +
    ` (max ${stats.stepMs.max.toFixed(2)})  input to scene ${stats.lag.toFixed(1)} ms` +
    `  faults ${stats.faults}  ses ${stats.hardened ? "on" : "off"}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For checking from the browser console.
Object.assign(window, { __spike: stats });
