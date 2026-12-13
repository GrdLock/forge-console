/**
 * `pnpm games:walk [game]`: walks a game's own menus on the real page with real key presses,
 * the way a player does, and checks the whole way that the page counts no scene fault and has not
 * stopped the game. `games:test` plays levels through the bot's `start()`, which skips all of
 * this, so a screen the bot never visits could be broken and nothing would notice.
 *
 * Racing (`whizzwood`): the title, the story (read through, and skipped with B), the home menu,
 * the cups (class, items), the trial list, the garage (every row, every choice, a buy), the
 * options, the countdown tour, a race, the pause menu (resume, restart, both helpers, quit) and
 * back out. Platformer (`lumi`): the title, the story, the map, a level, the pause menu and out.
 *
 * Needs Playwright's Chromium (a headed window, so the frame loop runs). Starts the dev page for
 * the game's dimension on a port of its own. Screenshots land in `.forge/walk/`.
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright";
import { readGameFolder } from "./game-folder.ts";
import { open2dPage, open3dPage } from "./page-2d.ts";

const game = process.argv[2] ?? "whizzwood";
const dimension = (readGameFolder(resolve("games", game)).manifest as { dimension: string })
  .dimension;
const out = resolve(".forge", "walk");
mkdirSync(out, { recursive: true });

type Forge = {
  host: { faults: number; running: boolean };
  info: { faults: number };
  test(call: string, args?: unknown[]): Promise<unknown>;
};
const problems: string[] = [];
let steps = 0;

const pageServer = await (dimension === "3d" ? open3dPage() : open2dPage());
const browser = await chromium.launch({
  headless: false,
  args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
});

async function open(tag: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`${tag}: page error: ${e.message.slice(0, 200)}`));
  await page.goto(`${pageServer.url}/?game=${game}&test=1&seed=1`);
  await page.waitForFunction(() => "__forge" in globalThis, null, { timeout: 90000 });
  await page.bringToFront();
  await page.waitForTimeout(1500);
  return page;
}

const state = (page: Page) =>
  page.evaluate(async () => {
    const f = (globalThis as never as { __forge: Forge }).__forge;
    const facts = (await f.test("facts")) as { screen?: string };
    return { screen: facts.screen ?? "?", faults: f.host.faults, running: f.host.running };
  });

/** Presses a key, waits a moment and checks nothing broke; returns the screen it ended on. */
async function press(
  page: Page,
  tag: string,
  key: string,
  wait = 350,
  delay = 70,
): Promise<string> {
  await page.keyboard.press(key, { delay });
  await page.waitForTimeout(wait);
  const s = await state(page);
  steps++;
  if (s.faults > 0) problems.push(`${tag}: ${s.faults} scene faults after ${key} (on ${s.screen})`);
  if (!s.running) problems.push(`${tag}: the game stopped after ${key} (on ${s.screen})`);
  return s.screen;
}

async function expectScreen(page: Page, tag: string, want: string | string[]): Promise<void> {
  const wants = Array.isArray(want) ? want : [want];
  const s = await state(page);
  if (!wants.includes(s.screen)) problems.push(`${tag}: on "${s.screen}", wanted "${wants[0]}"`);
}

