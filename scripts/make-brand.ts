/**
 * Rasterises the brand SVGs in assets/brand/ to transparent PNGs (headless Chromium, software
 * drawing, so the same bytes every time): `node scripts/make-brand.ts [--preview]`.
 * --preview also writes the full logo on the old dark background to .forge/brand-preview.png.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const DIR = new URL("../assets/brand/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, DIR), "utf8");

/** [svg file, output name, width in px] */
const JOBS: readonly [string, string, number][] = [
  ["forge-logo.svg", "forge-logo.png", 2016],
  ["forge-wordmark.svg", "forge-wordmark.png", 1200],
  ["forge-mark.svg", "forge-mark-256.png", 256],
  ["forge-mark.svg", "forge-mark-128.png", 128],
  ["forge-mark.svg", "forge-mark-64.png", 64],
  ["forge-mark.svg", "forge-mark-32.png", 32],
];

// The same drawings as strings, for the launcher page (no files to fetch, nothing to go missing).
const oneLine = (svg: string) =>
  svg
    .replace(/\s*\n\s*/g, " ")
    .replace(/> </g, "><")
    .trim();
writeFileSync(
  new URL("../shell/ui/brand.generated.ts", import.meta.url),
  `// Made by scripts/make-brand.ts from assets/brand/*.svg. Do not edit.
export const MARK_SVG = ${JSON.stringify(oneLine(read("forge-mark.svg")))};
export const WORDMARK_SVG = ${JSON.stringify(oneLine(read("forge-wordmark.svg")))};
export const LOGO_SVG = ${JSON.stringify(oneLine(read("forge-logo.svg")))};
`,
);

const browser = await chromium.launch({ args: ["--disable-gpu"] });
try {
  const page = await browser.newPage();
  async function render(svg: string, width: number, dark = false): Promise<Buffer> {
    const m = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
    if (!m) throw new Error("an SVG without a viewBox");
    const height = Math.round((width * Number(m[2])) / Number(m[1]));
    await page.setViewportSize({ width, height });
    await page.setContent(
      `<style>html,body{margin:0;background:${dark ? "#0a0b1a" : "transparent"}}svg{display:block;width:${width}px;height:${height}px}</style>${svg}`,
    );
    return page.screenshot({ omitBackground: !dark, type: "png" });
  }
  for (const [file, out, width] of JOBS)
    writeFileSync(new URL(out, DIR), await render(read(file), width));
  if (process.argv.includes("--preview")) {
    mkdirSync(new URL("../.forge/", import.meta.url), { recursive: true });
    writeFileSync(
      new URL("../.forge/brand-preview.png", import.meta.url),
      await render(read("forge-logo.svg"), 1008, true),
    );
  }
} finally {
  await browser.close();
}
