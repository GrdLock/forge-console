/**
 * The title picture (session 13d): a Swift banking over a grey sea through broken cloud, a flight
 * of Hakes far below, and the name in Forge Stencil, painted as one image (the lettering is part
 * of the picture, so no font is needed to show it). Also one story panel: three Swifts parked on
 * a grass field at dawn.
 */
import { type Surface, fbm, grain, mask, paintThrough, rgba, smooth, surface } from "./kit.ts";
import { paintPlane } from "./aircraft.ts";
import { PLANES, SCHEMES, swift } from "./planes.ts";
import { PAINTERS, THEMES } from "./terrain.ts";
import { clouds } from "./ui.ts";

async function stencilFont(): Promise<void> {
  const face = new FontFace("Forge Stencil", "url(/fonts/ForgeStencil.ttf)");
  await face.load();
  document.fonts.add(face);
}

function tiled(src: Surface, w: number, h: number, scale: number): Surface {
  const s = surface(w, h);
  const pat = s.g.createPattern(src.c, "repeat")!;
  pat.setTransform(new DOMMatrix().scale(scale));
  s.g.fillStyle = pat;
  s.g.fillRect(0, 0, w, h);
  return s;
}

function silhouette(src: Surface, color: string): Surface {
  const s = surface(src.w, src.h);
  s.g.drawImage(src.c, 0, 0);
  s.g.globalCompositeOperation = "source-in";
  s.g.fillStyle = color;
  s.g.fillRect(0, 0, s.w, s.h);
  return s;
}

/** Draws a plane picture turned by `rot` with its centre at (x, y). */
function place(
  g: CanvasRenderingContext2D,
  img: Surface,
  x: number,
  y: number,
  rot: number,
  scale = 1,
): void {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(scale, scale);
  g.drawImage(img.c, -img.w / 2, -img.h / 2);
  g.restore();
}

export async function paintTitle(): Promise<Surface> {
  await stencilFont();
  const W = 1280;
  const H = 720;
  const s = surface(W, H);
  const g = s.g;
  const [, seaPal] = THEMES.coast!.deep!;
  g.drawImage(tiled(PAINTERS.water!(seaPal, 7), W, H, 1.6).c, 0, 0);
  // the flight far below, and their shadows on the sea
  const hake = paintPlane({ ...PLANES.find((p) => p.id === "hake")!, down: false });
  for (const [x, y] of [
    [880, 560],
    [930, 600],
    [830, 600],
  ] as const) {
    g.save();
    g.globalAlpha = 0.35;
    g.filter = "blur(2px)";
    place(g, silhouette(hake.body, "#000000"), x + 30, y + 40, -0.5, 0.42);
    g.restore();
    place(g, hake.body, x, y, -0.5, 0.42);
  }
  // broken cloud between the flight and the Swift
  const low = clouds(640, 311, 0.55, "#f2f2ee", "#8c949a");
  g.save();
  g.globalAlpha = 0.9;
  g.drawImage(low.c, -200, -120, 1280 * 1.3, 1280 * 1.3);
  g.restore();
  // the Swift, big and banking, with its shadow thrown far down onto the cloud
  const big = swift("title", SCHEMES.sea!, 11);
  const p = paintPlane({ ...big, size: 300, zoom: 300 / 64 });
  g.save();
  g.globalAlpha = 0.28;
  g.filter = "blur(8px)";
  place(g, silhouette(p.body, "#10161a"), 500, 520, -0.32, 0.62);
  g.restore();
  place(g, p.body, 380, 360, -0.32, 0.95);
  g.save();
  g.globalAlpha = 0.9;
  place(g, p.props[1]!, 380, 360, -0.32, 0.95);
  g.restore();
  // a high wisp passing over one wingtip
  const hi = clouds(512, 312, 0.62, "#ffffff", "#c8ccd0", 3);
  g.save();
  g.globalAlpha = 0.45;
  g.drawImage(hi.c, -300, -360, 1900, 1900);
  g.restore();
  // light and a vignette
  const vig = g.createRadialGradient(W * 0.4, H * 0.45, H * 0.2, W * 0.5, H * 0.5, W * 0.75);
  vig.addColorStop(0, "rgba(255,240,210,0.08)");
  vig.addColorStop(1, "rgba(5,8,12,0.55)");
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);
  // the name, in worn stencil paint
  const word = surface(W, H);
  const wg = word.g;
  wg.textAlign = "right";
  wg.fillStyle = "#e6dfc6";
  wg.font = "124px 'Forge Stencil'";
  wg.letterSpacing = "6px";
  wg.fillText("SPARKWING", 1220, 210);
  wg.font = "58px 'Forge Stencil'";
  wg.letterSpacing = "22px";
  wg.fillText("SQUADRON", 1200, 290);
  wg.fillStyle = "#b8a058";
  wg.fillRect(700, 312, 500, 5);
  paintThrough(
    wg,
    mask(W, H, (x, y) => smooth(0.62, 0.7, fbm(x / 5, y / 5, 9, 3)) * 0.9),
    "#000000",
    1,
    "destination-out",
  );
  g.save();
  g.shadowColor = "rgba(0,0,0,0.75)";
  g.shadowBlur = 14;
  g.shadowOffsetY = 5;
  g.drawImage(word.c, 0, 0);
  g.restore();
  grain(s, 313, 0.025);
  return s;
}

/** A story panel: three Swifts parked on a dawn airfield, seen from above. */
export function paintAirfield(): Surface {
  const W = 960;
  const H = 540;
  const s = surface(W, H);
  const g = s.g;
  const [, grass] = THEMES.coast!.grass!;
  const [, dirt] = THEMES.coast!.dirt!;
  g.drawImage(tiled(PAINTERS.meadow!(grass, 21), W, H, 1.5).c, 0, 0);
  // a worn strip and a taxi track
  g.save();
  g.globalAlpha = 0.75;
  const strip = tiled(PAINTERS.dirt!(dirt, 22), W, H, 1.5);
  g.beginPath();
  g.moveTo(0, 360);
  g.lineTo(W, 300);
  g.lineTo(W, 420);
  g.lineTo(0, 480);
  g.closePath();
  g.clip();
  g.drawImage(strip.c, 0, 0);
  g.restore();
  for (const [x, y, sch, seed] of [
    [230, 200, SCHEMES.sea!, 11],
    [470, 180, SCHEMES.olive!, 12],
    [710, 160, SCHEMES.sea!, 18],
  ] as const) {
    const p = paintPlane({ ...swift("park", sch, seed), size: 150, zoom: 150 / 64 });
    g.save();
    g.globalAlpha = 0.55;
    g.filter = "blur(4px)";
    // the low sun throws long shadows to the right
    place(g, silhouette(p.body, "#0c100a"), x + 46, y + 18, 0.15, 1);
    g.restore();
    place(g, p.body, x, y, 0.15, 1);
  }
  const dawn = g.createLinearGradient(0, 0, W, H);
  dawn.addColorStop(0, "rgba(255,190,110,0.22)");
  dawn.addColorStop(1, "rgba(20,24,40,0.35)");
  g.fillStyle = dawn;
  g.fillRect(0, 0, W, H);
  grain(s, 314, 0.03);
  void rgba;
  return s;
}
