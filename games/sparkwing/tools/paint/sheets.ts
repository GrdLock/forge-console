/**
 * The look checkpoint's stage sheets (session 13d): every painted strip on the real 2D renderer
 * at 20%, 50% and 80% of the way up, three stages a sheet, into `.forge/sheets/sparkwing13d-*.png`.
 *
 *   node games/sparkwing/tools/paint/sheets.ts
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { open2dPage } from "../../../../scripts/page-2d.ts";

const root = resolve(import.meta.dirname, "../../../..");
const require = createRequire(join(root, "package.json"));
const { chromium } = require("playwright") as typeof import("playwright");
const strips = Object.keys(
  JSON.parse(readFileSync(join(import.meta.dirname, "strips.json"), "utf8")) as object,
);
const out = join(root, ".forge/sheets");
mkdirSync(out, { recursive: true });

const page2d = await open2dPage();
const browser = await chromium.launch({ args: ["--disable-gpu"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("pageerror", (e) => console.error(`[page error] ${e.message}`));
  const shots: Buffer[] = [];
  for (const strip of strips)
    for (const at of [0.2, 0.5, 0.8]) {
      // the dev server may reload once while it warms up, so a strip gets three tries
      for (let tryNo = 0; ; tryNo++) {
        try {
          await page.goto(
            `${page2d.url}/looks.html?game=sparkwing&strips=paint&strip=${strip}&at=${String(at)}`,
          );
          await page.waitForFunction(
            () => (window as unknown as { looksReady?: boolean }).looksReady === true,
            null,
            {
              timeout: 60000,
            },
          );
          break;
        } catch (e) {
          if (tryNo >= 2) throw e;
        }
      }
      await page.waitForTimeout(1500);
      shots.push(await page.screenshot());
    }
  // three stages a sheet: a row per stage, three shots a row, at half size
  const sheet = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  for (let i = 0; i * 9 < shots.length; i++) {
    const imgs = shots
      .slice(i * 9, i * 9 + 9)
      .map((b) => `data:image/png;base64,${b.toString("base64")}`);
    const names = strips.slice(i * 3, i * 3 + 3);
    await sheet.setContent(
      `<body style="margin:0;background:#222;display:grid;grid-template-columns:repeat(3,640px);gap:0">${imgs
        .map(
          (src, k) =>
            `<div style="position:relative"><img src="${src}" width="640" height="360"><span style="position:absolute;left:6px;top:4px;color:#fff;font:12px sans-serif;text-shadow:0 1px 2px #000">${names[Math.floor(k / 3)]} ${["20%", "50%", "80%"][k % 3]}</span></div>`,
        )
        .join("")}</body>`,
    );
    await sheet.waitForTimeout(300);
    await sheet.screenshot({
      path: join(out, `sparkwing13d-stages-${String(i + 1)}.png`),
      fullPage: true,
    });
    console.log(`wrote sparkwing13d-stages-${String(i + 1)}.png`);
  }
} finally {
  await browser.close();
  page2d.close();
}
