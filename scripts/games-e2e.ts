/**
 * `pnpm games:e2e`: the kid-mode end-to-end run (session 11, test 56). It starts the real
 * simulator (Electron) with Playwright and checks, through the launcher's own bridge, that
 *
 *   - a built-in game (2D, and the 3D racer) is not listed or playable in kid mode until an adult approves it,
 *   - once approved it plays in its own sandboxed renderer (and the page can't eval or connect),
 *   - approval never beats a child's content levels (Sparkwing stays hidden from a Strict child),
 *   - kid mode has no test hook, adult mode does,
 *   - B (J) goes back inside it and Select (Right Shift) leaves it from any screen, and
 *   - the daily time limit stops package play.
 *
 * Not part of `pnpm check` (it opens a window and takes about two minutes). Screenshots land in
 * `.forge/e2e/`.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Browser, type Page, chromium } from "playwright";
import { presetOf } from "../game-lib/src/content.ts";
import type { ChildProfile } from "../shell/src/protocol.ts";

const root = resolve(import.meta.dirname, "..");
const sim = join(root, "simulator");
const out = join(root, ".forge", "e2e");
mkdirSync(out, { recursive: true });

// The simulator's preloads, then the app itself.
execFileSync("node", [join(sim, "scripts", "run.ts")], {
  env: { ...process.env, FORGE_BUILD_ONLY: "1" },
  stdio: "inherit",
});
const dataDir = mkdtempSync(join(tmpdir(), "forge-e2e-"));
const exe = createRequire(join(sim, "package.json"))("electron") as string;
// Electron is started as it is by `pnpm simulator`, and Playwright attaches over the debugging
// port: every web contents (the launcher, the game view) shows up as a page.
const PORT = 9333;
const child = spawn(
  exe,
  ["--mute-audio", `--remote-debugging-port=${PORT}`, join(sim, "electron", "main.ts")],
  {
    env: { ...process.env, FORGE_ROOT: root, FORGE_SIM_DATA: dataDir, FORGE_FAKE_AI: "1" },
    stdio: "ignore",
  },
);
let browser: Browser | undefined;
for (let i = 0; i < 60 && !browser; i++) {
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => undefined);
  if (!browser) await new Promise((r) => setTimeout(r, 1000));
}
if (!browser) throw new Error("could not attach to the simulator");
const app = { close: async () => void child.kill() };

for (const ctx of browser.contexts())
  ctx.on("page", (p) => {
    p.on(
      "console",
      (m) => m.type() !== "debug" && console.log("  [page]", m.type(), m.text().slice(0, 300)),
    );
    p.on("pageerror", (e) => console.log("  [pageerror]", e.message.slice(0, 300)));
  });

const results: { name: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail?: unknown) => {
  results.push({ name, ok, ...(ok ? {} : { detail: JSON.stringify(detail) }) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${JSON.stringify(detail)}`}`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const pageFor = (match: string): Page | undefined =>
  browser!
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().includes(match));
/** Runs `code` in the page whose URL contains `match`. */
const inPage = async <T>(match: string, code: string): Promise<T> => {
  const page = pageFor(match);
  if (!page) return { __missing: true } as never;
  return (await page.evaluate(code)) as T;
};
const hasPage = async (match: string) => pageFor(match) !== undefined;
async function waitFor(what: string, test: () => Promise<boolean>, ms = 30000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await test().catch(() => false)) return true;
    await sleep(300);
  }
  console.log(`  (timed out waiting for ${what})`);
  return false;
}

type Res = { ok: boolean; code?: string; data?: Record<string, unknown> };
const ipc = (request: object) =>
  inPage<Res>("/shell/ui/", `window.forge.ipc(${JSON.stringify(request)})`);

/** An adult changes the one child of a fresh install ("Player 1", who starts on Strict). */
async function changeChild(change: { preset?: string; dailyMinutes?: number }): Promise<boolean> {
  const list = (await ipc({ type: "children.list" })).data?.children as ChildProfile[];
  const { id, name, colour, preset, levels, dailyMinutes } = list[0]!;
  const next = change.preset ? presetOf(change.preset) : undefined;
  const child = {
    id,
    name,
    colour,
    preset: next?.id ?? preset,
    levels: next?.levels ?? levels,
    dailyMinutes: change.dailyMinutes ?? dailyMinutes,
  };
  return (await ipc({ type: "children.save", child })).ok;
}

