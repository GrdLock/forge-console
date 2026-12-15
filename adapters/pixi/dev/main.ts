/**
 * The 2D game page: loads a game package, runs it in a worker and draws it with PixiJS.
 * `?game=lumi` picks a game, `&assist=1` makes the player unhurtable, `&test=1` opens the bot
 * interface (this dev page only; the device does that through its own test preload),
 * `&debug=1` names every scene fault in the console.
 */
import { type Bundle, checkFrameScene, checkLevelScene } from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { runPackagePage } from "../src/index.ts";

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
const page = await runPackagePage({
  stage,
  bundle,
  libraryUrl: "/library",
  worker,
  saved,
  seed: Number(params.get("seed") ?? 1),
  assist: params.get("assist") === "1",
  testBridge: params.get("test") === "1",
  debug: (line) => console.warn(line),
  api: {
    ready() {},
    save(data) {
      localStorage.setItem(saveKey, JSON.stringify(data));
    },
    exit(reason, message) {
      // leaving from the game's title screen goes back to the list of games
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
      const c = checkFrameScene(m.scene, vocab);
      if (c.faults.length) console.warn("scene faults:", [...new Set(c.faults)].join("; "));
    }
    if (m.type === "level") {
      const c = checkLevelScene(m.scene, vocab);
      if (c.faults.length) console.warn("level faults:", [...new Set(c.faults)].join("; "));
    }
    inner?.call(worker, e);
  };
}

setInterval(() => {
  const { info, renderer } = page;
  debug.textContent = stopped
    ? stopped
    : `${info.fps.toFixed(0)} fps  step ${info.stepMs.mean.toFixed(2)} ms (max ${info.stepMs.max.toFixed(1)})` +
      `  sprites ${renderer.stats.drawn}  faults ${info.faults}`;
}, 500);

Object.assign(window, {
  __forge: {
    info: page.info,
    frames: page.frames,
    resetFrames: () => page.frames.splice(0, page.frames.length),
    host: page.host,
    renderer: page.renderer,
    test: (call: string, args: unknown[] = []) => page.host.test(call, args),
  },
});
