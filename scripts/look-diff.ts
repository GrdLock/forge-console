/**
 * `pnpm games:shots <game> --baseline <dir>` / `--compare <dir>` [`--at 60,600,1500`] [`--levels a,b`]
 * (session 13d, decision 9): the same pictures of a game, pixel for pixel, before and after a
 * change to an adapter. The scenes are made in Node (the game's own worker code and pilot, a
 * fixed seed, a fixed number of steps), checked as the page checks them, and handed straight to
 * the dev page's renderer with the page's clock frozen and its random numbers seeded, so nothing
 * but the drawing code can change a pixel. `--baseline` writes the pictures; `--compare` writes
 * them to `.forge/shots/diff/` and fails if any pixel differs from the baseline's.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as lib from "@forge/game-lib";
import {
  NO_BUTTONS,
  type Bundle,
  type GameInstance,
  type Scene,
  formatText,
} from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { vocabularyFor } from "@forge/game-lib/host";
import { chromium } from "playwright";
import { createWorkerCore } from "../game-lib/src/host/worker-core.ts";
import { RUNTIMES } from "../game-lib/src/host/runtimes.ts";
import { readGameFolder } from "./game-folder.ts";
import { open2dPage, open3dPage } from "./page-2d.ts";

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const baseline = opt("--baseline");
const compare = opt("--compare");
const game = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? "lumi";
const marks = (opt("--at") ?? "60,600,1500").split(",").map(Number);
const onlyLevels = opt("--levels")?.split(",");
const dir = baseline ?? join(".forge/shots/diff");
if (!baseline && !compare) throw new Error("give --baseline <dir> or --compare <dir>");

const built = await buildBundle(readGameFolder(resolve("games", game)));
if (!built.bundle) throw new Error(built.errors.join("\n"));
const bundle: Bundle = built.bundle;
const is3d = bundle.manifest.dimension === "3d";
const vocab = vocabularyFor(bundle);

/** A fresh game instance, run as the worker runs it (its own code, the library), in Node. */
function instance(): GameInstance {
  let inst: GameInstance | null = null;
  const family = bundle.manifest.family;
  const core = createWorkerCore({
    post: () => {},
    now: () => 0,
    makeCompartment: (globals) => ({
      evaluate: (code: string) =>
        new Function(...Object.keys(globals), `return (${code});`)(...Object.values(globals)),
    }),
    harden: (v) => v,
    api: lib as unknown as Record<string, unknown>,
    runtimes: { [family]: (ctx) => (inst = RUNTIMES[family]!(ctx)) },
  });
  core.onMessage({
    type: "start",
    code: bundle.code,
    modules: bundle.manifest.modules.map((m) => m.path),
    entry: bundle.manifest.entry,
    family,
    data: bundle.data,
    schemas: Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    ),
    textKeys: Object.keys(bundle.text),
    save: null,
    seed: 1,
    assist: { invulnerable: true },
    test: true,
    maxSaveBytes: 4096,
  });
  if (!inst) throw new Error("the game did not start");
  return inst;
}

/** Counts the pixels two PNGs (base64) differ in; runs in the page, which can decode them. */
const DIFF_IN_PAGE = `async (x, y) => {
  const img = async (b64) => {
    const el = new Image();
    el.src = "data:image/png;base64," + b64;
    await el.decode();
    const c = new OffscreenCanvas(el.width, el.height);
    const g = c.getContext("2d");
    g.drawImage(el, 0, 0);
    return g.getImageData(0, 0, el.width, el.height).data;
  };
  const p = await img(x);
  const q = await img(y);
  let d = 0;
  for (let i = 0; i < p.length; i += 4)
    if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2]) d++;
  return d;
}`;

/** Pixels the 3D page differs from itself between runs (measured: up to about 1,100 of 921,600). */
const NOISE_3D = 2800;

interface Shot {
  readonly name: string;
  readonly level: unknown;
  readonly frame: unknown;
}

/** Checks a scene as the page does and fills in its words, as the page does. */
function checked(level: Scene | null, frame: Scene): { level: unknown; frame: unknown } {
  const lv = level
    ? is3d
      ? lib.checkLevelScene3d(level, vocab)
      : lib.checkLevelScene(level, vocab)
    : { scene: null, faults: [] };
  const fr = is3d ? lib.checkFrameScene3d(frame, vocab) : lib.checkFrameScene(frame, vocab);
  if ((level && !lv.scene) || !fr.scene)
    throw new Error(`a scene failed its check: ${[...lv.faults, ...fr.faults].join("; ")}`);
  const texts = fr.scene.texts.map((t) => ({
    ...t,
    text: formatText(vocab.text, t.key, t.args, "keyboard"),
  }));
  return { level: lv.scene, frame: { ...fr.scene, texts } };
}