async function shot(name: string) {
  await pageFor("forge-game://")?.screenshot({ path: join(out, `${name}.png`) });
}

try {
  // the first load builds the page server's modules, which can take far longer than a screen does
  await waitFor("the launcher", () => hasPage("/shell/ui/"), 120000);
  await waitFor("the shell", async () => (await ipc({ type: "state" })).ok === true);

  // --- adult sets a PIN; the built-in game is listed as a read-only package -------------------
  check("a PIN can be set", (await ipc({ type: "pin.set", pin: "1234" })).ok);
  const adultList = (await ipc({ type: "games.list" })).data?.games as
    { id: string; kind: string; builtin: boolean }[] | undefined;
  const lumi = adultList?.find((g) => g.id === "builtin-lumi");
  check(
    "adult: Lumi is listed as a built-in package",
    lumi?.kind === "package" && lumi.builtin,
    adultList,
  );

  // --- kid mode: not listed, not playable until approved -----------------------------------------
  check("kid mode can be entered", (await ipc({ type: "mode.enterKid" })).ok);
  const kidList = (await ipc({ type: "games.list" })).data?.games as { id: string }[];
  check(
    "kid: Lumi is not listed before approval",
    !kidList.some((g) => g.id === "builtin-lumi"),
    kidList,
  );
  const denied = await ipc({ type: "game.play", id: "builtin-lumi" });
  check(
    "kid: game.play is 'not found' before approval",
    !denied.ok && denied.code === "not-found",
    denied,
  );

  // --- the adult approves it ---------------------------------------------------------------------
  check("adult mode with the PIN", (await ipc({ type: "mode.enterAdult", pin: "1234" })).ok);
  check(
    "adult approves Lumi",
    (await ipc({ type: "approvals.set", kind: "games", id: "builtin-lumi", approved: true })).ok,
  );
  check("kid mode again", (await ipc({ type: "mode.enterKid" })).ok);
  const kidList2 = (await ipc({ type: "games.list" })).data?.games as { id: string }[];
  check(
    "kid: Lumi is listed once approved",
    kidList2.some((g) => g.id === "builtin-lumi"),
    kidList2,
  );

  // --- play it ---------------------------------------------------------------------------------
  const play = await ipc({ type: "game.play", id: "builtin-lumi" });
  check("kid: game.play gives a package play", play.ok && play.data?.kind === "package", play);
  const playId = play.data?.playId as string;
  const opened = await inPage<boolean>(
    "/shell/ui/",
    `window.forge.game.open(${JSON.stringify(playId)})`,
  );
  check("kid: the game window opens", opened === true, opened);
  const drawn = await waitFor("the game to draw", async () =>
    inPage<boolean>("forge-game://", "document.querySelectorAll('#stage canvas').length > 0"),
  );
  check("kid: the game page has a canvas", drawn);
  await sleep(2500);
  await shot("kid-lumi-title");
  const page = await inPage<Record<string, unknown>>(
    "forge-game://",
    `(async () => {
      // DevTools may run code the page's policy would refuse, so test the policy as a page meets
      // it: an inline handler must not run.
      window.__ran = false;
      const violation = new Promise((r) =>
        document.addEventListener("securitypolicyviolation", () => r(true), { once: true }),
      );
      const img = document.createElement("img");
      img.setAttribute("onerror", "window.__ran = true");
      img.src = "x:";
      document.body.append(img);
      const evalBlocked =
        (await Promise.race([violation, new Promise((r) => setTimeout(() => r(false), 1500))])) ===
          true && window.__ran === false;
      let fetchBlocked = false;
      try { await fetch("https://example.com/"); } catch { fetchBlocked = true; }
      const head = await fetch("/");
      return {
        csp: head.headers.get("content-security-policy"),
        evalBlocked, fetchBlocked,
        testHook: typeof window.__forge !== "undefined" || typeof window.forgeGameTest !== "undefined",
        error: getComputedStyle(document.querySelector("#errors")).display,
      };
    })()`,
  );
  check(
    "kid: the game page enforces its CSP (an inline script is blocked)",
    page.evalBlocked === true,
    page,
  );
  check("kid: the game page can't make a request", page.fetchBlocked === true, page);
  check("kid: no test hook in the game page", page.testHook === false, page);
  check("kid: the game shows no error", page.error === "none", page);

  // --- B (J) goes back inside a package game; Select (Right Shift) always leaves -------------------
  // The game must be running before a key means anything: a tap on a title the loop has not
  // reached yet waits and lands together with the next one, and B on the title leaves the game.
  // So wait until the page is drawing (its image is not a blank frame), tap A as a person does,
  // and wait for the screen to change before tapping B.
  const imageSize = async () =>
    (
      await pageFor("forge-game://")
        ?.screenshot()
        .catch(() => undefined)
    )?.length ?? 0;
  const titleSize = await (async () => {
    let size = 0;
    await waitFor("the title to be drawn", async () => (size = await imageSize()) > 30000);
    return size;
  })();
  await pageFor("forge-game://")
    ?.keyboard.press("Space", { delay: 120 })
    .catch(() => undefined);
  const left = await waitFor(
    "A to leave the title",
    async () => Math.abs((await imageSize()) - titleSize) > titleSize * 0.05,
    10000,
  );
  check("kid: A (Space) leaves the title", left, { titleSize });
  await sleep(1000);
  await pageFor("forge-game://")
    ?.keyboard.press("KeyJ", { delay: 120 })
    .catch(() => undefined);
  await sleep(1500);
  check("kid: B (J) goes back in the game and doesn't close it", await hasPage("forge-game://"));
  await shot("kid-lumi-after-back");
  await pageFor("forge-game://")
    ?.keyboard.press("ShiftRight")
    .catch(() => undefined);
  check(
    "kid: Select (Right Shift) leaves the game from any screen",
    await waitFor("the game to close", async () => !(await hasPage("forge-game://")), 10000),
  );
  await ipc({ type: "play.stop", playId });

  // --- adult mode gets the test hook, so the bot can drive the page --------------------------------
  check("back to adult mode", (await ipc({ type: "mode.enterAdult", pin: "1234" })).ok);
  const aplay = await ipc({ type: "game.play", id: "builtin-lumi" });
  const aopened = await inPage(
    "/shell/ui/",
    `window.forge.game.open(${JSON.stringify(aplay.data?.playId)})`,
  );
  console.log("  adult play", aplay.ok, aopened);
  await waitFor(
    "the adult game page",
    async () =>
      (await inPage<unknown>("forge-game://", "typeof window.__forge !== 'undefined'")) === true,
  );
  const levels = await inPage<unknown>(
    "forge-game://",
    "window.__forge ? window.__forge.test('levels', []) : null",
  );
  check(
    "adult: the test hook is present and answers",
    Array.isArray(levels) && levels.length === 13,
    levels,
  );
  await shot("adult-lumi");
  await ipc({ type: "play.stop", playId: aplay.data?.playId });
  await inPage("/shell/ui/", "window.forge.game.close()");

  // --- the 3D racer: the same wall, in its own sandboxed renderer -------------------------------------
  await ipc({ type: "mode.enterAdult", pin: "1234" });
  const adultList3 = (await ipc({ type: "games.list" })).data?.games as
    { id: string; kind: string; builtin: boolean }[] | undefined;
  const wood = adultList3?.find((g) => g.id === "builtin-whizzwood");
  check(
    "adult: Whizzwood Rally is listed as a built-in package",
    wood?.kind === "package" && wood.builtin,
    adultList3,
  );
  check("kid mode for the racer", (await ipc({ type: "mode.enterKid" })).ok);
  const kidList3 = (await ipc({ type: "games.list" })).data?.games as { id: string }[];
  check(
    "kid: Whizzwood is not listed before approval",
    !kidList3.some((g) => g.id === "builtin-whizzwood"),
    kidList3,
  );
  const denied3 = await ipc({ type: "game.play", id: "builtin-whizzwood" });
  check(
    "kid: playing Whizzwood is 'not found' before approval",
    !denied3.ok && denied3.code === "not-found",
    denied3,
  );
  await ipc({ type: "mode.enterAdult", pin: "1234" });
  check(
    "adult approves Whizzwood",
    (await ipc({ type: "approvals.set", kind: "games", id: "builtin-whizzwood", approved: true }))
      .ok,
  );
  await ipc({ type: "mode.enterKid" });
  const wplay = await ipc({ type: "game.play", id: "builtin-whizzwood" });
  check("kid: Whizzwood plays once approved", wplay.ok && wplay.data?.kind === "package", wplay);
  const wId = wplay.data?.playId as string;
  await inPage("/shell/ui/", `window.forge.game.open(${JSON.stringify(wId)})`);
  const wdrawn = await waitFor(
    "the racer to draw",
    async () =>
      inPage<boolean>("forge-game://", "document.querySelectorAll('#stage canvas').length > 0"),
    60000,
  );
  check("kid: the racer page has its canvases", wdrawn);
  await sleep(4000);
  await shot("kid-whizzwood-title");
  const wpage = await inPage<Record<string, unknown>>(
    "forge-game://",
    `({
      testHook: typeof window.__forge !== "undefined" || typeof window.forgeGameTest !== "undefined",
      error: getComputedStyle(document.querySelector("#errors")).display,
      webgl: !!document.querySelector("#stage canvas") && !!(document.querySelector("#stage canvas").getContext("webgl2") || document.querySelector("#stage canvas").getContext("webgl")),
    })`,
  );
  check("kid: no test hook in the racer page", wpage.testHook === false, wpage);
  check("kid: the racer shows no error", wpage.error === "none", wpage);
  // The whole opening, as a child plays it: title, the story (skipped with a quick tap of B),
  // every menu and back, a cup race with its tour and countdown, the pause menu, and out. Kid mode
  // has no test hook, so this checks the window stays up with no error after each part, and the
  // screenshots show where it got to; the adult run below checks the screens by name.
  const game3 = () => pageFor("forge-game://");
  const tap = async (key: string, wait = 450, delay = 70) => {
    await game3()?.keyboard.press(key, { delay });
    await sleep(wait);
  };
  const holdKeys = async (keys: string[], ms: number) => {
    for (const k of keys) await game3()?.keyboard.down(k);
    await sleep(ms);
    for (const k of keys) await game3()?.keyboard.up(k);
  };
  const stillUp = async (name: string) => {
    const err = await inPage<string>(
      "forge-game://",
      "getComputedStyle(document.querySelector('#errors')).display",
    );
    check(`kid: ${name}`, (await hasPage("forge-game://")) && err === "none", err);
  };
  await tap("Space", 1200); // the title: A
  await shot("kid-whizzwood-story");
  await tap("KeyJ", 1200, 0); // skip the story with a quick tap of B
  await shot("kid-whizzwood-home");
  await stillUp("the racer's title, story and skip work");
  await tap("Space"); // Cups
  await tap("ArrowRight");
  await tap("ArrowLeft");
  await shot("kid-whizzwood-cups");
  await tap("KeyJ");
  await tap("ArrowDown");
  await tap("Space"); // Time trial
  await shot("kid-whizzwood-trial");
  await tap("KeyJ");
  await tap("ArrowDown");
  await tap("ArrowDown");
  await tap("Space"); // Garage
  for (let i = 0; i < 4; i++) {
    await tap("ArrowRight", 200);
    await tap("Space", 200);
  }
  await shot("kid-whizzwood-garage");
  await tap("KeyJ");
  for (let i = 0; i < 3; i++) await tap("ArrowDown", 200);
  await tap("Space"); // Helpers
  await tap("Space");
  await shot("kid-whizzwood-options");
  await tap("KeyJ");
  await stillUp("the racer's cups, trial, garage and helpers menus work");
  await tap("Space", 1500); // Cups, then A on the first cup: the tour
  await tap("Space", 1500);
  await shot("kid-whizzwood-tour");
  await tap("Space", 4500); // skip the tour, wait out the countdown
  await holdKeys(["Space", "ArrowRight"], 2500);
  await holdKeys(["Space", "ArrowLeft"], 2000);
  await shot("kid-whizzwood-race");
  await tap("Enter", 700); // pause
  await shot("kid-whizzwood-pause");
  await tap("Enter", 700); // resume
  await holdKeys(["Space"], 1000);
  await stillUp("the racer's cup race, tour, countdown and pause work");
  await tap("Enter", 700);
  for (let i = 0; i < 4; i++) await tap("ArrowDown", 200);
  await tap("Space", 1000); // quit to the menu
  await shot("kid-whizzwood-after-race");
  await stillUp("the racer comes back to its menu from a race");
  await tap("KeyJ");
  check("kid: B backs out of a racer menu without closing it", await hasPage("forge-game://"));
  await game3()
    ?.keyboard.press("ShiftRight")
    .catch(() => undefined);
  check(
    "kid: Select (Right Shift) leaves the racer from any screen",
    await waitFor("the racer to close", async () => !(await hasPage("forge-game://")), 10000),
  );
  await ipc({ type: "play.stop", playId: wId });
  check(
    "adult mode for the racer's test hook",
    (await ipc({ type: "mode.enterAdult", pin: "1234" })).ok,
  );
  const wa = await ipc({ type: "game.play", id: "builtin-whizzwood" });
  await inPage("/shell/ui/", `window.forge.game.open(${JSON.stringify(wa.data?.playId)})`);
  await waitFor(
    "the adult racer page",
    async () =>
      (await inPage<unknown>("forge-game://", "typeof window.__forge !== 'undefined'")) === true,
    60000,
  );
  const wlevels = await inPage<unknown>(
    "forge-game://",
    "window.__forge ? window.__forge.test('levels', []) : null",
  );
  check(
    "adult: the racer's test hook answers with its 27 levels",
    Array.isArray(wlevels) && wlevels.length === 27,
    wlevels,
  );
  // the same opening on the page by name: every screen reached, no scene fault, nothing stopped
  const screenNow = () =>
    inPage<string>(
      "forge-game://",
      "window.__forge.test('facts', []).then((f) => f.screen + ':' + window.__forge.info.faults)",
    );
  const wtap = async (key: string, wait = 450, delay = 70) => {
    await game3()?.keyboard.press(key, { delay });
    await sleep(wait);
  };
  const reached: string[] = [await screenNow()];
  for (const [key, delay] of [
    ["Space", 70],
    ["KeyJ", 0],
    ["Space", 70],
    ["KeyJ", 70],
  ] as const) {
    await wtap(key, 700, delay);
    reached.push(await screenNow());
  }
  check(
    "adult: title, story, home, cups and back are reached, with no scene fault",
    reached.join(" ") === "title:0 story:0 home:0 cups:0 home:0",
    reached,
  );
  await shot("adult-whizzwood");
  await ipc({ type: "play.stop", playId: wa.data?.playId });
  await inPage("/shell/ui/", "window.forge.game.close()");

  // --- the top-down adventure: the same wall, then its opening on the page by name -----------------------
  await ipc({ type: "mode.enterAdult", pin: "1234" });
  check(
    "adult: Tansy is listed as a built-in package",
    ((await ipc({ type: "games.list" })).data?.games as { id: string; builtin: boolean }[]).some(
      (g) => g.id === "builtin-tansy" && g.builtin,
    ),
  );
  await ipc({ type: "mode.enterKid" });
  const tDenied = await ipc({ type: "game.play", id: "builtin-tansy" });
  check(
    "kid: playing Tansy is 'not found' before approval",
    !tDenied.ok && tDenied.code === "not-found",
    tDenied,
  );
  await ipc({ type: "mode.enterAdult", pin: "1234" });
  check(
    "adult approves Tansy",
    (await ipc({ type: "approvals.set", kind: "games", id: "builtin-tansy", approved: true })).ok,
  );
  await ipc({ type: "mode.enterKid" });
  const tplay = await ipc({ type: "game.play", id: "builtin-tansy" });
  check("kid: Tansy plays once approved", tplay.ok && tplay.data?.kind === "package", tplay);
  const tId = tplay.data?.playId as string;
  await inPage("/shell/ui/", `window.forge.game.open(${JSON.stringify(tId)})`);
  check(
    "kid: Tansy's page has a canvas",
    await waitFor("Tansy to draw", async () =>
      inPage<boolean>("forge-game://", "document.querySelectorAll('#stage canvas').length > 0"),
    ),
  );
  await sleep(2500);
  await shot("kid-tansy-title");
  const tpage = await inPage<Record<string, unknown>>(
    "forge-game://",
    `({
      testHook: typeof window.__forge !== "undefined" || typeof window.forgeGameTest !== "undefined",
      error: getComputedStyle(document.querySelector("#errors")).display,
    })`,
  );
  check("kid: no test hook in Tansy's page", tpage.testHook === false, tpage);
  check("kid: Tansy shows no error", tpage.error === "none", tpage);
  const gt = () => pageFor("forge-game://");
  const ttap = async (key: string, wait = 500, delay = 70) => {
    await gt()?.keyboard.press(key, { delay });
    await sleep(wait);
  };
  await ttap("Space", 1200); // the title: A
  await ttap("KeyJ", 1500, 0); // skip the story with a quick tap of B
  await shot("kid-tansy-play");
  for (const k of ["ArrowRight", "ArrowDown", "ArrowLeft"]) {
    await gt()?.keyboard.down(k);
    await sleep(900);
    await gt()?.keyboard.up(k);
  }
  await ttap("Enter", 700); // pause
  await shot("kid-tansy-pause");
  check("kid: Tansy pauses and stays up", await hasPage("forge-game://"));
  await ttap("KeyJ", 600); // B resumes
  check("kid: B inside Tansy doesn't close it", await hasPage("forge-game://"));
  await gt()
    ?.keyboard.press("ShiftRight")
    .catch(() => undefined);
  check(
    "kid: Select (Right Shift) leaves Tansy from any screen",
    await waitFor("Tansy to close", async () => !(await hasPage("forge-game://")), 10000),
  );
  await ipc({ type: "play.stop", playId: tId });
  await ipc({ type: "mode.enterAdult", pin: "1234" });
  const ta = await ipc({ type: "game.play", id: "builtin-tansy" });
  await inPage("/shell/ui/", `window.forge.game.open(${JSON.stringify(ta.data?.playId)})`);
  await waitFor(
    "the adult Tansy page",
    async () =>
      (await inPage<unknown>("forge-game://", "typeof window.__forge !== 'undefined'")) === true,
  );
  const tScreen = () =>
    inPage<string>(
      "forge-game://",
      "window.__forge.test('facts', []).then((f) => f.screen + ':' + window.__forge.info.faults)",
    );
  const treached: string[] = [await tScreen()];
  for (const [key, delay] of [
    ["Space", 70],
    ["KeyJ", 0],
  ] as const) {
    await ttap(key, 900, delay);
    treached.push(await tScreen());
  }
  check(
    "adult: Tansy's title and story reach play with no scene fault",
    treached.join(" ") === "title:0 story:0 play:0",
    treached,
  );
  await shot("adult-tansy");
  await ipc({ type: "play.stop", playId: ta.data?.playId });
  await inPage("/shell/ui/", "window.forge.game.close()");

  // --- the shooter: the same wall, then its opening on the page by name ---------------------------
  await ipc({ type: "mode.enterAdult", pin: "1234" });
  check(
    "adult: Sparkwing is listed as a built-in package",
    ((await ipc({ type: "games.list" })).data?.games as { id: string; builtin: boolean }[]).some(
      (g) => g.id === "builtin-sparkwing" && g.builtin,
    ),
  );
  await ipc({ type: "mode.enterKid" });
  const sDenied = await ipc({ type: "game.play", id: "builtin-sparkwing" });
  check(
    "kid: playing Sparkwing is 'not found' before approval",
    !sDenied.ok && sDenied.code === "not-found",
    sDenied,
  );
  await ipc({ type: "mode.enterAdult", pin: "1234" });
  check(
    "adult approves Sparkwing",
    (await ipc({ type: "approvals.set", kind: "games", id: "builtin-sparkwing", approved: true }))
      .ok,
  );
  // Sparkwing has mild realistic fighting, which Strict doesn't allow: approval isn't enough.
  await ipc({ type: "mode.enterKid" });
  const strict = await ipc({ type: "game.play", id: "builtin-sparkwing" });
  check(
    "kid: a Strict child can't play Sparkwing even when approved",
    !strict.ok && strict.code === "not-found",
    strict,
  );
  await ipc({ type: "mode.enterAdult", pin: "1234" });
  check("adult sets the child to 10 to 12", await changeChild({ preset: "age10" }));
  await ipc({ type: "mode.enterKid" });
  const splay = await ipc({ type: "game.play", id: "builtin-sparkwing" });
  check("kid: Sparkwing plays once approved", splay.ok && splay.data?.kind === "package", splay);
  const sId = splay.data?.playId as string;
  await inPage("/shell/ui/", `window.forge.game.open(${JSON.stringify(sId)})`);
  check(
    "kid: Sparkwing's page has a canvas",
    await waitFor("Sparkwing to draw", async () =>
      inPage<boolean>("forge-game://", "document.querySelectorAll('#stage canvas').length > 0"),
    ),
  );
  await sleep(2500);
  await shot("kid-sparkwing-title");
  const spage = await inPage<Record<string, unknown>>(
    "forge-game://",
    `({
      testHook: typeof window.__forge !== "undefined" || typeof window.forgeGameTest !== "undefined",
      error: getComputedStyle(document.querySelector("#errors")).display,
    })`,
  );
  check("kid: no test hook in Sparkwing's page", spage.testHook === false, spage);
  check("kid: Sparkwing shows no error", spage.error === "none", spage);
  await ttap("Space", 1200); // the title: New game
  await ttap("KeyJ", 1200, 0); // skip the story with B
  await ttap("Space", 2500); // the stage intro
  await gt()?.keyboard.down("Space"); // fire while flying about
  for (const k of ["ArrowLeft", "ArrowUp", "ArrowRight"]) {
    await gt()?.keyboard.down(k);
    await sleep(900);
    await gt()?.keyboard.up(k);
  }
  await gt()?.keyboard.up("Space");
  await shot("kid-sparkwing-play");
  await ttap("Enter", 700); // pause
  await shot("kid-sparkwing-pause");
  check("kid: Sparkwing pauses and stays up", await hasPage("forge-game://"));
  await ttap("KeyJ", 600); // B keeps flying
  check("kid: B inside Sparkwing doesn't close it", await hasPage("forge-game://"));
  await gt()
    ?.keyboard.press("ShiftRight")
    .catch(() => undefined);
  check(
    "kid: Select (Right Shift) leaves Sparkwing from any screen",
    await waitFor("Sparkwing to close", async () => !(await hasPage("forge-game://")), 10000),
  );
  await ipc({ type: "play.stop", playId: sId });
  await ipc({ type: "mode.enterAdult", pin: "1234" });
  const sa = await ipc({ type: "game.play", id: "builtin-sparkwing" });
  await inPage("/shell/ui/", `window.forge.game.open(${JSON.stringify(sa.data?.playId)})`);
  await waitFor(
    "the adult Sparkwing page",
    async () =>
      (await inPage<unknown>("forge-game://", "typeof window.__forge !== 'undefined'")) === true,
  );
  const sreached: string[] = [await tScreen()];
  for (const [key, delay] of [
    ["Space", 70],
    ["KeyJ", 0],
  ] as const) {
    await ttap(key, 900, delay);
    sreached.push(await tScreen());
  }
  check(
    "adult: Sparkwing's title and story reach the stage intro with no scene fault",
    sreached.join(" ") === "title:0 story:0 intro:0",
    sreached,
  );
  await shot("adult-sparkwing");
  await ipc({ type: "play.stop", playId: sa.data?.playId });
  await inPage("/shell/ui/", "window.forge.game.close()");

  // --- the time limit stops package play ----------------------------------------------------------
  // The limit is the child's own, not the `kidDailyMinutes` setting (that one is the guest's).
  const used = ((await ipc({ type: "state" })).data?.time as { usedMinutes: number }).usedMinutes;
  const limit = Math.ceil(used) + 3;
  check(`kid limit set to ${limit} (used ${used})`, await changeChild({ dailyMinutes: limit }));
  check("kid mode for the limit run", (await ipc({ type: "mode.enterKid" })).ok);
  const lp = await ipc({ type: "game.play", id: "builtin-lumi" });
  check("kid: plays while time remains", lp.ok, lp);
  const lpId = lp.data?.playId as string;
  let stopped = false;
  for (let i = 0; i < 24 && !stopped; i++) {
    await sleep(10_000);
    const r = await ipc({ type: "play.check", playId: lpId });
    stopped = r.ok && r.data?.allowed === false;
  }
  check("kid: play.check stops package play at the limit", stopped);
  const again = await ipc({ type: "game.play", id: "builtin-lumi" });
  check("kid: no new play after the limit", !again.ok && again.code === "time-limit", again);
} finally {
  await app.close().catch(() => undefined);
  rmSync(dataDir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
writeFileSync(join(out, "result.json"), JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
