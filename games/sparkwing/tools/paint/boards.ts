/**
 * The look checkpoint's picture boards (session 13d), from the painted PNGs themselves:
 * `sparkwing13d-aircraft.png` (every plane in every frame, on sea and on land, with its shadow at
 * three lifts, and the paint schemes), `sparkwing13d-ships.png` (ships, boss parts, ground
 * targets, pickups and bullets) and `sparkwing13d-title.png` (the title, a story panel, a stage
 * intro, results and pause laid out with the panels and the font set). The screens themselves are
 * built in the game later; this is how they will be dressed.
 *
 *   node games/sparkwing/tools/paint/boards.ts
 */
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../../..");
const assets = join(root, "games/sparkwing/assets");
const fonts = join(root, "assets/library/fonts");
const require = createRequire(join(root, "package.json"));
const { chromium } = require("playwright") as typeof import("playwright");

const png = (id: string) =>
  `data:image/png;base64,${readFileSync(join(assets, `${id}.png`)).toString("base64")}`;
const font = (file: string) =>
  `data:font/ttf;base64,${readFileSync(join(fonts, file)).toString("base64")}`;
const ids = readdirSync(assets)
  .filter((f) => f.endsWith(".png"))
  .map((f) => f.slice(0, -4));
const sizes = JSON.parse(readFileSync(join(import.meta.dirname, "sizes.json"), "utf8")) as Record<
  string,
  [number, number]
>;

const css = `
@font-face { font-family: Stencil; src: url(${font("ForgeStencil.ttf")}); }
@font-face { font-family: Cond; src: url(${font("DejaVuSansCondensed-Bold.ttf")}); }
@font-face { font-family: Type; src: url(${font("DejaVuSansMono.ttf")}); }
body { margin: 0; background: #23261f; color: #e4dfc8; font: 14px Cond; }
h2 { font: 26px Stencil; letter-spacing: 3px; margin: 14px 16px 6px; color: #e8e2cc; }
.row { display: flex; flex-wrap: wrap; gap: 10px; padding: 0 16px 10px; align-items: flex-end; }
.cell { text-align: center; font-size: 11px; color: #b8b49c; }
.ground { position: relative; background-size: 128px; }
.ground img { position: absolute; }
`;

/** A plane on a ground texture, with its shadow cast at a lift (as the renderer does: down-right, darker, blurred). */
function onGround(id: string, frame: number, tex: string, lift: number, w = 150, h = 150): string {
  const [sw, sh] = sizes[id] ?? [128, 128];
  const fw = sh;
  const scale = 0.5;
  const left = (w - fw * scale) / 2;
  const top = (h - fw * scale) / 2;
  const off = lift * 7;
  const imgAt = (f: number) =>
    `<div style="position:absolute;left:${left}px;top:${top}px;width:${fw * scale}px;height:${fw * scale}px;overflow:hidden"><img src="${png(id)}" style="position:static;width:${sw * scale}px;height:${sh * scale}px;margin-left:${-f * fw * scale}px"></div>`;
  const img = (extra: string, style: string) =>
    `<div style="position:absolute;left:${left + (extra === "s" ? off : 0)}px;top:${top + (extra === "s" ? off * 1.3 : 0)}px;width:${fw * scale}px;height:${fw * scale}px;overflow:hidden;${style}"><img src="${png(id)}" style="position:static;width:${sw * scale}px;height:${sh * scale}px;margin-left:${-frame * fw * scale}px"></div>`;
  // a propeller frame is only the blur disc, so it is shown over the body
  const body = frame >= 2 ? imgAt(0) : "";
  return `<div class="ground" style="width:${w}px;height:${h}px;background-image:url(${png(tex)})">${img("s", `filter:brightness(0) blur(${1 + lift}px);opacity:0.4`)}${body}${img("", "")}</div>`;
}

function aircraft(): string {
  const planes = ids.filter((i) => i.startsWith("plane-"));
  let html = `<h2>Aircraft: every frame (body, damaged, propeller 1-3) on sea, then on land at lifts 1, 2, 3</h2>`;
  for (const id of planes) {
    const [, h] = sizes[id] ?? [128, 128];
    const box = Math.max(110, h * 0.5 + 40);
    html += `<div class="row"><div class="cell" style="width:90px">${id.slice(6)}</div>`;
    for (let f = 0; f < 5; f++)
      html += `<div class="cell">${onGround(id, f, "tx-coast-deep", 2, box, box)}${["body", "damaged", "prop 1", "prop 2", "prop 3"][f]}</div>`;
    for (const lift of [1, 2, 3])
      html += `<div class="cell">${onGround(id, 0, "tx-coast-grass", lift, box, box)}lift ${String(lift)}</div>`;
    html += `</div>`;
  }
  return html;
}

