/**
 * `pnpm games:fps [game] [--seconds 20]`: measures the 2D game page's frame times in a real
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
const is3d =
  (readGameFolder(resolve("games", game)).manifest as { dimension: string }).dimension === "3d";
// a racer is measured on the busiest track of each cup (the most scenery, hazards and branches)
const LEVELS = is3d ? ["meadow", "beach", "caves", "town", "summit"] : ["1-1", "2-2", "3-2", "4-3"];
// a page of its own, so the measurement is of today's code even if an old `pnpm play` is up
const page2d = await (is3d ? open3dPage() : open2dPage());
const URL = page2d.url;

const browser = await chromium.launch({
  headless: false,
  args: [
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--window-size=1300,820",
  ],
});

interface Row {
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

function stats(deltas: number[]): Omit<Row, "level" | "throttle" | "stepMax"> {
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

for (const throttle of [1, 4]) {
  for (const level of LEVELS) {
    console.log(`running ${level} at ${throttle}x`);
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    await page.goto(`${URL}/?game=${game}&assist=1&test=1&seed=1`);
    await page.waitForFunction(() => "__forge" in globalThis, null, {
      timeout: 90000,
      polling: 250,
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    await page.evaluate(
      ([l]) =>
        (
          globalThis as never as { __forge: { test(c: string, a: unknown[]): Promise<unknown> } }
        ).__forge.test("start", [l, { seed: 1, assist: true }]),
      [level] as const,
    );
    await page.bringToFront();
    if (!is3d) await page.keyboard.down("ArrowRight");
    else await page.keyboard.down("Space"); // gas; a racer drives itself into the track edge and is carried back
    // warm up, then measure while the player runs right and jumps now and then
    const t0 = Date.now();
    await page.waitForTimeout(is3d ? 6000 : 2500); // the countdown and the first bend
    await page.evaluate(() =>
      (globalThis as never as { __forge: { resetFrames(): void } }).__forge.resetFrames(),
    );
    let turn = 0;
    while (Date.now() - t0 < (is3d ? 6000 : 2500) + seconds * 1000) {
      if (is3d) {
        // swing left and right so the camera, the scenery and the drift effects all work
        const key = turn++ % 2 ? "ArrowLeft" : "ArrowRight";
        await page.keyboard.down(key);
        await page.waitForTimeout(900);
        await page.keyboard.up(key);
        continue;
      }
      await page.keyboard.down("Space");
      await page.waitForTimeout(260);
      await page.keyboard.up("Space");
      await page.waitForTimeout(540);
    }
    const result = await page.evaluate(() => {
      const f = (
        globalThis as never as { __forge: { frames: number[]; info: { stepMs: { max: number } } } }
      ).__forge;
      return { frames: [...f.frames], stepMax: f.info.stepMs.max };
    });
    rows.push({ level, throttle, ...stats(result.frames), stepMax: result.stepMax });
    await context.close();
  }
}
await browser.close();
page2d.close();

const header = "level   cpu   frames    fps    p50    p95    p99  >20ms% >50ms%  stepMax";
console.log(`\n${game} at 1280x720, ${seconds}s per level\n${header}`);
for (const r of rows) {
  console.log(
    `${r.level.padEnd(6)} ${`${r.throttle}x`.padStart(4)} ${String(r.frames).padStart(8)} ${r.fps.toFixed(1).padStart(6)} ` +
      `${r.p50.toFixed(1).padStart(6)} ${r.p95.toFixed(1).padStart(6)} ${r.p99.toFixed(1).padStart(6)} ` +
      `${r.over20.toFixed(2).padStart(7)} ${r.over50.toFixed(2).padStart(6)} ${r.stepMax.toFixed(1).padStart(8)}`,
  );
}
// 2D holds the 60 fps budget; the 3D racer's gate is 30 fps (p95 at most 33.3 ms, at most 1% of
// frames over 50 ms), with 60 fps as the goal (the p95 column shows how close it gets)
const failed = rows.filter((r) =>
  is3d ? r.p95 > 33.3 || r.over50 > 1 : r.p95 > 16.7 || r.over20 > 1,
);
mkdirSync(".forge", { recursive: true });
writeFileSync(".forge/fps.json", JSON.stringify(rows, null, 2));
console.log(
  failed.length ? `\nOVER BUDGET: ${failed.length} run(s)` : "\nWithin budget in every run.",
);
process.exit(failed.length ? 1 : 0);
