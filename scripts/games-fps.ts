/**
 * `pnpm games:fps [game] [--seconds 20] [--tier low|medium|high|all] [--cpu 1,4]`: measures the 2D game page's frame times in a real
 * (headed) Chromium at 1280x720, normally and with the CPU slowed 4x, and checks the 60 fps
 * budget: p95 frame time at most 16.7 ms and at most 1% of frames over 20 ms.
 *
 * Needs Playwright's Chromium (`npx playwright install chromium`). Starts the 2D dev page on a
 * port of its own (`FORGE_2D_PORT`, default 5186) and stops it after. Not part of `pnpm check`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { open2dPage, open3dPage } from "./page-2d.ts";
import { readGameFolder } from "./game-folder.ts";

const args = process.argv.slice(2);
const game = args[0] && !args[0].startsWith("--") ? args[0] : "lumi";
const secondsAt = args.indexOf("--seconds");
const seconds = secondsAt >= 0 ? Number(args[secondsAt + 1]) || 20 : 20;
// the look tier(s) to measure (3D only): low, medium (default), high, or all three
const tierAt = args.indexOf("--tier");
const tierArg = tierAt >= 0 ? args[tierAt + 1]! : "medium";
const TIERS = tierArg === "all" ? ["low", "medium", "high"] : [tierArg];
// the CPU slowdowns to measure
// tuning: settings of the tier to override, as JSON (`--x '{"bloom":false}'`)
const xAt = args.indexOf("--x");
const xArg = xAt >= 0 ? `&x=${encodeURIComponent(args[xAt + 1]!)}` : "";
const slowAt = args.indexOf("--cpu");
const SLOWDOWNS = slowAt >= 0 ? args[slowAt + 1]!.split(",").map(Number) : [1, 4];
const manifest = readGameFolder(resolve("games", game)).manifest as {
  dimension: string;
  family?: string;
};
const is3d = manifest.dimension === "3d";
const adventure = manifest.family === "adventure";
const shooter = manifest.family === "shooter";
// a horror night is measured while its own pilot walks the rounds (rooms, doors, the torch)
const horror = manifest.family === "horror";
// a racer is measured on the busiest track of each cup (the most scenery, hazards and branches)
const levelsAt = args.indexOf("--levels");
const LEVELS =
  levelsAt >= 0
    ? args[levelsAt + 1]!.split(",")
    : horror
      ? [
          "1-inventory",
          "2-sounding-room",
          "3-specimens",
          "4-last-performance",
          "5-below-stairs",
          "6-closing-time",
        ]
      : is3d
        ? ["meadow", "beach", "caves", "town", "summit"]
        : adventure
          ? ["thimblewick", "mossmere", "saltreed", "kelpglass", "highwhistle", "edge", "margin"]
          : shooter
            ? ["harbour", "canyon", "marsh", "frost", "gears", "tower", "starlight"].flatMap(
                (id) => [`${id}@half`, `${id}@boss`],
              )
            : ["1-1", "2-2", "3-2", "4-3"];
// a page of its own, so the measurement is of today's code even if an old `pnpm play` is up
const page2d = await (is3d ? open3dPage() : open2dPage());
const URL = page2d.url;

const browser = await chromium.launch({
  headless: false,
  args: [
    "--mute-audio",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--window-size=1300,820",
  ],
});

interface Row {
  tier: string;
  /** Milliseconds the surfaces took to paint in all, the longest single paint, and the world build. */
  paintMs: number;
  maxPaintMs: number;
  buildMs: number;
  level: string;
  throttle: number;
  frames: number;
  fps: number;
  p50: number;
  p95: number;
  p99: number;
  over20: number;
  over50: number;
  stepMax: number;
}
const rows: Row[] = [];

// A fresh dev server optimises its dependencies on the first load and reloads the page; load it
// once, and let that settle, so the measured runs are not interrupted.
{
  const warm = await browser.newPage();
  await warm.goto(`${URL}/?game=${game}&test=1&seed=1`).catch(() => undefined);
  await warm
    .waitForFunction(() => "__forge" in globalThis, null, { timeout: 90000, polling: 250 })
    .catch(() => undefined);
  await warm.waitForTimeout(8000);
  await warm.close();
}

function stats(
  deltas: number[],
): Omit<Row, "tier" | "paintMs" | "maxPaintMs" | "buildMs" | "level" | "throttle" | "stepMax"> {
  const sorted = [...deltas].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  const total = deltas.reduce((a, b) => a + b, 0);
  return {
    frames: deltas.length,
    fps: (deltas.length * 1000) / total,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    over20: (deltas.filter((d) => d > 20).length / deltas.length) * 100,
    over50: (deltas.filter((d) => d > 50).length / deltas.length) * 100,
  };
}

