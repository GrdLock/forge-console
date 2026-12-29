/**
 * `node device/scripts/recovery-shots.ts`: screenshots of the recovery screen (session 22) at 1280x720,
 * served by Vite with the stand-in helper (device/recovery/stand-in.ts), into
 * .forge/shots/recovery/page-*.png. The VM test (`pnpm os:test <target> recovery`) takes the real
 * ones from the image, beside these.
 */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, type Page } from "playwright";
import { createServer } from "vite";

const root = resolve(import.meta.dirname, "..", "..");
const out = join(root, ".forge", "shots", "recovery");
mkdirSync(out, { recursive: true });

const server = await createServer({
  configFile: false,
  root: join(root, "device", "recovery"),
  logLevel: "warn",
  server: { port: 5191, strictPort: false, fs: { allow: [root] } },
});
await server.listen();
const base = server.resolvedUrls!.local[0]!;

const browser = await chromium.launch({ args: ["--disable-gpu", "--mute-audio"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

async function open(query: string): Promise<void> {
  await page.goto(`${base}?${query}`);
  await page.waitForSelector("main button, main .log, main .why");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
}
async function shot(name: string): Promise<void> {
  await page.screenshot({ path: join(out, `page-${name}.png`) });
  console.log(`page-${name}.png`);
}
async function keys(p: Page, ...list: string[]): Promise<void> {
  for (const k of list) {
    await p.keyboard.press(k);
    await p.waitForTimeout(60);
  }
}

try {
  await open("why=failed");
  await shot("1-failed");
  await open("why=buttons");
  await shot("2-buttons");
  await open("why=failed&data=damaged");
  await shot("3-damaged");

  await open("why=buttons");
  await keys(page, "ArrowDown", "Enter");
  await page.waitForSelector("[data-bundle]");
  await shot("4-card");
  await keys(page, "Enter");
  await page.waitForSelector(".dots");
  await keys(page, "1", "2");
  await shot("5-pin");

  await open("why=buttons&job=reinstall&freeze=1");
  await page.waitForSelector(".bar");
  await shot("6-reinstalling");

  await open("why=buttons");
  await page.click("[data-go=reset]");
  await page.waitForSelector("[data-go=reset-go]");
  await shot("7-reset-list");
  await page.click("[data-go=reset-go]");
  await page.click("[data-go=reset-code]");
  await keys(page, ..."11112222333".split(""));
  await shot("8-code");

  await open("why=failed&data=damaged");
  await page.click("[data-go=reset]");
  await page.click("[data-go=reset-go]");
  await page.waitForSelector("#ring");
  await page.keyboard.down("Enter");
  await page.waitForTimeout(1500);
  await shot("9-hold");
  await page.keyboard.up("Enter");

  await open("why=reset&job=reset&freeze=1");
  await page.waitForSelector(".bar");
  await shot("10-erasing");

  await open("why=buttons");
  await page.click("[data-go=log]");
  await keys(page, "1", "2", "3", "4", "Enter");
  await page.waitForSelector(".log");
  await shot("11-log");
} finally {
  await browser.close();
  await server.close();
}