function ships(): string {
  const strip = (prefix: string, tex: string, title: string) => {
    let html = `<h2>${title}</h2><div class="row">`;
    for (const id of ids.filter((i) => i.startsWith(prefix))) {
      const [w, h] = sizes[id] ?? [80, 80];
      const k = prefix === "ship-" ? 0.5 : 1;
      html += `<div class="cell"><div class="ground" style="width:${w * k + 24}px;height:${h * k + 24}px;background-image:url(${png(tex)})"><img src="${png(id)}" style="left:12px;top:12px;width:${w * k}px;height:${h * k}px"></div>${id}</div>`;
    }
    return `${html}</div>`;
  };
  return (
    strip("ship-", "tx-coast-deep", "Ships and boats (half size)") +
    strip("part-", "tx-docks-road", "Boss parts and ground targets") +
    strip("item-", "tx-coast-grass", "Pickups") +
    strip("bullet-", "tx-fjord-deep", "Tracers, flak and shells")
  );
}

function title(): string {
  const panel = (id: string, w: number, h: number, inner: string, style = "") =>
    `<div style="position:relative;width:${w}px;height:${h}px;background:url(${png(id)}) 0 0/100% 100%;${style}">${inner}</div>`;
  const screen = (bg: string, inner: string) =>
    `<div style="position:relative;width:640px;height:360px;overflow:hidden;background:url(${bg}) center/cover">${inner}</div>`;
  const words = (text: string, style: string) =>
    `<div style="position:absolute;${style}">${text}</div>`;
  const menu = ["START", "HANGAR", "HIGH SCORES", "SETTINGS"]
    .map(
      (m, i) =>
        `<div style="font:20px Cond;letter-spacing:1px;margin:6px 0;color:${i === 0 ? "#f2c860" : "#e4dfc8"};text-shadow:0 2px 3px #000">${i === 0 ? "&#9656; " : "&nbsp;&nbsp;"}${m}</div>`,
    )
    .join("");
  return `<h2>Title, story panel, stage intro, results and pause</h2>
<div class="row">
${screen(png("title"), words(menu, "left:390px;top:190px"))}
${screen(png("story-airfield"), panel("ui-story", 600, 92, words("GULL POINT, 0540. Wren, the Armada's freighters are off the point. Take B flight in low under the cloud, and mind the flak on the headland.", "left:26px;top:16px;right:26px;font:14px Type;line-height:20px;color:#2a2620"), "position:absolute;left:20px;bottom:14px"))}
</div><div class="row">
${screen(png("tx-coast-deep"), panel("ui-menu-small", 420, 200, words("<div style='font:30px Stencil;letter-spacing:3px'>STAGE 1</div><div style='font:20px Cond;margin-top:8px'>GULL POINT</div><div style='font:13px Cond;color:#b8b49c;margin-top:8px'>Grey sea, slate cliffs. Freighters under escort.</div>", "left:40px;top:34px;right:40px;text-align:center;color:#e8e2cc"), "position:absolute;left:110px;top:80px"))}
${screen(png("tx-coast-grass"), panel("ui-menu", 420, 330, words("<div style='font:28px Stencil;letter-spacing:3px;text-align:center'>MISSION REPORT</div><table style='font:16px Cond;width:100%;margin-top:18px'><tr><td>Aircraft down</td><td align=right>42</td></tr><tr><td>Ships sunk</td><td align=right>6</td></tr><tr><td>Chain</td><td align=right>x18</td></tr><tr><td>Gold wings</td><td align=right>FOUND</td></tr><tr><td style='padding-top:10px;color:#f2c860'>SCORE</td><td align=right style='padding-top:10px;color:#f2c860'>128,450</td></tr></table>", "left:46px;top:40px;right:46px;color:#e8e2cc"), "position:absolute;left:110px;top:15px"))}
${screen(png("tx-fjord-deep"), `<div style="position:absolute;inset:0;background:rgba(0,0,0,0.45)"></div>${panel("ui-menu-small", 360, 220, words("<div style='font:30px Stencil;letter-spacing:3px;text-align:center'>PAUSED</div>" + menu.replace("START", "CARRY ON"), "left:40px;top:30px;right:30px"), "position:absolute;left:140px;top:70px")}`)}
</div>`;
}

const browser = await chromium.launch({ args: ["--disable-gpu"] });
try {
  const page = await browser.newPage({ viewport: { width: 2000, height: 900 } });
  for (const [name, body] of [
    ["aircraft", aircraft()],
    ["ships", ships()],
    ["title", title()],
  ] as const) {
    await page.setContent(`<style>${css}</style>${body}`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await page.screenshot({
      path: join(root, ".forge/sheets", `sparkwing13d-${name}.png`),
      fullPage: true,
    });
    console.log(`wrote sparkwing13d-${name}.png`);
  }
} finally {
  await browser.close();
}
