/**
 * `pnpm games:shots [game] [levels…] [--at 0.1,0.45,0.8] [--tier low|medium|high]`: screenshots of a game's levels (2D, or 3D racing tracks) at
 * 1280x720, taken where the game's own pilot has got to (a share of the way to the goal), into
 * `.forge/shots/`. For looking at levels before a playtest. Needs Playwright's Chromium. With
 * `--baseline <dir>` or `--compare <dir>`: the same pictures, pixel for pixel, before and after a
 * change to an adapter (scripts/look-diff.ts).
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import * as lib from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { NO_BUTTONS, type PadState } from "@forge/game-lib";
import { chromium } from "playwright";
import { createWorkerCore } from "../game-lib/src/host/worker-core.ts";
import { RUNTIMES } from "../game-lib/src/host/runtimes.ts";
import { readGameFolder } from "./game-folder.ts";
import { open2dPage, open3dPage } from "./page-2d.ts";

const args = process.argv.slice(2);
if (args.includes("--baseline") || args.includes("--compare")) {
  // the same pictures, pixel for pixel, before and after a change (scripts/look-diff.ts)
  await import("./look-diff.ts");
  process.exit(0);
}
const tierIndex = args.indexOf("--tier");
const tier = tierIndex >= 0 ? args[tierIndex + 1]! : "";
const atIndex = args.indexOf("--at");
const marks = (atIndex >= 0 ? args[atIndex + 1]! : "0.1,0.45,0.8").split(",").map(Number);
const plain = args.filter(
  (a, i) =>
    !a.startsWith("--") &&
    (atIndex < 0 || i !== atIndex + 1) &&
    (tierIndex < 0 || i !== tierIndex + 1),
);
const game = plain[0] ?? "lumi";
const manifest = readGameFolder(resolve("games", game)).manifest as {
  dimension: string;
  family?: string;
};
/** An adventure is shot room by room: wherever the pilot has just walked into a new room. */
const byRoom = manifest.family === "adventure";
const only = plain.slice(1);

type Forge = {
  test(call: string, args?: unknown[]): Promise<unknown>;
  host: { pause(): void; resume(): void };
};

/**
 * The game's own worker, run in Node without the sandbox: the pilot is slow in the page (each
 * call crosses to the worker and back), so its moves are planned here and replayed there. The
 * game is deterministic for a seed, so the page ends up in the same place.
 */
