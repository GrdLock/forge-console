/**
 * The game renderer's page: loads this game, checks it, and runs it at the device's 1280x720: a
 * recipe on the Babylon adapter, a 2D game package in a worker with the PixiJS adapter, a 3D one
 * with the Babylon scene renderer (the shell serves /package.json only for a package play and
 * /recipe.json only for a recipe play). It has no network and no files; the shell serves everything
 * from forge-game://game/. Buttons from the on-screen controls arrive as synthetic key presses,
 * so the adapter's one input path handles them all.
 */
import {
  ANIMATION_FEEDBACK,
  EVENT_FEEDBACK,
  OUTCOME_FEEDBACK,
  formatErrors,
  validateRecipe,
} from "@forge/game-kit";
import {
  type LibraryManifest,
  createBlipSound,
  createBrowserInput,
  createDomHud,
  createGame,
  createLibrarySound,
  loadHavok,
  loadModelLibrary,
} from "@forge/adapter-babylon";
import { createEngine, createScene, havokWasmUrl } from "@forge/adapter-babylon/browser";
import { type Bundle, KEYBOARD_KEYS, NO_BUTTONS, isHintButton } from "@forge/game-lib";

interface GameApi {
  ready(): void;
  save(data: unknown): void;
  exit(reason: "quit" | "error", message?: string): void;
  onDeviceInput(fn: (e: { type: string; button?: string; pressed?: boolean }) => void): void;
}
const api = (window as unknown as { forgeGame: GameApi }).forgeGame;
/** Present only when shell main chose the test preload (adult mode, unpackaged, non-release). */
const testHook =
  (window as unknown as { forgeGameTest?: { enabled?: boolean } }).forgeGameTest?.enabled === true;
/** Present only in the look check's hidden window: where to take pictures of a made game. */
const shotsApi = (
  window as unknown as {
    forgeGameShots?: {
      places(): Promise<{ level: string; at: number }[] | undefined>;
      capture(): Promise<boolean>;
    };
  }
).forgeGameShots;
const LIBRARY = "/library";
const canvas = document.querySelector<HTMLCanvasElement>("#game")!;
const stage = document.querySelector<HTMLElement>("#stage")!;
const errors = document.querySelector<HTMLElement>("#errors")!;

// Fit the 1280x720 screen to whatever size the host gives this window.
const fit = () => {
  stage.style.transform = `scale(${Math.min(innerWidth / 1280, innerHeight / 720)})`;
};
addEventListener("resize", fit);
fit();

function fail(message: string): void {
  errors.style.display = "grid";
  errors.textContent = message;
  api.exit("error", message);
}

// Device buttons to the keys the adapter's browser input already understands (the library's
// keyboard table), sent as synthetic key presses so hints name the device's buttons.
const keyFor = (button: string): string | undefined =>
  isHintButton(button) && button !== "select" && button !== "back"
    ? KEYBOARD_KEYS[button][0]
    : undefined;
api.onDeviceInput((e) => {
  if (e.type !== "button" || !e.button) return;
  if (e.button === "select" && e.pressed) return api.exit("quit");
  const code = keyFor(e.button);
  if (code) window.dispatchEvent(new KeyboardEvent(e.pressed ? "keydown" : "keyup", { code }));
});
/**
 * Leaving: Select always leaves (Right Shift on a keyboard), on every screen, so nobody is ever
 * trapped in a game, and a game's own title screen leaves with B. On a PC, Esc leaves any game.
 */
addEventListener("keydown", (e) => {
  if (e.code === "ShiftRight" || e.code === "Escape") api.exit("quit");
});
// A gamepad's Select button also leaves the game.
let selectHeld = false;
setInterval(() => {
  const pad = navigator.getGamepads?.().find((p) => p);
  const down = pad?.buttons[8]?.pressed ?? false;
  if (down && !selectHeld) api.exit("quit");
  selectHeld = down;
}, 100);

