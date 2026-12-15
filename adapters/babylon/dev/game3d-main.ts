/**
 * The 3D game page: loads a game package, runs it in a worker and draws it with Babylon.js.
 * `/?game=whizzwood` picks a game, `&assist=1` makes the player unhurtable, `&test=1` opens the
 * bot interface (this dev page only; the device does that through its own test preload),
 * `&debug=1` names every scene fault in the console, `&seed=N` fixes the random seed.
 */
import { type Bundle, checkFrameScene3d } from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { runPackagePage3d } from "../src/browser.ts";
import { tierOf } from "../src/scene3d/quality.ts";
import { createTools3d, sleep } from "./tools3d.ts";

const params = new URLSearchParams(location.search);
// `&mute=1` plays silently: with no AudioContext the page's audio never starts
if (params.get("mute") === "1")
  Object.assign(globalThis, { AudioContext: undefined, webkitAudioContext: undefined });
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
  const ids = (await (await fetch("/api/games3d")).json()) as string[];
  menu.hidden = false;
  menu.innerHTML = `<h2>3D games</h2>${ids.map((g) => `<p><a href="/?game=${g}">${g}</a></p>`).join("")}`;
  throw new Error("pick a game");
}
const response = await fetch(`/api/games3d/${encodeURIComponent(id)}`);
if (!response.ok) {
  debug.textContent = `Could not load ${id}: ${await response.text()}`;
  throw new Error("load failed");
}
const bundle = (await response.json()) as Bundle;

const saveKey = `forge:save:${bundle.manifest.id}`;
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(saveKey) ?? "null") as unknown;
  } catch {
    return null;
  }
})();

const worker = new Worker(new URL("./worker3d.ts", import.meta.url), { type: "module" });
let stopped = "";
const page = await runPackagePage3d({
  stage,
  bundle,
  libraryUrl: "/library",
  worker,
  saved,
  seed: Number(params.get("seed") ?? 1),
  assist: params.get("assist") === "1",
  testBridge: params.get("test") === "1",
  debug: (line) => console.warn(line),
  // ?x={"bloom":false} overrides tier settings (tuning only)
  ...(params.get("x") ? { settings: JSON.parse(params.get("x")!) } : {}),
  // ?tier=low|medium|high fixes the look; ?tier=auto starts at Medium and steps down by itself
  ...(params.get("tier") === "auto"
    ? { autoTier: true }
    : tierOf(params.get("tier"))
      ? { tier: tierOf(params.get("tier"))! }
      : {}),
  api: {
    ready() {},
    save(data) {
      localStorage.setItem(saveKey, JSON.stringify(data));
    },
    exit(reason, message) {
      if (reason === "quit") location.search = "";
      else stopped = message ?? "stopped";
    },
  },
});

if (params.get("debug") === "1") {
  const vocab = vocabularyFor(bundle);
  const inner = worker.onmessage;
  worker.onmessage = (e) => {
    const m = e.data as { type?: string; scene?: unknown };
    if (m.type === "frame") {
      const c = checkFrameScene3d(m.scene, vocab);
      if (c.faults.length) console.warn("scene faults:", [...new Set(c.faults)].join("; "));
    }
    inner?.call(worker, e);
  };
}

setInterval(() => {
  const { info, renderer } = page;
  const s = renderer.stats;
  debug.textContent = stopped
    ? stopped
    : `${info.fps.toFixed(0)} fps  step ${info.stepMs.mean.toFixed(2)} ms (max ${info.stepMs.max.toFixed(1)})` +
      `  render ${s.renderMs.toFixed(1)} ms  objects ${s.objects}  scenery ${s.sceneryMeshes}  faults ${info.faults}`;
}, 500);

/** Dev helpers for looking at a level from the console: `__forge.start("meadow")`, `__forge.view(...)`. */
let autopilot = false;
const overlayCanvas = stage.querySelectorAll("canvas")[1]!;
const tools = createTools3d({
  renderer: page.renderer,
  canvas: page.canvas,
  overlay: overlayCanvas,
});
const realSend = page.host.sendInput.bind(page.host);
page.host.sendInput = (pad) => {
  if (!autopilot) realSend(pad);
};
setInterval(() => {
  if (autopilot) void page.host.test("pilot").then((p) => realSend(p as never));
}, 16);

const start = async (level: string, seed = 1): Promise<void> => {
  await page.host.test("start", [level, { seed }]);
  autopilot = true;
};

Object.assign(window, {
  __forge: {
    ...tools,
    info: page.info,
    frames: page.frames,
    resetFrames: () => page.frames.splice(0, page.frames.length),
    host: page.host,
    renderer: page.renderer,
    test: (call: string, args: unknown[] = []) => page.host.test(call, args),
    /** Starts a level through the bot interface and lets the game's own pilot drive it. */
    start,
    pilot: (on: boolean) => {
      autopilot = on;
    },
    /** Starts a level, takes a chase shot after `secs` seconds and an overview: <name>-chase, <name>-over. */
    tour: async (level: string, name: string, secs = 5) => {
      await start(level);
      await sleep(secs * 1000);
      const chase = await tools.shot(`${name}-chase`);
      const over = await tools.overview(`${name}-over`);
      return { chase, over, level: page.renderer.stats.level };
    },
  },
});