for (const tier of is3d ? TIERS : [""])
  for (const throttle of SLOWDOWNS) {
    for (const level of LEVELS) {
      console.log(`running ${level} at ${throttle}x${tier ? ` (${tier})` : ""}`);
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await context.newPage();
      await page.goto(
        `${URL}/?game=${game}&assist=1&test=1&seed=1${tier ? `&tier=${tier}` : ""}${xArg}`,
      );
      await page.waitForFunction(() => "__forge" in globalThis, null, {
        timeout: 90000,
        polling: 250,
      });
      if (process.env.SM)
        await page.evaluate(
          (m) => ((globalThis as never as { __sm: string }).__sm = m),
          process.env.SM,
        );
      // a shooter's `stage@half` or `stage@boss`: the pilot flies there first, at full speed
      const [levelId, mark] = level.split("@") as [string, string | undefined];
      await page.evaluate(
        ([l]) =>
          (
            globalThis as never as { __forge: { test(c: string, a: unknown[]): Promise<unknown> } }
          ).__forge.test("start", [l, { seed: 1, assist: true }]),
        [levelId] as const,
      );
      if (mark) {
        const to = mark === "boss" ? 1 : 0.5;
        for (let i = 0; i < 400; i++) {
          const done = await page.evaluate(
            (t) =>
              (
                globalThis as never as {
                  __forge: { test(c: string, a: unknown[]): Promise<unknown> };
                }
              ).__forge.test("warp", [t]),
            to,
          );
          if (done) break;
        }
      }
      if (horror)
        await page.evaluate(() =>
          (globalThis as never as { __forge: { pilot(on: boolean): void } }).__forge.pilot(true),
        );
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
      await page.bringToFront();
      if (horror) {
        // the pilot drives
      } else if (shooter)
        await page.keyboard.down("Space"); // fire all the way, weaving below
      else if (!is3d && !adventure) await page.keyboard.down("ArrowRight");
      else await page.keyboard.down("Space"); // gas; a racer drives itself into the track edge and is carried back
      // warm up, then measure while the player runs right and jumps now and then
      const t0 = Date.now();
      await page.waitForTimeout(is3d ? 6000 : 2500); // the countdown and the first bend
      await page.evaluate(() =>
        (globalThis as never as { __forge: { resetFrames(): void } }).__forge.resetFrames(),
      );
      let turn = 0;
      while (Date.now() - t0 < (is3d ? 6000 : 2500) + seconds * 1000) {
        if (horror) {
          await page.waitForTimeout(500);
          continue;
        }
        if (is3d) {
          // swing left and right so the camera, the scenery and the drift effects all work
          const key = turn++ % 2 ? "ArrowLeft" : "ArrowRight";
          await page.keyboard.down(key);
          await page.waitForTimeout(900);
          await page.keyboard.up(key);
          continue;
        }
        if (adventure) {
          // walk a square, rolling and swinging now and then, so tiles, lights and effects all work
          const dir = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"][turn++ % 4]!;
          await page.keyboard.down(dir);
          await page.keyboard.press("KeyJ");
          await page.waitForTimeout(500);
          await page.keyboard.press("Space");
          await page.waitForTimeout(250);
          await page.keyboard.up(dir);
          continue;
        }
        if (shooter) {
          const dir = ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"][turn++ % 4]!;
          await page.keyboard.down(dir);
          await page.waitForTimeout(700);
          await page.keyboard.up(dir);
          continue;
        }
        await page.keyboard.down("Space");
        await page.waitForTimeout(260);
        await page.keyboard.up("Space");
        await page.waitForTimeout(540);
      }
      const result = await page.evaluate(() => {
        const f = (
          globalThis as never as {
            __forge: {
              frames: number[];
              info: { stepMs: { max: number } };
              renderer?: {
                textures?: { stats: { paintMs: number; maxPaintMs: number } };
                stats?: { level: { buildMs: number } | null };
              };
            };
          }
        ).__forge;
        const r = f.renderer;
        return {
          frames: [...f.frames],
          stepMax: f.info.stepMs.max,
          paintMs: r?.textures?.stats.paintMs ?? 0,
          maxPaintMs: r?.textures?.stats.maxPaintMs ?? 0,
          buildMs: r?.stats?.level?.buildMs ?? 0,
        };
      });
      rows.push({
        tier,
        level,
        throttle,
        ...stats(result.frames),
        stepMax: result.stepMax,
        paintMs: result.paintMs,
        maxPaintMs: result.maxPaintMs,
        buildMs: result.buildMs,
      });
      await context.close();
    }
  }
await browser.close();
page2d.close();

const LW = Math.max(6, ...LEVELS.map((l) => l.length));
const header =
  "tier    " +
  "level".padEnd(LW) +
  "  cpu   frames    fps    p50    p95    p99  >20ms% >50ms%  stepMax  paint  maxpaint  build";
console.log(`\n${game} at 1280x720, ${seconds}s per level\n${header}`);
for (const r of rows) {
  console.log(
    `${(r.tier || "-").padEnd(7)} ${r.level.padEnd(LW)} ${`${r.throttle}x`.padStart(4)} ${String(r.frames).padStart(8)} ${r.fps.toFixed(1).padStart(6)} ` +
      `${r.p50.toFixed(1).padStart(6)} ${r.p95.toFixed(1).padStart(6)} ${r.p99.toFixed(1).padStart(6)} ` +
      `${r.over20.toFixed(2).padStart(7)} ${r.over50.toFixed(2).padStart(6)} ${r.stepMax.toFixed(1).padStart(8)} ` +
      `${r.paintMs.toFixed(0).padStart(6)} ${r.maxPaintMs.toFixed(0).padStart(9)} ${r.buildMs.toFixed(0).padStart(6)}`,
  );
}
// 2D holds the 60 fps budget; the 3D racer's gate is 30 fps (p95 at most 33.3 ms, at most 1% of
// frames over 50 ms), with 60 fps as the goal (the p95 column shows how close it gets). Only the
// tier a device starts at (Medium) and below must hold it; High is for a PC and is reported.
const failed = rows.filter(
  (r) => r.tier !== "high" && (is3d ? r.p95 > 33.3 || r.over50 > 1 : r.p95 > 16.7 || r.over20 > 1),
);
mkdirSync(".forge", { recursive: true });
writeFileSync(".forge/fps.json", JSON.stringify(rows, null, 2));
console.log(
  failed.length ? `\nOVER BUDGET: ${failed.length} run(s)` : "\nWithin budget in every run.",
);
process.exit(failed.length ? 1 : 0);