async function planner(): Promise<{
  plan(level: string): { pads: PadState[]; at: number[] };
}> {
  const built = await buildBundle(readGameFolder(resolve("games", game)));
  if (!built.bundle) throw new Error(built.errors.join("\n"));
  const bundle = built.bundle;
  let reply: unknown;
  const core = createWorkerCore({
    post: (m) => {
      if (m.type === "testResult") reply = m.error === undefined ? m.value : new Error(m.error);
    },
    now: () => 0,
    makeCompartment: (globals) => ({
      evaluate: (code: string) =>
        new Function(...Object.keys(globals), `return (${code});`)(...Object.values(globals)),
    }),
    harden: (v) => v,
    api: lib as unknown as Record<string, unknown>,
    runtimes: RUNTIMES,
  });
  core.onMessage({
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
    save: null,
    seed: 1,
    assist: { invulnerable: true },
    test: true,
    maxSaveBytes: 4096,
  });
  let id = 0;
  const call = (name: string, args: unknown[] = []): unknown => {
    reply = undefined;
    core.onMessage({ type: "test", id: ++id, call: name, args });
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return {
    plan(level) {
      call("start", [level, { seed: 1, assist: true }]);
      const pads: PadState[] = [];
      const at: number[] = [];
      let room = "";
      const visited = new Set<string>();
      for (let n = 0; n < 60 * 400 && (byRoom || at.length < marks.length); n++) {
        const st = call("status") as { progress: number; outcome: string };
        if (byRoom) {
          const f = call("facts") as { area: string; x: number; y: number };
          const here = `${f.area}:${String(Math.floor(f.x / 20))},${String(Math.floor(f.y / 11))}`;
          if (here !== room && f.area) {
            room = here;
            if (!visited.has(here)) {
              visited.add(here);
              at.push(pads.length + 40); // a moment in, so the hero is off the doorway
            }
          }
        } else
          while (
            at.length < marks.length &&
            (st.progress >= marks[at.length]! || st.outcome !== "playing")
          )
            at.push(pads.length);
        if (st.outcome !== "playing") break;
        const pad = (call("pilot") as PadState | undefined) ?? NO_BUTTONS;
        pads.push(pad);
        call("step", [pad]);
      }
      if (!byRoom) while (at.length < marks.length) at.push(pads.length);
      return { pads, at: at.map((a) => Math.min(a, pads.length)) };
    },
  };
}

const plans = await planner();
// the manifest's dimension says which dev page draws the game
const dimension = manifest.dimension;
const page2d = await (dimension === "3d" ? open3dPage() : open2dPage());
const browser = await chromium.launch({ args: ["--mute-audio"] });
mkdirSync(".forge/shots", { recursive: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" || m.text().startsWith("game stopped"))
      console.log("  [page]", m.text().slice(0, 400));
  });
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message.slice(0, 400)));
  await page.goto(`${page2d.url}/?game=${game}&test=1&seed=1${tier ? `&tier=${tier}` : ""}`);
  await page.waitForFunction(() => "__forge" in globalThis, null, { timeout: 90000 });
  const levels = (await page.evaluate(() =>
    (globalThis as never as { __forge: Forge }).__forge.test("levels"),
  )) as string[];
  for (const level of levels.filter((l) => !only.length || only.includes(l))) {
    const { pads, at } = plans.plan(level);
    if (byRoom) {
      // one replay, stopping at each room the pilot entered
      await page.evaluate(async (l) => {
        const f = (globalThis as never as { __forge: Forge }).__forge;
        f.host.pause();
        await f.test("start", [l, { seed: 1, assist: true }]);
      }, level);
      let done = 0;
      for (const [i, frame] of at.entries()) {
        const batch = pads.slice(done, frame);
        done = frame;
        await page.evaluate(async (b) => {
          const f = (globalThis as never as { __forge: Forge }).__forge;
          for (let k = 0; k < b.length; k += 120)
            await Promise.all(b.slice(k, k + 120).map((p) => f.test("step", [p])));
          f.host.resume();
        }, batch);
        await page.waitForTimeout(500);
        const file = `.forge/shots/${game}-${level}-${String(i + 1).padStart(2, "0")}.png`;
        await page.screenshot({ path: file });
        console.log(file);
        await page.evaluate(() => (globalThis as never as { __forge: Forge }).__forge.host.pause());
      }
      continue;
    }
    for (const [i, frame] of at.entries()) {
      // from the start each time, paused, so the page's own loop adds no frames the plan
      // doesn't have; then the planned moves a batch at a time, and the page runs on to draw
      await page.evaluate(
        async ([l, batch]) => {
          const f = (globalThis as never as { __forge: Forge }).__forge;
          f.host.pause();
          await f.test("start", [l, { seed: 1, assist: true }]);
          for (let k = 0; k < batch.length; k += 120)
            await Promise.all(batch.slice(k, k + 120).map((p) => f.test("step", [p])));
          f.host.resume();
        },
        [level, pads.slice(0, frame)] as const,
      );
      if (frame === pads.length && i < at.length - 1)
        console.log(`${level}: the pilot finished before ${String(marks[i + 1])}`);
      await page.waitForTimeout(200);
      // the surfaces are painted one a frame: have them all there before the picture
      await page.evaluate(() => {
        const f = (
          globalThis as never as { __forge: { renderer?: { textures?: { flush(): void } } } }
        ).__forge;
        f.renderer?.textures?.flush();
      });
      await page.waitForTimeout(300);
      const file = `.forge/shots/${game}-${level}-${i + 1}.png`;
      await page.screenshot({ path: file });
      console.log(file);
    }
  }
} finally {
  await browser.close();
  page2d.close();
}
