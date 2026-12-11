/**
 * The browser dev page: pick a template or sample, play it at the device's 1280×720 with a
 * gamepad or the keyboard. Not part of the adapter's API; the shell will host games itself.
 */
import { SAMPLES, TEMPLATES, formatErrors, validateRecipe } from "@forge/game-kit";
import wasmUrl from "@babylonjs/havok/lib/esm/HavokPhysics.wasm?url";
import { Engine } from "@babylonjs/core/Engines/engine.js";
import {
  type RunningGame,
  createBlipSound,
  createBrowserInput,
  createDomHud,
  createGame,
  loadHavok,
} from "../src/index.ts";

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
for (const name of Object.keys(games)) pick.add(new Option(name, name));

const engine = new Engine(canvas, true, { adaptToDeviceRatio: false });
engine.setSize(1280, 720);
const havok = await loadHavok({ wasmUrl });
let current: RunningGame | null = null;

function play(name: string): void {
  current?.dispose();
  current = null;
  errors.textContent = "";
  const v = validateRecipe(games[name]);
  if (!v.ok) {
    errors.textContent = formatErrors(v.errors);
    return;
  }
  current = createGame({
    engine,
    recipe: v.recipe,
    havok,
    input: createBrowserInput(window),
    hud: createDomHud(stage),
    sound: createBlipSound(),
  });
  current.run();
  location.hash = encodeURIComponent(name);
  canvas.focus();
  (window as unknown as { forge: unknown }).forge = current;
}

pick.addEventListener("change", () => play(pick.value));
document.querySelector("#restart")!.addEventListener("click", () => {
  current?.restart();
  canvas.focus();
});
window.addEventListener("resize", () => engine.resize());

const fromHash = decodeURIComponent(location.hash.slice(1));
pick.value = fromHash in games ? fromHash : Object.keys(games)[0]!;
play(pick.value);