function run(
  inst: GameInstance,
  steps: number,
  pilot: boolean,
): { level: Scene | null; frame: Scene | null } {
  let level: Scene | null = null;
  let frame: Scene | null = null;
  for (let n = 0; n < steps; n++) {
    const out = inst.step(pilot ? inst.test.pilot() : NO_BUTTONS);
    for (const s of out.scenes) {
      if (s.type === "level" || s.type === "level3d") level = s as Scene;
      else frame = s as Scene;
    }
  }
  return { level, frame };
}

console.log(`${game}: making the scenes`);
const shots: Shot[] = [];
{
  const title = run(instance(), 90, false);
  // a title screen may send no level of its own: it is drawn first, over what the page booted into
  if (title.frame) shots.push({ name: "title", ...checked(title.level, title.frame) });
}
const probe = instance();
for (const level of probe.test.levels().slice(0, onlyLevels ? undefined : 3)) {
  if (onlyLevels && !onlyLevels.includes(level)) continue;
  const inst = instance();
  inst.test.start(level, { seed: 1, assist: { invulnerable: true } });
  let last: Scene | null = null;
  let done = 0;
  for (const at of marks) {
    const r = run(inst, at - done, true);
    done = at;
    last = r.level ?? last;
    if (last && r.frame)
      shots.push({ name: `${level.replace(/[^a-z0-9-]/g, "_")}-${at}`, ...checked(last, r.frame) });
  }
}

console.log(`${game}: ${String(shots.length)} pictures`);
const page2d = await (is3d ? open3dPage() : open2dPage());
const browser = await chromium.launch({ args: ["--disable-gpu", "--mute-audio"] });
mkdirSync(dir, { recursive: true });
let differ = 0;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  // the 2D page's clock stands still from the start, so the renderer's own time (cloud drift,
  // water) is the same in every run; the 3D page needs time to load, so it is frozen per picture
  if (!is3d)
    await context.addInitScript(() => {
      performance.now = () => 1000;
    });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message.slice(0, 300)));
  await page.goto(`${page2d.url}/?game=${game}&test=1&seed=1&tier=medium`);
  await page.waitForFunction(() => "__forge" in globalThis, null, { timeout: 90000 });
  await page.waitForTimeout(is3d ? 3000 : 500);
  // the 3D page shows a loading screen until the host draws its first frame; the pictures are
  // drawn without the host, so it is taken away
  if (is3d)
    await page.evaluate(
      `for (const i of document.querySelectorAll("i[style*=forge-bounce]")) i.parentElement?.remove();`,
    );
  await page.evaluate(() =>
    (globalThis as never as { __forge: { host: { pause(): void } } }).__forge.host.pause(),
  );
  // the dev page's frame-rate line changes from run to run
  await page.addStyleTag({ content: "#debug { visibility: hidden !important; }" });
  for (const shot of shots) {
    // a frozen clock and random numbers seeded afresh for each picture: only the drawing code can
    // change a pixel
    await page.evaluate(() => {
      let s = 12345;
      Math.random = () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      performance.now = () => 1000;
    });
    await page.evaluate(
      ([lv, fr]) => {
        const f = (
          globalThis as never as {
            __forge: {
              renderer: {
                showLevel(s: unknown): void;
                showFrame(s: unknown): void;
                textures?: { flush(): void };
              };
            };
          }
        ).__forge;
        if (lv) f.renderer.showLevel(lv);
        f.renderer.textures?.flush();
        f.renderer.showFrame(fr);
      },
      [shot.level, shot.frame] as const,
    );
    await page.waitForTimeout(400);
    const file = join(dir, `${game}-${shot.name}.png`);
    await page.screenshot({ path: file });
    if (compare) {
      const before = join(compare, `${game}-${shot.name}.png`);
      if (!existsSync(before)) {
        console.log(`${file}: no baseline`);
        differ++;
        continue;
      }
      const a = readFileSync(before);
      const b = readFileSync(file);
      if (a.equals(b)) {
        console.log(`${file}: same`);
        continue;
      }
      const n = (await page.evaluate(
        `(${DIFF_IN_PAGE})(${JSON.stringify(a.toString("base64"))}, ${JSON.stringify(b.toString("base64"))})`,
      )) as number;
      // the 3D renderer is not pixel-exact from run to run (shadows refresh every other frame,
      // surfaces are painted one a frame): it may differ by its measured noise, 0.3% of the screen
      if (n > (is3d ? NOISE_3D : 0)) differ++;
      console.log(`${file}: ${n ? `${String(n)} pixels differ` : "same pixels"}`);
    } else console.log(file);
  }
} finally {
  await browser.close();
  page2d.close();
}
writeFileSync(join(dir, `${game}-shots.json`), JSON.stringify(shots.map((s) => s.name)));
if (compare && differ) {
  console.log(`${String(differ)} picture(s) differ from the baseline`);
  process.exit(1);
}
