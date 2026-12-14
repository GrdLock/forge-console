/**
 * `pnpm sparkwing:paint`: paints Sparkwing's pictures in headless Chromium (software, so the same
 * code gives the same pixels on any machine) and writes the PNGs into `games/sparkwing/assets/`
 * and their entries into `tools/paint/images.json`, which make-data puts in the package.
 * `--only a,b` paints only the named sheets; `--sheet <file>` also writes a contact sheet of
 * everything painted, for looking at.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { dirname, join, resolve } from "node:path";

const here = import.meta.dirname;
const root = resolve(here, "../../../..");
const assets = resolve(here, "../../assets");
const require = createRequire(join(root, "package.json"));
const { chromium } = require("playwright") as typeof import("playwright");

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const only = opt("--only")?.split(",");
const sheetOut = opt("--sheet");

export interface PaintedImage {
  readonly id: string;
  readonly png: string;
  readonly grid?: [number, number];
  readonly scale: number;
  readonly repeat?: boolean;
}

const browser = await chromium.launch({ args: ["--disable-gpu", "--force-color-profile=srgb"] });
try {
  const page = await browser.newPage();
  page.on("console", (m) => console.log(`[page] ${m.text()}`));
  page.on("pageerror", (e) => console.error(`[page error] ${e.message}`));
  await page.route("http://paint.local/**", async (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (path === "index.html")
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
    if (/^fonts\/[A-Za-z-]+\.ttf$/.test(path))
      return route.fulfill({
        contentType: "font/ttf",
        body: readFileSync(join(root, "assets/library", path)),
      });
    const file = join(here, path);
    if (!/^[a-z0-9-]+\.ts$/.test(path) || !existsSync(file))
      return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      contentType: "text/javascript",
      body: stripTypeScriptTypes(readFileSync(file, "utf8")),
    });
  });
  await page.goto("http://paint.local/index.html");
  const out = (await page.evaluate(
    async ({ only, sheet }) => {
      const m = (await import("http://paint.local/paint-all.ts" as string)) as {
        paintAll(only?: string[], sheet?: boolean): Promise<unknown>;
      };
      return m.paintAll(only ?? undefined, sheet);
    },
    { only: only ?? null, sheet: Boolean(sheetOut) },
  )) as { images: (PaintedImage & { data: string; w: number; h: number })[]; sheet?: string };

  mkdirSync(assets, { recursive: true });
  const indexFile = join(here, "images.json");
  const index: Record<string, Omit<PaintedImage, "png" | "id"> & { asset: string }> = existsSync(
    indexFile,
  )
    ? JSON.parse(readFileSync(indexFile, "utf8"))
    : {};
  for (const im of out.images) {
    writeFileSync(join(assets, im.png), Buffer.from(im.data, "base64"));
    index[im.id] = {
      asset: im.png.replace(/\.png$/, ""),
      ...(im.grid ? { grid: im.grid } : {}),
      scale: im.scale,
      ...(im.repeat ? { repeat: true } : {}),
    };
  }
  const sorted = Object.fromEntries(Object.entries(index).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(indexFile, `${JSON.stringify(sorted, null, 2)}\n`);
  // each picture's size in pixels, for the looks that show it (images.json has no room for it)
  const sizesFile = join(here, "sizes.json");
  const sizes: Record<string, [number, number]> = existsSync(sizesFile)
    ? JSON.parse(readFileSync(sizesFile, "utf8"))
    : {};
  for (const im of out.images) sizes[im.id] = [im.w, im.h];
  writeFileSync(
    sizesFile,
    `${JSON.stringify(Object.fromEntries(Object.entries(sizes).sort(([a], [b]) => a.localeCompare(b))))}\n`,
  );
  if (sheetOut && out.sheet) {
    mkdirSync(dirname(resolve(sheetOut)), { recursive: true });
    writeFileSync(resolve(sheetOut), Buffer.from(out.sheet, "base64"));
  }
  console.log(`painted ${String(out.images.length)} pictures`);
} finally {
  await browser.close();
}
