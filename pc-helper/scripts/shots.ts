/**
 * `pnpm --filter @forge/pc-helper shots [outDir]`: starts Forge Home as `pnpm helper` does,
 * attaches Playwright over the debugging port (like `games:e2e`), and saves 1280 x 720 pictures
 * of its pages (Home, This PC, Handhelds with a pairing code, Settings), drawn in software. Uses
 * the dev data folder unless FORGE_HELPER_DATA says otherwise. `--packaged` runs the folder
 * `pnpm helper:build` made instead (give it FORGE_HELPER_DATA, or it uses %APPDATA%\Forge Home).
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { type Browser, type Page, chromium } from "playwright";

const packaged = process.argv.includes("--packaged");
const args = process.argv.slice(2).filter((a) => a !== "--packaged");
if (!packaged) {
  process.env.FORGE_BUILD_ONLY = "1";
  await import("./run.ts");
}

const dir = resolve(import.meta.dirname, "..");
const root = resolve(dir, "..");
const out = resolve(args[0] ?? join(root, ".forge", "shots", "helper"));
mkdirSync(out, { recursive: true });

const PORT = 9344;
const exe = packaged
  ? join(dir, "dist", "Forge Home", process.platform === "win32" ? "Forge Home.exe" : "electron")
  : (createRequire(join(dir, "package.json"))("electron") as string);
const child = spawn(
  exe,
  [
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    ...(packaged ? [] : [join(dir, "electron", "main.ts")]),
  ],
  {
    env: { ...process.env, FORGE_ROOT: root, FORGE_HELPER_QUIT_ON_CLOSE: "1" },
    stdio: "ignore",
  },
);
let browser: Browser | undefined;
try {
  for (let i = 0; i < 60 && !browser; i++) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => undefined);
    if (!browser) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!browser) throw new Error("could not attach to Forge Home");
  let page: Page | undefined;
  for (let i = 0; i < 60 && !page; i++) {
    page = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => /pc-helper\/ui|app\/ui\/index\.html/.test(p.url()));
    if (!page) await new Promise((r) => setTimeout(r, 500));
  }
  if (!page) throw new Error("no Forge Home window");
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  page.on("console", (m) => m.type() === "error" && console.log("[console]", m.text()));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForSelector(".state", { timeout: 30000 });
  await page.waitForTimeout(Number(process.env.FORGE_SHOT_WAIT ?? 4000));
  const tab = (name: string) => page.locator(".tab", { hasText: name }).click();
  await page.screenshot({ path: join(out, "helper-home.png") });
  await tab("This PC");
  await page.waitForSelector(".models", { timeout: 30000 });
  await page.screenshot({ path: join(out, "helper-recommendation.png") });
  await tab("Handhelds");
  if (process.env.FORGE_SHOT_PAIR !== "0") {
    const show = page.locator("button", { hasText: "Show a pairing code" });
    if (await show.count()) await show.click();
    await page.waitForSelector(".code", { timeout: 10000 });
  }
  await page.screenshot({ path: join(out, "helper-pairing.png") });
  await tab("Settings");
  await page.screenshot({ path: join(out, "helper-settings.png") });
  console.log(`pictures in ${out}`);
} finally {
  await browser?.close().catch(() => undefined);
  child.kill();
}
