/**
 * The browser dev page: pick a template or sample, play it at the device's 1280×720 with a
 * gamepad or the keyboard. Not part of the adapter's API; the shell will host games itself.
 */
import {
  ANIMATION_FEEDBACK,
  EVENT_FEEDBACK,
  OUTCOME_FEEDBACK,
  SAMPLES,
  TEMPLATES,
  cleanSaveData,
  formatErrors,
  validateRecipe,
} from "@forge/game-kit";
import wasmUrl from "@babylonjs/havok/lib/esm/HavokPhysics.wasm?url";
import { Engine } from "@babylonjs/core/Engines/engine.js";
import { Scene } from "@babylonjs/core/scene.js";
import {
  type RunningGame,
  type LibraryManifest,
  createBlipSound,
  createBrowserInput,
  createDomHud,
  createGame,
  createLibrarySound,
  loadHavok,
  loadModelLibrary,
} from "../src/index.ts";

/** A game's save data from localStorage, if it is there and valid. */
function readSave(name: string): unknown {
  try {
    return cleanSaveData(JSON.parse(localStorage.getItem(`forge-save:${name}`) ?? "null"));
  } catch {
    return null;
  }
}

/** Where the dev server serves assets/library (vite.config.ts). */
const LIBRARY = "/library";
const FEEDBACK = [EVENT_FEEDBACK, ANIMATION_FEEDBACK, OUTCOME_FEEDBACK];

const canvas = document.querySelector<HTMLCanvasElement>("#game")!;
const stage = document.querySelector<HTMLElement>("#stage")!;
const pick = document.querySelector<HTMLSelectElement>("#pick")!;
const errors = document.querySelector<HTMLElement>("#errors")!;

const games: Record<string, unknown> = {};
for (const [name, json] of Object.entries(TEMPLATES)) games[`template: ${name}`] = json;
for (const [name, json] of Object.entries(SAMPLES)) games[`sample: ${name}`] = json;
// Games the AI service made with `pnpm make` (gitignored, may be empty).
const made = import.meta.glob<{ default: unknown }>("../../../.forge/games/*.json", {
  eager: true,
});
for (const [file, mod] of Object.entries(made)) {
  const title = (mod.default as { meta?: { title?: string } }).meta?.title;
  games[`made: ${title ?? file.split("/").pop()}`] = mod.default;
}
// Games made by `pnpm benchmark`, one folder per run (gitignored, may be empty).
const benchmarked = import.meta.glob<{ default: unknown }>("../../../.forge/benchmark/*/*.json", {
  eager: true,
});
for (const [file, mod] of Object.entries(benchmarked)) {
  const [run, name] = file.split("/").slice(-2);
  games[`bench: ${run}/${name?.replace(/\.json$/, "")}`] = mod.default;
}
for (const name of Object.keys(games)) pick.add(new Option(name, name));

const engine = new Engine(canvas, true, { adaptToDeviceRatio: false });
engine.setSize(1280, 720);
const havok = await loadHavok({ wasmUrl });
const manifest = (await (await fetch(`${LIBRARY}/manifest.json`)).json()) as LibraryManifest;
let current: RunningGame | null = null;
let loading = 0;

async function play(name: string): Promise<void> {
  const ticket = ++loading;
  current?.dispose();
  current = null;
  errors.textContent = "";
  const v = validateRecipe(games[name]);
  if (!v.ok) {
    errors.textContent = formatErrors(v.errors);
    return;
  }
  // Load the recipe's models and sounds before the game starts.
  const scene = new Scene(engine);
  const sound = createLibrarySound({ baseUrl: LIBRARY, manifest, fallback: createBlipSound() });
  const [assets] = await Promise.all([
    loadModelLibrary(scene, v.recipe, { baseUrl: LIBRARY, manifest }),
    sound.preload([v.recipe, FEEDBACK]),
  ]);
  for (const [file, why] of assets.failed) console.warn(`library: ${file} did not load`, why);
  if (ticket !== loading) {
    scene.dispose();
    sound.dispose();
    return;
  }
  current = createGame({
    engine,
    scene,
    recipe: v.recipe,
    havok,
    input: createBrowserInput(window),
    hud: createDomHud(stage),
    sound,
    assets,
    // Save data lives in this browser's localStorage, one entry per game.
    saved: readSave(name),
    onSave: (data) => localStorage.setItem(`forge-save:${name}`, JSON.stringify(data)),
  });
  // Browsers start audio only after a key press or click.
  const wake = (): void => sound.resume();
  window.addEventListener("keydown", wake, { once: true });
  window.addEventListener("pointerdown", wake, { once: true });
  current.run();
  location.hash = encodeURIComponent(name);
  canvas.focus();
  (window as unknown as { forge: unknown }).forge = current;
}

// 2D game packages play on the Pixi page (pnpm play starts both).
void fetch("/api/games2d")
  .then((r) => r.json() as Promise<string[]>)
  .then((ids) => {
    const host = document.querySelector<HTMLElement>("#games2d")!;
    host.append("2D games: ");
    for (const id of ids) {
      const a = document.createElement("a");
      a.href = `http://localhost:5176/?game=${encodeURIComponent(id)}`;
      a.textContent = id;
      a.style.marginRight = "8px";
      host.append(a);
    }
  })
  .catch(() => undefined);

pick.addEventListener("change", () => void play(pick.value));
document.querySelector("#restart")!.addEventListener("click", () => {
  current?.restart();
  canvas.focus();
});
window.addEventListener("resize", () => engine.resize());

const fromHash = decodeURIComponent(location.hash.slice(1));
pick.value = fromHash in games ? fromHash : Object.keys(games)[0]!;
await play(pick.value);