async function runPackage(bundle: Bundle): Promise<void> {
  canvas.style.display = "none";
  const saved: unknown = await (await fetch("/saved.json")).json();
  // the shell's settings for this play; anything unreadable plays gently (the stricter default)
  const settings = (await (await fetch("/settings.json")).json().catch(() => null)) as {
    gentle?: unknown;
  } | null;
  const gentle = settings?.gentle !== false;
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  // the manifest's dimension picks the adapter; each is loaded only when a game needs it
  const run =
    bundle.manifest.dimension === "3d"
      ? (await import("@forge/adapter-babylon/browser")).runPackagePage3d
      : (await import("@forge/adapter-pixi")).runPackagePage;
  const page = await run({
    stage,
    bundle,
    libraryUrl: LIBRARY,
    worker,
    saved,
    gentle,
    // the bot's interface: for the test preload, and for the pictures' own pilot
    testBridge: testHook || shotsApi !== undefined,
    // hints name the device's buttons from the start, not a PC keyboard's keys
    inputKind: "device",
    api: {
      ready: () => api.ready(),
      save: (data) => api.save(data),
      exit: (reason, message) => {
        if (reason === "error") {
          errors.style.display = "grid";
          errors.textContent = message ?? "This game stopped.";
        }
        api.exit(reason, message);
      },
    },
  });
  if (shotsApi) await takePictures(page.host);
  if (testHook) {
    Object.assign(window, {
      __forge: {
        info: page.info,
        frames: page.frames,
        resetFrames: () => page.frames.splice(0, page.frames.length),
        test: (call: string, args: unknown[] = []) => page.host.test(call, args),
      },
    });
  }
}

/** 7 s at 60 Hz: the opening hint lasts 5 s and a boss takes a moment to come on. */
const MIN_FRAMES = 60 * 7;
/** At most 3 s more, while text is still typing out. */
const SETTLE_FRAMES = 60 * 3;

/**
 * The look check's pictures: the game's own pilot (in the worker, as the bot plays) to each place,
 * then main captures the window. With the host paused nothing else moves the game meanwhile.
 */
async function takePictures(host: {
  pause(): void;
  resume(): void;
  test(call: string, args?: unknown[]): Promise<unknown>;
}): Promise<void> {
  const places = (await shotsApi!.places()) ?? [];
  for (const { level, at } of places) {
    host.pause();
    await host.test("start", [level, { seed: 1, assist: true }]);
    for (let n = 0; n < 60 * 300; n++) {
      const st = (await host.test("status")) as { progress: number; outcome: string };
      if (st.outcome !== "playing" || (st.progress > at && n >= MIN_FRAMES)) break;
      const pad = ((await host.test("pilot")) as unknown) ?? NO_BUTTONS;
      await host.test("step", [pad]);
    }
    // a line of dialogue types out letter by letter: let it finish (talk holds the world still),
    // or the picture shows its first letter alone
    for (let n = 0; n < SETTLE_FRAMES; n++) {
      if (!JSON.stringify((await host.test("scene")) ?? "").includes('"chars":')) break;
      await host.test("step", [NO_BUTTONS]);
    }
    host.resume();
    await new Promise((r) => setTimeout(r, 600)); // a few drawn frames
    if (!(await shotsApi!.capture())) break;
  }
  api.exit("quit");
}

async function runRecipe(): Promise<void> {
  const v = validateRecipe(await (await fetch("/recipe.json")).json());
  const saved: unknown = await (await fetch("/saved.json")).json();
  if (!v.ok) throw new Error(formatErrors(v.errors));
  const engine = createEngine(canvas, 1280, 720);
  const havok = await loadHavok({ wasmUrl: havokWasmUrl });
  const manifest = (await (await fetch(`${LIBRARY}/manifest.json`)).json()) as LibraryManifest;
  const scene = createScene(engine);
  const sound = createLibrarySound({ baseUrl: LIBRARY, manifest, fallback: createBlipSound() });
  const [assets] = await Promise.all([
    loadModelLibrary(scene, v.recipe, { baseUrl: LIBRARY, manifest }),
    sound.preload([v.recipe, [EVENT_FEEDBACK, ANIMATION_FEEDBACK, OUTCOME_FEEDBACK]]),
  ]);
  const game = createGame({
    engine,
    scene,
    recipe: v.recipe,
    havok,
    input: createBrowserInput(window),
    hud: createDomHud(stage),
    sound,
    assets,
    saved,
    onSave: (data) => api.save(data),
  });
  const wake = (): void => sound.resume();
  window.addEventListener("keydown", wake, { once: true });
  window.addEventListener("pointerdown", wake, { once: true });
  game.run();
  canvas.focus();
  api.ready();
}

try {
  const pkg = await fetch("/package.json");
  if (pkg.ok) await runPackage((await pkg.json()) as Bundle);
  else await runRecipe();
} catch (e) {
  fail(`This game could not start.\n${e instanceof Error ? e.message : String(e)}`);
}
