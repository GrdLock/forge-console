/**
 * `pnpm --filter @forge/pc-helper shots [outDir]`: starts Forge Home as `pnpm helper` does,
 * attaches Playwright over the debugging port (like `games:e2e`), and saves 1280 x 720 pictures
 * of its pages (Home, This PC, Handhelds with a pairing code, Send: empty, with files and sending,
 * Settings), drawn in software. Uses a throwaway data folder unless FORGE_HELPER_DATA says
 * otherwise, and port 47655 unless FORGE_HELPER_PORT does. For the Send page it drops three
 * made-up files on the window and fetches from them as a paired handheld would. `--packaged` runs the folder
 * `pnpm helper:build` made instead (give it FORGE_HELPER_DATA, or it uses %APPDATA%\Forge Home).
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { listFiles, pair, readPiece, reportDone } from "@forge/home-link";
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
const temp = mkdtempSync(join(tmpdir(), "forge-helper-shots-"));
const helperPort = Number(process.env.FORGE_HELPER_PORT ?? 47655);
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
    env: {
      FORGE_HELPER_DATA: join(temp, "data"),
      ...process.env,
      FORGE_HELPER_PORT: String(helperPort),
      FORGE_ROOT: root,
      FORGE_HELPER_QUIT_ON_CLOSE: "1",
    },
    stdio: process.env.FORGE_SHOT_LOG ? "inherit" : "ignore",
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
  if (!page)
    throw new Error(
      `no Forge Home window (${browser.contexts().flatMap((c) => c.pages().map((p) => p.url()))})`,
    );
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
  await tab("Send");
  await page.waitForSelector(".drop");
  await page.screenshot({ path: join(out, "helper-send-empty.png") });
  const MB = 1024 * 1024;
  const files = (
    [
      ["Star Courier.pce", 512 * 1024],
      ["Moon Garden (made with Forge).forge.json", 3 * MB],
      ["Old favourites.zip", 24 * MB],
    ] as const
  ).map(([name, size]) => {
    const path = join(temp, name);
    writeFileSync(path, Buffer.alloc(size, 7));
    return path;
  });
  // a real drop, as from Explorer: the window itself never names a path
  const cdp = await page.context().newCDPSession(page);
  const box = (await page.locator(".drop").boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  for (const type of ["dragEnter", "dragOver", "drop"] as const)
    await cdp.send("Input.dispatchDragEvent", {
      type,
      ...at,
      data: { items: [], files, dragOperationsMask: 1 },
    });
  await page.locator(".offer-state").nth(2).waitFor({ timeout: 30000 });
  await page.waitForTimeout(3500); // the "added" toast goes
  await page.screenshot({ path: join(out, "helper-send-files.png") });
  await tab("Handhelds");
  if (process.env.FORGE_SHOT_PAIR !== "0") {
    const show = page.locator("button", { hasText: "Show a pairing code" });
    if (await show.count()) await show.click();
    await page.waitForSelector(".code", { timeout: 10000 });
  }
  await page.screenshot({ path: join(out, "helper-pairing.png") });
  if (process.env.FORGE_SHOT_PAIR !== "0") {
    const code = (await page.locator(".code").innerText()).replace(/[^0-9A-Z]/gi, "");
    const paired = await pair({ host: "127.0.0.1", port: helperPort, code, deviceName: "Forge" });
    const [first, second, third] = await listFiles(paired);
    for (let at = 0; at < first!.size; at += MB) await readPiece(paired, first!.id, at, MB);
    await reportDone(paired, first!.id, true);
    for (let at = 0; at < second!.size; at += MB) await readPiece(paired, second!.id, at, MB);
    await reportDone(paired, second!.id, true);
    for (let at = 0; at < 9 * MB; at += MB) await readPiece(paired, third!.id, at, MB);
    await tab("Send");
    await page.waitForSelector(".offer-state.sending", { timeout: 10000 });
    await page.screenshot({ path: join(out, "helper-send-sending.png") });
  }
  await tab("Settings");
  await page.screenshot({ path: join(out, "helper-settings.png") });
  console.log(`pictures in ${out}`);
} finally {
  await browser?.close().catch(() => undefined);
  child.kill();
  await new Promise((r) => setTimeout(r, 1500));
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}
