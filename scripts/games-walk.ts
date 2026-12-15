/**
 * `pnpm games:walk [game]`: walks a game's own menus on the real page with real key presses,
 * the way a player does, and checks the whole way that the page counts no scene fault and has not
 * stopped the game. `games:test` plays levels through the bot's `start()`, which skips all of
 * this, so a screen the bot never visits could be broken and nothing would notice.
 *
 * Racing (`whizzwood`): the title, the story (read through, and skipped with B), the home menu,
 * the cups (class, items), the trial list, the garage (every row, every choice, a buy), the
 * options, the countdown tour, a race, the pause menu (resume, restart, both helpers, quit) and
 * back out. Adventure (`tansy`): the title, the story, play, the map (Y and the menu), the pause
 * menu, the journal, the items, the helper, back to the title and New game's question. Platformer
 * (`lumi`): the title, the story, the map, a level, the pause menu and out. Shooter (`sparkwing`):
 * the title's stage select, high scores and hangar, the story (read and skipped), a stage intro,
 * play (fire, a roll, a bomb, focus), the pause menu (helper on and off), back to the title and
 * New game's question.
 *
 * `--throttle N [--fps F]` walks the starts instead, on a slow page: the CPU slowed N times (6 is a
 * stand-in for the handheld) and the page's frame rate capped at F (default 5) frames a second.
 * Racing: title, story skip, a cup start with the intro skipped, then every track's start from the
 * time-trial list (a seeded save has the cups open), each driven for a moment, paused and quit.
 * Platformer: title, story, the map, the first level with keys, then every level start through the
 * test hook. Nothing may stop and no scene may fault; the time each level took to build (in the
 * worker and on the page's main thread) is printed per track.
 *
 * Needs Playwright's Chromium (a headed window, so the frame loop runs). Starts the dev page for
 * the game's dimension on a port of its own. Screenshots land in `.forge/walk/`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright";
import { readGameFolder } from "./game-folder.ts";
import { open2dPage, open3dPage } from "./page-2d.ts";

const args = process.argv.slice(2);
const game = args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a)) ?? "whizzwood";
const flag = (name: string, d: number): number => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) || d : d;
};
const throttle = args.includes("--throttle") ? flag("throttle", 6) : 1;
const fpsCap = flag("fps", 5);
/** Waits and holds are longer on a slow page: the game runs slower than real time there. */
const slow = throttle > 1 ? 3 : 1;
const manifest = readGameFolder(resolve("games", game)).manifest as {
  dimension: string;
  family?: string;
};
const dimension = manifest.dimension;
const family = manifest.family;
const out = resolve(".forge", "walk");
mkdirSync(out, { recursive: true });

type Forge = {
  host: {
    faults: number;
    running: boolean;
    stopReason: string | null;
    levels: { workerMs: number; pageMs: number }[];
  };
  info: { faults: number };
  renderer?: {
    stats: {
      mostBullets: number;
      emptyBullets: string[];
      textSpill?: string[];
      textFitted?: string[];
    };
  };
  test(call: string, args?: unknown[]): Promise<unknown>;
};
const problems: string[] = [];
let steps = 0;

const pageServer = await (dimension === "3d" ? open3dPage() : open2dPage());
const browser = await chromium.launch({
  headless: false,
  args: [
    "--mute-audio",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
  ],
});

