/**
 * `pnpm games:shots [game] [levels…] [--at 0.1,0.45,0.8]`: screenshots of a 2D game's levels at
 * 1280x720, taken where the game's own pilot has got to (a share of the way to the goal), into
 * `.forge/shots/`. For looking at levels before a playtest. Needs Playwright's Chromium.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { open2dPage } from "./page-2d.ts";

const args = process.argv.slice(2);
const atIndex = args.indexOf("--at");
const marks = (atIndex >= 0 ? args[atIndex + 1]! : "0.1,0.45,0.8").split(",").map(Number);
const plain = args.filter((a, i) => !a.startsWith("--") && (atIndex < 0 || i !== atIndex + 1));
const game = plain[0] ?? "lumi";
const only = plain.slice(1);

type Forge = {
  test(call: string, args?: unknown[]): Promise<unknown>;
  host: { pause(): void; resume(): void };
};

const page2d = await open2dPage();
const browser = await chromium.launch();
mkdirSync(".forge/shots", { recursive: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  await page.goto(`${page2d.url}/?game=${game}&test=1&seed=1`);
  await page.waitForFunction(() => "__forge" in globalThis, null, { timeout: 90000 });
  const levels = (await page.evaluate(() =>
    (globalThis as never as { __forge: Forge }).__forge.test("levels"),
  )) as string[];
  for (const level of levels.filter((l) => !only.length || only.includes(l))) {
    await page.evaluate(
      ([l]) =>
        (globalThis as never as { __forge: Forge }).__forge.test("start", [
          l,
          { seed: 1, assist: true },
        ]),
      [level] as const,
    );
    for (const [i, mark] of marks.entries()) {
      // step with the pilot (the page's own loop paused) until it is this far along
      await page.evaluate(async (target) => {
        const f = (globalThis as never as { __forge: Forge }).__forge;
        f.host.pause();
        for (let n = 0; n < 60 * 300; n++) {
          const st = (await f.test("status")) as { progress: number; outcome: string };
          if (st.progress >= target || st.outcome !== "playing") break;
          await f.test("step", [await f.test("pilot")]);
        }
        f.host.resume();
      }, mark);
      await page.waitForTimeout(500);
      const file = `.forge/shots/${game}-${level}-${i + 1}.png`;
      await page.screenshot({ path: file });
      console.log(file);
    }
  }
} finally {
  await browser.close();
  page2d.close();
}
