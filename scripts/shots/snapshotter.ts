/**
 * The look check's snapshotter on a PC (session 14): the made game on the unchanged dev pages in
 * headless Chromium, where its own pilot has got to, 640 x 360. The pilot's moves are planned in
 * Node (the game is deterministic for a seed) and replayed in the page, as `pnpm games:shots`
 * does. The device uses a hidden game window in shell main instead.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as lib from "@forge/game-lib";
import { type Bundle, NO_BUTTONS, type PadState } from "@forge/game-lib";
import { chromium } from "playwright";
import type { Shot, Snapshotter } from "../../ai-service/src/make/look.ts";
import { RUNTIMES } from "../../game-lib/src/host/runtimes.ts";
import { createWorkerCore } from "../../game-lib/src/host/worker-core.ts";
import { openPageWith } from "../page-2d.ts";

type Forge = {
  test(call: string, args?: unknown[]): Promise<unknown>;
  host: { pause(): void; resume(): void };
  renderer?: { textures?: { flush(): void } };
};

/** 7 s at 60 Hz: the opening hint lasts 5 s and a boss takes a moment to come on. */
const MIN_FRAMES = 60 * 7;
/** At most 3 s more, while text is still typing out. */
const SETTLE_FRAMES = 60 * 3;

/** The game's worker in Node, without the sandbox, as a function to call its test interface. */
function testCalls(bundle: Bundle): (name: string, args?: unknown[]) => unknown {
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
  return call;
}

/** The game's own levels, from its test interface: not the whole game, nor a track's other classes. */
export const levelsOf = (bundle: Bundle): string[] => {
  const list = testCalls(bundle)("levels") as readonly (string | { id: string })[];
  return list
    .map((l) => (typeof l === "string" ? l : l.id))
    .filter((l) => l !== "game" && !l.includes("@"));
};

/** The pads that take the pilot to `at` of the way through a level. */
export function planPads(bundle: Bundle, level: string, at: number): PadState[] {
  const call = testCalls(bundle);
  call("start", [level, { seed: 1, assist: true }]);
  const pads: PadState[] = [];
  for (let n = 0; n < 60 * 300; n++) {
    const st = call("status") as { progress: number; outcome: string };
    if (st.outcome !== "playing") break;
    // at least a few seconds in, so the level's opening (its title, the controls hint, a boss's
    // entrance) is over: a picture of the opening shows none of what the level looks like
    if (st.progress > at && n >= MIN_FRAMES) break;
    const pad = (call("pilot") as PadState | undefined) ?? NO_BUTTONS;
    pads.push(pad);
    call("step", [pad]);
  }
  // a line of dialogue types out letter by letter: let it finish (talk holds the world still),
  // or the picture shows its first letter alone
  for (
    let n = 0;
    n < SETTLE_FRAMES && JSON.stringify(call("scene") ?? "").includes('"chars":');
    n++
  ) {
    pads.push(NO_BUTTONS);
    call("step", [NO_BUTTONS]);
  }
  return pads;
}

/** A 1280 x 720 picture of one plain colour is smaller than this: the scene isn't drawn yet. */
const BLANK_BYTES = 12_000;

/**
 * Drawn in software unless `FORGE_SHOTS_GPU=1`: the graphics card is faster for a 3D page, but
 * on the owner's PC the driver reset twice on a day of GPU-drawn pictures and the PC then froze
 * (2026-12-18), so it is off by default. These pictures are looked at, never compared pixel for
 * pixel (`games-shots.ts` always stays in software).
 */
const GPU =
  process.platform === "win32" && process.env.FORGE_SHOTS_GPU === "1"
    ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"]
    : [];