let seedSave: string | null = null;
async function open(tag: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  if (throttle > 1) {
    // a page whose frames come few and far between, like a hidden pane or a busy handheld
    await context.addInitScript((fps: number) => {
      const w = globalThis as never as {
        requestAnimationFrame: (cb: (t: number) => void) => unknown;
        setTimeout: (fn: () => void, ms: number) => unknown;
      };
      w.requestAnimationFrame = (cb) => w.setTimeout(() => cb(performance.now()), 1000 / fps);
    }, fpsCap);
  }
  if (seedSave)
    await context.addInitScript(
      ([key, value]) => localStorage.setItem(key as string, value as string),
      [`forge:save:${game}`, seedSave],
    );
  const page = await context.newPage();
  if (throttle > 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  }
  page.on("pageerror", (e) => problems.push(`${tag}: page error: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => {
    if (process.env.WALK_DEBUG) console.log("console:", m.text().slice(0, 300));
    if (m.text().startsWith("game stopped:")) problems.push(`${tag}: ${m.text().slice(0, 600)}`);
  });
  await page.goto(
    // a horror night is walked to dawn by the game's pilot, unhurtable as in its own test
    `${pageServer.url}/?game=${game}&test=1&seed=1${family === "horror" ? "&assist=1" : ""}${process.env.WALK_DEBUG ? "&debug=1" : ""}`,
  );
  await page.waitForFunction(() => "__forge" in globalThis, null, { timeout: 90000 });
  await page.bringToFront();
  await page.waitForTimeout(1500 * slow);
  return page;
}

const state = (page: Page) =>
  page.evaluate(async () => {
    const f = (globalThis as never as { __forge: Forge }).__forge;
    const facts = (await f.test("facts")) as { screen?: string };
    return {
      screen: facts.screen ?? "?",
      faults: f.host.faults,
      running: f.host.running,
      why: f.host.stopReason,
    };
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
  await page.waitForTimeout(wait * slow);
  const s = await state(page);
  steps++;
  if (s.faults > 0) problems.push(`${tag}: ${s.faults} scene faults after ${key} (on ${s.screen})`);
  if (!s.running)
    problems.push(`${tag}: the game stopped after ${key} (on ${s.screen}): ${s.why ?? "?"}`);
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
  await page.waitForTimeout(ms * slow);
  for (const k of keys) await page.keyboard.up(k);
  const s = await state(page);
  steps++;
  if (s.faults > 0) problems.push(`${tag}: ${s.faults} scene faults while driving`);
  if (!s.running) problems.push(`${tag}: the game stopped while driving: ${s.why ?? "?"}`);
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
    await closePage(page);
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
  await page.waitForTimeout(1200 * slow);
  await shot(page, "tour");
  await until(page, t, "Space", "race", 4); // A skips the tour
  await page.waitForTimeout(3600 * slow); // the countdown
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
    await closePage(page);
  }
}

/** The adventure walk: title, story (skipped and read), play, a pause, the items, the helper, out. */
async function walkAdventure(): Promise<void> {
  for (const way of ["skip", "read"]) {
    const t = `story ${way}`;
    const page = await open(t);
    await expectScreen(page, t, "title");
    await shot(page, `title-${way}`);
    await press(page, t, "Space");
    if ((await state(page)).screen === "story") {
      await shot(page, `story-${way}`);
      if (way === "skip") await press(page, t, "KeyJ", 350, 0);
      else await until(page, t, "Space", "play", 14);
    }
    await expectScreen(page, t, "play");
    if (way === "read") {
      await page.waitForTimeout(1500);
      await shot(page, "play");
      await hold(page, t, ["ArrowRight"], 1800);
      await hold(page, t, ["ArrowDown"], 1200);
      await press(page, t, "KeyJ", 600); // a roll
      await press(page, t, "Space", 400); // a swing
      await press(page, t, "KeyQ", 200); // the next tool
      await press(page, t, "KeyK", 400); // the tool
      await hold(page, t, ["ArrowLeft"], 1200);
      await shot(page, "play-2");
      await press(page, t, "KeyL", 500); // Y: the map
      await expectScreen(page, t, "map");
      await shot(page, "map");
      await press(page, t, "KeyE", 200);
      await press(page, t, "KeyQ", 200);
      await press(page, t, "KeyJ");
      await expectScreen(page, t, "play");
      await press(page, t, "Enter", 500);
      await expectScreen(page, t, "pause");
      await shot(page, "pause");
      await press(page, t, "ArrowDown"); // the map from the menu, and back to it with B
      await press(page, t, "Space");
      await expectScreen(page, t, "map");
      await press(page, t, "KeyJ");
      await expectScreen(page, t, "pause");
      await press(page, t, "ArrowDown"); // the journal
      await press(page, t, "Space");
      await expectScreen(page, t, "journal");
      await shot(page, "journal");
      await press(page, t, "KeyJ");
      await expectScreen(page, t, "pause");
      await press(page, t, "ArrowDown"); // the items
      await press(page, t, "Space");
      await expectScreen(page, t, "items");
      await shot(page, "items");
      for (const k of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"])
        await press(page, t, k, 150);
      await press(page, t, "KeyJ");
      await expectScreen(page, t, "pause");
      await press(page, t, "ArrowDown"); // the helper, on and off
      await press(page, t, "Space");
      await press(page, t, "Space");
      await press(page, t, "KeyJ"); // B resumes
      await expectScreen(page, t, "play");
      await press(page, t, "Enter", 500);
      await press(page, t, "ArrowUp", 200); // the cursor wraps to the last item
      await press(page, t, "Space", 600); // back to the title
      await expectScreen(page, t, "title");
      await shot(page, "title-saved");
      await press(page, t, "ArrowDown"); // New game over the save asks first
      await press(page, t, "Space");
      await shot(page, "title-sure");
      await press(page, t, "KeyJ"); // No
      await expectScreen(page, t, "title");
    }
    await closePage(page);
  }
}

/** The shooter: the title's menus, the story both ways, a stage intro, play, pause and out. */
async function walkShooter(): Promise<void> {
  for (const way of ["skip", "read"]) {
    const t = `story ${way}`;
    const page = await open(t);
    await expectScreen(page, t, "title");
    if (way === "read") {
      await shot(page, "title");
      // stage select, high scores and the hangar: each opens and B goes back
      for (const [downs, screen] of [
        [1, "select"],
        [2, "scores"],
        [3, "hangar"],
      ] as const) {
        for (let i = 0; i < downs; i++) await press(page, t, "ArrowDown", 150);
        await press(page, t, "Space", 500);
        await expectScreen(page, t, screen);
        await shot(page, screen);
        for (const k of ["ArrowRight", "ArrowLeft"]) await press(page, t, k, 200);
        await press(page, t, "KeyJ", 500);
        await expectScreen(page, t, "title");
      }
    }
    await press(page, t, "Space", 500); // New game
    await expectScreen(page, t, "story");
    await shot(page, `story-${way}`);
    if (way === "skip") await press(page, t, "KeyJ", 500, 0);
    else await until(page, t, "Space", "intro", 8);
    await expectScreen(page, t, "intro");
    await shot(page, `intro-${way}`);
    await until(page, t, "Space", "play", 3);
    await page.waitForTimeout(3000 * slow);
    await expectScreen(page, t, "play");
    if (way === "read") {
      await page.keyboard.down("Space"); // fire all the way
      await hold(page, t, ["ArrowLeft"], 1500);
      await hold(page, t, ["ArrowUp", "ArrowRight"], 1500);
      await shot(page, "play");
      await press(page, t, "KeyK", 500); // a roll
      await press(page, t, "KeyJ", 900); // a bomb
      await hold(page, t, ["KeyQ", "ArrowDown"], 1200); // focus
      await page.keyboard.up("Space");
      await shot(page, "play-2");
      await press(page, t, "Enter", 500);
      await expectScreen(page, t, "pause");
      await shot(page, "pause");
      await press(page, t, "ArrowDown"); // the helper, on and off
      await press(page, t, "Space");
      await press(page, t, "Space");
      await press(page, t, "KeyJ"); // B keeps flying
      await expectScreen(page, t, "play");
      await press(page, t, "Enter", 500);
      await press(page, t, "ArrowUp", 200); // the cursor wraps to the last item
      await press(page, t, "Space", 800); // back to the title
      await expectScreen(page, t, "title");
      await shot(page, "title-saved");
      await press(page, t, "ArrowDown"); // New game over the save asks first
      await press(page, t, "Space");
      await expectScreen(page, t, "confirm");
      await shot(page, "title-sure");
      await press(page, t, "KeyJ"); // No
      await expectScreen(page, t, "title");
    }
    await closePage(page);
  }
  await walkShooterRun();
}

/**
 * The shooter's later screens on the real page: Keep going? (the craft left to be hit), then the
 * whole story flown by the pilot (`fly`, a tools-only test call, in short hops so the page's
 * watchdog never waits), every results screen, story, stage intro, the callsign for a new high
 * score, the ending and the credits, each pictured the first time it comes up.
 */
async function walkShooterRun(): Promise<void> {
  const t = "the whole run";
  const page = await open(t);
  const fly = (seconds: number) =>
    page
      .evaluate(
        (s) =>
          (globalThis as never as { __forge: Forge }).__forge.test("fly", [s]) as Promise<string>,
        seconds,
      )
      .catch(async (e: unknown) => {
        const why = await page
          .evaluate(() => (globalThis as never as { __forge: Forge }).__forge.host.stopReason)
          .catch(() => null);
        throw new Error(`${String(e)}; stop: ${why ?? "?"}`);
      });
  await press(page, t, "Space", 500); // New game
  await press(page, t, "KeyJ", 500, 0); // skip the story
  await until(page, t, "Space", "play", 3);
  // sit still and don't fire until the shield and every life are gone
  for (let i = 0; i < 200 && (await state(page)).screen === "play"; i++)
    await hold(page, t, [i % 2 ? "ArrowLeft" : "ArrowRight"], 900);
  await expectScreen(page, t, "keep");
  await shot(page, "keep-going");
  await press(page, t, "Space", 1500); // Yes: back to the checkpoint
  await expectScreen(page, t, ["play", "intro", "offer"]);
  const pictured = new Set<string>(["keep"]);
  for (let hop = 0; hop < 900; hop++) {
    const s = (await state(page)).screen;
    if (s === "title" && pictured.has("credits")) break;
    if (s === "play") {
      await fly(3);
      await page.waitForTimeout(80);
      continue;
    }
    if (!pictured.has(s)) {
      pictured.add(s);
      await page.waitForTimeout(1200);
      await shot(page, `run-${s}`);
    }
    // the callsign: take the one offered; everything else goes on with A
    await press(page, t, "Space", s === "credits" ? 1500 : 600);
  }
  for (const s of ["results", "story", "intro", "callsign", "credits"])
    if (!pictured.has(s)) problems.push(`${t}: never reached the ${s} screen`);
  // the guns: bullets were drawn, and none of their looks drew as nothing
  const guns = await page.evaluate(() => {
    const f = (globalThis as never as { __forge: Forge }).__forge;
    return f.renderer?.stats ?? null;
  });
  if (guns && guns.mostBullets === 0) problems.push(`${t}: no bullet was ever drawn`);
  if (guns?.emptyBullets.length)
    problems.push(`${t}: bullet looks drew as nothing: ${guns.emptyBullets.join(", ")}`);
  await closePage(page);
}

/**
 * Closes a page after the text check: on a 2D page every screen text is measured in its own font
 * against the panel under it, and one that can't fit even shrunk is a problem.
 */
const fittedTexts = new Set<string>();
async function closePage(page: Page): Promise<void> {
  const text = await page
    .evaluate(() => {
      const f = (globalThis as never as { __forge: Forge }).__forge;
      const st = f.renderer?.stats;
      return st ? { spill: st.textSpill ?? [], fitted: st.textFitted ?? [] } : null;
    })
    .catch(() => null);
  for (const s of text?.spill ?? []) problems.push(`${game}: text ${s}`);
  for (const s of text?.fitted ?? []) fittedTexts.add(s);
  await page.context().close();
}

const buildTimes: { name: string; workerMs: number; pageMs: number }[] = [];
async function noteBuild(page: Page, name: string): Promise<void> {
  const last = await page.evaluate(() => {
    const f = (globalThis as never as { __forge: Forge }).__forge;
    return f.host.levels.at(-1) ?? null;
  });
  if (last) buildTimes.push({ name, ...last });
  else problems.push(`${name}: no level was built`);
}

/** The throttled racer walk: every start, on a slow CPU and a page with few frames a second. */
async function walkRacerStarts(): Promise<void> {
  seedSave = JSON.stringify({ v: 1, medal: { "acorn.0": 1, "splash.0": 1 } });
  const ids = ["meadow", "farm", "hills", "beach", "caves", "cliffs", "snow", "town", "summit"];
  const t = `slow ${throttle}x, ${fpsCap} fps`;
  const page = await open(t);
  await expectScreen(page, t, "title");
  await press(page, t, "Space");
  await expectScreen(page, t, "story");
  await press(page, t, "KeyJ", 600, 0); // a quick tap skips the story
  await expectScreen(page, t, "home");
  const quit = async (tag: string) => {
    await press(page, tag, "Enter", 600);
    await expectScreen(page, tag, "pause");
    for (let i = 0; i < 4; i++) await press(page, tag, "ArrowDown", 300);
    await press(page, tag, "Space", 600);
    await expectScreen(page, tag, "home");
  };
  const begin = async (tag: string, want: string | null) => {
    // the intro (the fly-over) is skipped with a quick tap of B, the way the owner did it
    await expectScreen(page, tag, ["tour", "race"]);
    await press(page, tag, "KeyJ", 800, 0);
    await until(page, tag, "Space", "race", 6);
    if (want) {
      const track = await page.evaluate(async () => {
        const f = (globalThis as never as { __forge: Forge }).__forge;
        return ((await f.test("facts")) as { track: string }).track;
      });
      if (track !== want) problems.push(`${tag}: started "${track}", wanted "${want}"`);
    }
    await page.waitForTimeout(4000 * slow); // the countdown
    await hold(page, tag, ["Space", "ArrowRight"], 1500);
    await shot(page, `slow-${tag.replace(/\W+/g, "-")}`);
    await noteBuild(page, tag);
    await quit(tag);
  };
  // the cup: home → cups → A
  await press(page, t, "Space");
  await expectScreen(page, t, "cups");
  await press(page, t, "Space", 800);
  await begin("cup acorn", "meadow");
  // every track from the time-trial list, in the cups' order
  let at = 0;
  for (const [i, id] of ids.entries()) {
    await press(page, id, "ArrowDown"); // home → the trial item
    await press(page, id, "Space");
    await expectScreen(page, id, "trial");
    for (let k = 0; k < (i - at + ids.length) % ids.length; k++)
      await press(page, id, "ArrowDown", 150);
    at = i;
    await press(page, id, "Space", 800);
    await begin(`trial ${id}`, id);
  }
  await closePage(page);
}

/**
 * Horror (`wexley`): the title, the intro (skipped with B, and read through), the night card, a
 * walk with the torch off and on, the pause menu, then the game's own pilot keeps night 1 to
 * dawn on the real page, and A goes on to night 2's card.
 */
async function walkHorror(): Promise<void> {
  for (const way of ["skip", "read"]) {
    const t = `story ${way}`;
    const page = await open(t);
    await expectScreen(page, t, "title");
    if (way === "read") await shot(page, "title");
    await press(page, t, "Space", 600); // New game
    await expectScreen(page, t, "story");
    if (way === "skip") await press(page, t, "KeyJ", 600, 0);
    else {
      await shot(page, "story");
      await until(page, t, "Space", "card", 16);
    }
    await expectScreen(page, t, "card");
    await shot(page, `card-${way}`);
    await press(page, t, "Space", 2500);
    await expectScreen(page, t, "night");
    if (way === "skip") {
      await closePage(page);
      continue;
    }
    await shot(page, "night");
    await hold(page, t, ["ArrowUp"], 1200);
    await hold(page, t, ["ArrowLeft"], 700);
    await press(page, t, "KeyJ", 400); // the torch off
    await shot(page, "torch-off");
    await press(page, t, "KeyJ", 400); // and on again
    await hold(page, t, ["ArrowRight", "ArrowUp"], 900);
    await shot(page, "torch-on");
    await press(page, t, "Enter", 600);
    await expectScreen(page, t, ["pause", "night"]);
    await shot(page, "pause");
    await press(page, t, "KeyJ", 600);
    await expectScreen(page, t, "night");
    // the pilot plays the rest of the night, in real time
    await page.evaluate(() =>
      (globalThis as never as { __forge: { pilot(on: boolean): void } }).__forge.pilot(true),
    );
    // the pilot would press on through dawn by itself, so it hands back at the Last Hour, which
    // the keeper (unhurtable) waits out in the lodge
    let screen = "night";
    let piloted = true;
    for (let i = 0; i < 400 && screen !== "dawn"; i++) {
      await page.waitForTimeout(1000);
      const s = await state(page);
      screen = s.screen;
      if (piloted) {
        const phase = await page.evaluate(
          async () =>
            (
              (await (globalThis as never as { __forge: Forge }).__forge.test("facts")) as {
                phase?: string;
              }
            ).phase,
        );
        if (phase === "lasthour") {
          await page.evaluate(() =>
            (globalThis as never as { __forge: { pilot(on: boolean): void } }).__forge.pilot(false),
          );
          piloted = false;
        }
      }
      steps++;
      if (s.faults > 0) problems.push(`${t}: ${s.faults} scene faults during night 1`);
      if (!s.running) {
        problems.push(`${t}: the game stopped during night 1: ${s.why ?? "?"}`);
        break;
      }
      if (i === 40) await shot(page, "rounds");
    }
    await page.evaluate(() =>
      (globalThis as never as { __forge: { pilot(on: boolean): void } }).__forge.pilot(false),
    );
    await expectScreen(page, t, "dawn");
    await shot(page, "dawn");
    await press(page, t, "Space", 800);
    await expectScreen(page, t, "card");
    await shot(page, "card-2");
    await closePage(page);
  }
}

/** The throttled horror walk: every night's start through the bot interface, then a walk. */
async function walkHorrorStarts(): Promise<void> {
  const t = `slow ${throttle}x, ${fpsCap} fps`;
  const page = await open(t);
  await expectScreen(page, t, "title");
  const nights = (await page.evaluate(() =>
    (globalThis as never as { __forge: Forge }).__forge.test("levels"),
  )) as string[];
  for (const id of nights) {
    await page.evaluate(
      (l) =>
        (globalThis as never as { __forge: Forge }).__forge.test("start", [
          l,
          { seed: 1, assist: true },
        ]),
      id,
    );
    await page.waitForTimeout(3000 * slow);
    await expectScreen(page, id, "night");
    await hold(page, id, ["ArrowUp"], 1500);
    await shot(page, `slow-${id}`);
    await noteBuild(page, id);
  }
  await closePage(page);
}

/** The throttled adventure walk: the title, the story, play, then every chapter start. */
async function walkAdventureStarts(): Promise<void> {
  const t = `slow ${throttle}x, ${fpsCap} fps`;
  const page = await open(t);
  await expectScreen(page, t, "title");
  await press(page, t, "Space");
  if ((await state(page)).screen === "story") await press(page, t, "KeyJ", 600, 0);
  // a shooter's stage intro gives way to play by itself, or on A
  if ((await state(page)).screen === "intro") await until(page, t, "Space", "play", 4);
  await expectScreen(page, t, "play");
  await noteBuild(page, family === "shooter" ? "first stage" : "first area");
  await hold(page, t, ["ArrowRight"], 1500);
  const levels = (await page.evaluate(async () => {
    const f = (globalThis as never as { __forge: Forge }).__forge;
    return (await f.test("levels")) as string[];
  })) as string[];
  for (const id of levels) {
    await page.evaluate(async (l) => {
      const f = (globalThis as never as { __forge: Forge }).__forge;
      await f.test("start", [l, { seed: 1 }]);
    }, id);
    await page.waitForTimeout(1500 * slow);
    await hold(page, id, ["ArrowRight"], 800);
    await noteBuild(page, `chapter ${id}`);
  }
  await closePage(page);
}

/** The throttled platformer walk: the title, the map, a level with keys, then every level. */
async function walkPlatformerStarts(): Promise<void> {
  const t = `slow ${throttle}x, ${fpsCap} fps`;
  const page = await open(t);
  await expectScreen(page, t, "title");
  await press(page, t, "Space");
  if ((await state(page)).screen === "story") await until(page, t, "Space", "map", 20);
  await expectScreen(page, t, "map");
  await press(page, t, "Space", 1000); // the first level, with keys
  await expectScreen(page, t, "level");
  await noteBuild(page, "level (keys)");
  await hold(page, t, ["ArrowRight"], 1500);
  await press(page, t, "Enter", 600);
  await expectScreen(page, t, "pause");
  for (let i = 0; i < 4; i++) await press(page, t, "ArrowDown", 300);
  await press(page, t, "Space", 800); // leave the level
  // every level through the test hook (the map gates the rest behind play)
  const levels = (await page.evaluate(async () => {
    const f = (globalThis as never as { __forge: Forge }).__forge;
    return (await f.test("levels")) as string[];
  })) as string[];
  for (const id of levels) {
    await page.evaluate(async (l) => {
      const f = (globalThis as never as { __forge: Forge }).__forge;
      await f.test("start", [l, { seed: 1 }]);
    }, id);
    await page.waitForTimeout(1200 * slow);
    await hold(page, id, ["ArrowRight"], 800);
    await noteBuild(page, `level ${id}`);
  }
  await closePage(page);
}

try {
  {
    // a first load makes the dev server optimise its dependencies and reload; do that unseen
    const warm = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const wp = await warm.newPage();
    await wp.goto(`${pageServer.url}/?game=${game}&test=1&seed=1`);
    await wp.waitForFunction(() => "__forge" in globalThis, null, { timeout: 90000 });
    await wp.waitForTimeout(3000);
    await warm.close();
  }
  if (throttle > 1) {
    if (family === "horror") await walkHorrorStarts();
    else if (dimension === "3d") await walkRacerStarts();
    else if (family === "adventure" || family === "shooter") await walkAdventureStarts();
    else await walkPlatformerStarts();
  } else if (family === "horror") await walkHorror();
  else if (family === "adventure") await walkAdventure();
  else if (family === "shooter") await walkShooter();
  else if (dimension === "3d") await walkRacer();
  else await walkPlatformer();
} finally {
  await browser.close();
  pageServer.close();
}

console.log(`${game}: ${steps} steps on the real page, screenshots in .forge/walk/`);
if (fittedTexts.size) {
  // texts the renderer shrank to fit their panels: fine, but worth a look when words change
  writeFileSync(resolve(out, `${game}-text-fit.txt`), [...fittedTexts].sort().join("\n") + "\n");
  console.log(
    `${fittedTexts.size} text(s) shrunk to fit, listed in .forge/walk/${game}-text-fit.txt`,
  );
}
if (buildTimes.length) {
  console.log(`\nLevel build times at ${throttle}x CPU, ${fpsCap} fps page (ms):`);
  console.log("  start".padEnd(24) + "worker step".padStart(12) + "page build".padStart(12));
  for (const b of buildTimes)
    console.log(
      `  ${b.name.padEnd(22)}${String(b.workerMs).padStart(12)}${String(b.pageMs).padStart(12)}`,
    );
}
if (problems.length) {
  console.log(`\n${problems.length} problem(s):\n  ${[...new Set(problems)].join("\n  ")}`);
  process.exit(1);
}
console.log("No scene faults, nothing stopped, every screen reached.");