/** Presses `key` until the game is on `screen` (at most `max` times). */
async function until(page: Page, tag: string, key: string, screen: string, max = 12) {
  for (let i = 0; i < max; i++) {
    if ((await state(page)).screen === screen) return;
    await press(page, tag, key);
  }
  await expectScreen(page, tag, screen);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${out}/${game}-${name}.png` });
}

/** Holds a key for `ms` while the game keeps running, checking for faults after. */
async function hold(page: Page, tag: string, keys: string[], ms: number): Promise<void> {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(ms);
  for (const k of keys) await page.keyboard.up(k);
  const s = await state(page);
  steps++;
  if (s.faults > 0) problems.push(`${tag}: ${s.faults} scene faults while driving`);
  if (!s.running) problems.push(`${tag}: the game stopped while driving`);
}

async function walkRacer(): Promise<void> {
  // --- the story skipped with B, then read through with A, each on a fresh save -------------------
  for (const way of ["skip", "read"]) {
    const t = `story ${way}`;
    const page = await open(t);
    await expectScreen(page, t, "title");
    await shot(page, `title-${way}`);
    await press(page, t, "Space"); // A
    await expectScreen(page, t, "story");
    await shot(page, `story-${way}`);
    // the skip is a quick tap (down and up within one frame), the way a script or a fast thumb
    // presses it; the read-through holds each key for a moment
    if (way === "skip") await press(page, t, "KeyJ", 350, 0);
    else await until(page, t, "Space", "home");
    await expectScreen(page, t, "home");
    if (way === "read") {
      await shot(page, "home");
      await menus(page);
      await race(page);
    }
    await page.context().close();
  }
}

async function menus(page: Page): Promise<void> {
  const t = "menus";
  // home: each of the four items, in and back out with B
  for (const [i, screen] of ["cups", "trial", "garage", "options"].entries()) {
    for (let k = 0; k < i; k++) await press(page, t, "ArrowDown");
    await press(page, t, "Space");
    await expectScreen(page, t, screen);
    await shot(page, screen);
    if (screen === "cups") {
      for (const k of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft", "KeyK", "KeyK"])
        await press(page, t, k); // the class, the items switch
      for (const k of ["ArrowDown", "ArrowDown", "ArrowUp"]) await press(page, t, k);
    } else if (screen === "trial") {
      for (const k of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp"]) await press(page, t, k);
    } else if (screen === "garage") {
      // every row, every choice, and A on each (equip, buy or "too dear")
      for (let row = 0; row < 5; row++) {
        for (let c = 0; c < 9; c++) {
          await press(page, t, "ArrowRight", 120);
          await press(page, t, "Space", 120);
        }
        if (row === 1) await shot(page, "garage-wheels");
        await press(page, t, "ArrowDown");
      }
      await shot(page, "garage-flag");
    } else {
      for (const k of ["Space", "ArrowDown", "Space", "ArrowDown"]) await press(page, t, k);
      await shot(page, "options-changed");
    }
    await press(page, t, "KeyJ"); // B: back to home
    await expectScreen(page, t, "home");
  }
  // B on home goes to the title, A comes back
  await press(page, t, "KeyJ");
  await expectScreen(page, t, "title");
  await press(page, t, "Space");
  await expectScreen(page, t, "home");
}

async function race(page: Page): Promise<void> {
  const t = "race";
  // a cup race: home → cups → A
  await press(page, t, "Space");
  await expectScreen(page, t, "cups");
  await press(page, t, "ArrowUp"); // the menus left the cursor on a locked cup
  await press(page, t, "Space");
  await expectScreen(page, t, ["tour", "race"]);
  await page.waitForTimeout(1200);
  await shot(page, "tour");
  await until(page, t, "Space", "race", 4); // A skips the tour
  await page.waitForTimeout(3600); // the countdown
  await hold(page, t, ["Space", "ArrowRight"], 2500);
  await hold(page, t, ["Space", "ArrowLeft", "KeyQ"], 2500); // gas, steer and drift
  await press(page, t, "KeyK"); // an item, if there is one
  await press(page, t, "KeyL"); // look back
  await shot(page, "race");
  // pause: resume, restart, both helpers, then quit
  await press(page, t, "Enter");
  await expectScreen(page, t, "pause");
  await shot(page, "pause");
  await press(page, t, "ArrowDown");
  await press(page, t, "ArrowDown");
  await press(page, t, "Space"); // auto-gas
  await press(page, t, "ArrowDown");
  await press(page, t, "Space"); // steering help
  await press(page, t, "ArrowUp");
  await press(page, t, "ArrowUp");
  await press(page, t, "ArrowUp");
  await press(page, t, "Space"); // resume
  await expectScreen(page, t, "race");
  await press(page, t, "Enter");
  await press(page, t, "ArrowDown");
  await press(page, t, "Space"); // restart
  await page.waitForTimeout(800);
  await until(page, t, "Space", "race", 4);
  await hold(page, t, ["Space"], 1500);
  await press(page, t, "Enter");
  for (let i = 0; i < 4; i++) await press(page, t, "ArrowDown");
  await press(page, t, "Space"); // quit to the menu
  await expectScreen(page, t, "home");
  // a trial: home → trial → A, then out with B from the pause menu's quit
  await press(page, t, "ArrowDown");
  await press(page, t, "Space");
  await expectScreen(page, t, "trial");
  await press(page, t, "ArrowUp");
  await press(page, t, "ArrowUp");
  await press(page, t, "Space");
  await page.waitForTimeout(500);
  await until(page, t, "Space", "race", 4);
  await hold(page, t, ["Space", "ArrowRight"], 1500);
  await press(page, t, "Enter");
  for (let i = 0; i < 4; i++) await press(page, t, "ArrowDown");
  await press(page, t, "Space");
  await expectScreen(page, t, "home");
}

async function walkPlatformer(): Promise<void> {
  for (const way of ["skip", "read"]) {
    const t = `lumi ${way}`;
    const page = await open(t);
    await expectScreen(page, t, "title");
    await shot(page, `title-${way}`);
    await press(page, t, "Space");
    const s = (await state(page)).screen;
    if (s === "story") {
      await shot(page, `story-${way}`);
      if (way === "skip") await press(page, t, "KeyJ");
      else await until(page, t, "Space", "map", 14);
    }
    await expectScreen(page, t, "map");
    if (way === "read") {
      await shot(page, "map");
      await press(page, t, "Space"); // the first level
      await page.waitForTimeout(1500);
      await expectScreen(page, t, "level");
      await hold(page, t, ["ArrowRight"], 2500);
      await hold(page, t, ["ArrowRight", "Space"], 1500);
      await shot(page, "level");
      await press(page, t, "Enter");
      await expectScreen(page, t, "pause");
      await shot(page, "pause");
      for (const k of ["ArrowDown", "ArrowUp", "Enter"]) await press(page, t, k);
      await press(page, t, "Enter");
      for (let i = 0; i < 4; i++) await press(page, t, "ArrowDown");
      await press(page, t, "Space"); // the last row leaves the level for the map
      await press(page, t, "KeyJ");
    }
    await page.context().close();
  }
}

try {
  if (dimension === "3d") await walkRacer();
  else await walkPlatformer();
} finally {
  await browser.close();
  pageServer.close();
}

console.log(`${game}: ${steps} steps on the real page, screenshots in .forge/walk/`);
if (problems.length) {
  console.log(`\n${problems.length} problem(s):\n  ${[...new Set(problems)].join("\n  ")}`);
  process.exit(1);
}
console.log("No scene faults, nothing stopped, every screen reached.");