export function playwrightSnapshotter(
  options: {
    port?: number;
    /** 1280 x 720 pictures, for judging how a game is drawn. */ full?: boolean;
  } = {},
): Snapshotter {
  return {
    async shoot(bundle: Bundle, shots: readonly Shot[]): Promise<string[]> {
      if (shots.length === 0) return [];
      // planned before a page is open: a page draws all the time, and that is what keeps a PC busy
      const plans = shots.map((s) => planPads(bundle, s.level, s.at));
      const dir = mkdtempSync(join(tmpdir(), "forge-shots-"));
      const id = bundle.manifest.id;
      writeFileSync(join(dir, `${id}.forge.json`), JSON.stringify(bundle));
      const three = bundle.manifest.dimension === "3d";
      // the port asked for, or the next free one (another dev page may hold it)
      const first = options.port ?? Number(process.env.FORGE_SHOTS_PORT ?? 5188);
      let page2d: Awaited<ReturnType<typeof openPageWith>> | undefined;
      for (let port = first; !page2d; port += 31) {
        try {
          page2d = await openPageWith(
            three ? "@forge/adapter-babylon" : "@forge/adapter-pixi",
            resolve(import.meta.dirname, three ? "made-3d.config.ts" : "made-2d.config.ts"),
            port,
            { FORGE_MADE_DIR: dir },
          );
        } catch (e) {
          if (!/already in use/.test(String(e)) || port > first + 31 * 8) throw e;
        }
      }
      const browser = await chromium.launch({ args: ["--mute-audio", ...GPU] });
      const out: string[] = [];
      try {
        const page = await (
          await browser.newContext({ viewport: { width: 1280, height: 720 } })
        ).newPage();
        await page.goto(`${page2d.url}/?game=${id}&test=1&seed=1&tier=low`, { timeout: 90000 });
        // the page is up once its game answers: its worker starts a little after the page does
        await page.waitForFunction(
          () =>
            (globalThis as never as { __forge?: Forge }).__forge?.test("levels").then(
              () => true,
              () => false,
            ) ?? false,
          null,
          { timeout: 90000, polling: 500 },
        );
        for (const [i, shot] of shots.entries()) {
          const pads = plans[i]!;
          await page.evaluate(
            async ([l, batch]) => {
              const f = (globalThis as never as { __forge: Forge }).__forge;
              f.host.pause();
              await f.test("start", [l, { seed: 1, assist: true }]);
              for (let k = 0; k < batch.length; k += 120)
                await Promise.all(batch.slice(k, k + 120).map((p) => f.test("step", [p])));
              f.host.resume();
            },
            [shot.level, pads] as const,
          );
          await page.evaluate(() => {
            const g = globalThis as never as {
              dispatchEvent(e: unknown): void;
              KeyboardEvent: new (type: string, init: { code: string }) => unknown;
              document: { querySelectorAll(s: string): { style: { display: string } }[] };
            };
            // hints as the handheld shows them: a synthetic press (an unused key) says "device"
            g.dispatchEvent(new g.KeyboardEvent("keydown", { code: "F24" }));
            g.dispatchEvent(new g.KeyboardEvent("keyup", { code: "F24" }));
            // and none of the dev page's own lines (fps, faults)
            for (const el of g.document.querySelectorAll("#debug, .debug"))
              el.style.display = "none";
          });
          await page.waitForTimeout(300);
          await page.evaluate(() =>
            (globalThis as never as { __forge: Forge }).__forge.renderer?.textures?.flush(),
          );
          await page.waitForTimeout(300);
          let png = await page.screenshot();
          // a busy machine can be seconds late with a big 3D level
          for (let n = 0; n < 20 && png.length < BLANK_BYTES; n++) {
            await page.waitForTimeout(1000);
            png = await page.screenshot();
          }
          const full = png.toString("base64");
          if (options.full) {
            out.push(full);
            continue;
          }
          // half size for the judge: smaller and cheaper, and still readable
          out.push(
            await page.evaluate(async (png) => {
              // runs in the page: DOM names through globalThis (this file has no DOM types)
              const dom = globalThis as never as {
                Image: new () => { src: string; decode(): Promise<void> };
                document: {
                  createElement(tag: "canvas"): {
                    width: number;
                    height: number;
                    getContext(k: "2d"): {
                      imageSmoothingEnabled: boolean;
                      drawImage(...a: unknown[]): void;
                    } | null;
                    toDataURL(type: string): string;
                  };
                };
              };
              const img = new dom.Image();
              img.src = `data:image/png;base64,${png}`;
              await img.decode();
              const c = dom.document.createElement("canvas");
              c.width = 640;
              c.height = 360;
              const g = c.getContext("2d")!;
              // nearest pixel: smoothing makes pixel art and pixel fonts look soft to the judge
              g.imageSmoothingEnabled = false;
              g.drawImage(img, 0, 0, 640, 360);
              return c.toDataURL("image/png").slice("data:image/png;base64,".length);
            }, full),
          );
        }
      } finally {
        await browser.close();
        page2d.close();
        rmSync(dir, { recursive: true, force: true });
      }
      return out;
    },
  };
}
