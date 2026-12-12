/**
 * `pnpm games:fps [game] [--seconds 20]`: measures the 2D game page's frame times in a real
 * (headed) Chromium at 1280x720, normally and with the CPU slowed 4x, and checks the 60 fps
 * budget: p95 frame time at most 16.7 ms and at most 1% of frames over 20 ms.
 *
 * Needs Playwright's Chromium (`npx playwright install chromium`). Starts the 2D dev page if it
 * isn't already running and stops it again if it started it. Not part of `pnpm check`.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const game = args[0] && !args[0].startsWith("--") ? args[0] : "lumi";
const seconds = Number(args[args.indexOf("--seconds") + 1] || 20);
const LEVELS = ["1-1", "2-2", "3-2", "4-3"];
const URL = "http://localhost:5176";

async function up(): Promise<boolean> {
  try {
    return (await fetch(URL)).ok;
  } catch {
    return false;
  }
}

let server: ChildProcess | undefined;
if (!(await up())) {
  server = spawn("pnpm", ["play:2d"], { stdio: "ignore", shell: true });
  for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 1000));
  if (!(await up())) throw new Error("the 2D page did not start");
}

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
  stepMax: number;
}
const rows: Row[] = [];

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
    await page.keyboard.down("ArrowRight");
    // warm up, then measure while the player runs right and jumps now and then
    const t0 = Date.now();
    await page.waitForTimeout(2500);
    await page.evaluate(() =>
      (globalThis as never as { __forge: { resetFrames(): void } }).__forge.resetFrames(),
    );
    while (Date.now() - t0 < 2500 + seconds * 1000) {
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
server?.kill();

const header = "level   cpu   frames    fps    p50    p95    p99  >20ms%  stepMax";
console.log(`\n${game} at 1280x720, ${seconds}s per level\n${header}`);
for (const r of rows) {
  console.log(
    `${r.level.padEnd(6)} ${`${r.throttle}x`.padStart(4)} ${String(r.frames).padStart(8)} ${r.fps.toFixed(1).padStart(6)} ` +
      `${r.p50.toFixed(1).padStart(6)} ${r.p95.toFixed(1).padStart(6)} ${r.p99.toFixed(1).padStart(6)} ` +
      `${r.over20.toFixed(2).padStart(7)} ${r.stepMax.toFixed(1).padStart(8)}`,
  );
}
const failed = rows.filter((r) => r.p95 > 16.7 || r.over20 > 1);
mkdirSync(".forge", { recursive: true });
writeFileSync(".forge/fps.json", JSON.stringify(rows, null, 2));
console.log(
  failed.length ? `\nOVER BUDGET: ${failed.length} run(s)` : "\nWithin budget in every run.",
);
process.exit(failed.length ? 1 : 0);
