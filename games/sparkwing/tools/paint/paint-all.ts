/**
 * Runs in the page (see run.ts): paints every sheet asked for and hands back PNGs as base64,
 * and, when asked, one contact sheet of them all on a ground colour.
 */
import { type Surface, sheet, surface } from "./kit.ts";
import { OUT, planeSheet } from "./aircraft.ts";
import { PLANES } from "./planes.ts";
import { GROUND, PARTS, PICKUPS, SHIPS } from "./fleet.ts";
import { SOUT, paintPart, paintShip } from "./ships.ts";
import { PAINTERS, THEMES, scaleOf } from "./terrain.ts";
import { paintAirfield, paintTitle } from "./title.ts";
import { paintCast } from "./cast.ts";
import { BULLETS, MARKS, clouds, fogBank, mark, paper, plate } from "./ui.ts";

export interface Job {
  readonly id: string;
  readonly scale: number;
  readonly grid?: [number, number];
  readonly repeat?: boolean;
  paint(): Surface | Promise<Surface>;
}

const jobs: Job[] = [
  ...PLANES.map((p): Job => ({
    id: `plane-${p.id}`,
    scale: 40 * OUT,
    grid: [p.size * OUT, p.size * OUT],
    paint: () => planeSheet(p),
  })),
  ...SHIPS.map((sp): Job => ({
    id: `ship-${sp.id}`,
    scale: 40 * SOUT,
    paint: () => paintShip(sp),
  })),
  ...[...PARTS, ...GROUND].map((p): Job => ({
    id: `part-${p.id}`,
    scale: 40 * SOUT,
    paint: () => paintPart(p.size, p.paint, p.seed),
  })),
  ...Object.entries(THEMES).flatMap(([theme, kinds]) =>
    Object.entries(kinds).map(([kind, [painter, pal]], i): Job => ({
      id: `tx-${theme}-${kind}`,
      scale: scaleOf(painter),
      repeat: true,
      paint: () => PAINTERS[painter]!(pal, 100 + i * 7 + theme.length * 31),
    })),
  ),
  { id: "title", scale: 40, paint: paintTitle },
  { id: "story-airfield", scale: 40, paint: paintAirfield },
  // panels as the HUD and menus are laid out (tiles wide and high)
  { id: "ui-side", scale: 80, paint: () => plate(4, 18, 201, "#3e4030", "#24261e") },
  { id: "ui-box", scale: 80, paint: () => plate(3.4, 2.4, 202) },
  { id: "ui-box-tall", scale: 80, paint: () => plate(3.4, 4.6, 203) },
  { id: "ui-menu", scale: 80, paint: () => plate(9, 7.5, 204) },
  { id: "ui-menu-small", scale: 80, paint: () => plate(7, 4.2, 205) },
  { id: "ui-menu-wide", scale: 80, paint: () => plate(16, 10, 206) },
  { id: "ui-story", scale: 80, paint: () => paper(22, 3.4, 207) },
  // the story's and the fight's small pieces, one 128 px frame each, in CAST order
  { id: "cast", scale: 80, grid: [128, 128], paint: () => sheet(128, 128, paintCast()) },
  // the HUD marks share one sheet, one 64 px frame each, in MARKS order (pip, pip-empty, bomb, life)
  {
    id: "hud-marks",
    scale: 80,
    grid: [64, 64],
    paint: () =>
      sheet(
        64,
        64,
        MARKS.map((m) => mark(m.n, m.draw, m.seed)),
      ),
  },
  ...BULLETS.map((b): Job => ({ id: `bullet-${b.id}`, scale: 80, paint: b.paint })),
  // cloud layers: day, storm and night
  {
    id: "cloud-day",
    scale: 40,
    repeat: true,
    paint: () => clouds(512, 301, 0.56, "#f4f4f0", "#9aa0a6"),
  },
  {
    id: "cloud-thin",
    scale: 40,
    repeat: true,
    paint: () => clouds(512, 302, 0.6, "#e8ecee", "#b0b8bc", 3),
  },
  {
    id: "cloud-storm",
    scale: 40,
    repeat: true,
    paint: () => clouds(512, 303, 0.5, "#a8acaa", "#3e4446"),
  },
  {
    id: "cloud-shade",
    scale: 30,
    repeat: true,
    paint: () => clouds(512, 305, 0.55, "#000000", "#000000", 3),
  },
  {
    id: "cloud-night",
    scale: 40,
    repeat: true,
    paint: () => clouds(512, 304, 0.58, "#6a7892", "#141a28"),
  },
  // the marsh's fog banks: three torn banks of mist, one 512 x 192 frame each
  {
    id: "fog-bank",
    scale: 40,
    grid: [512, 192],
    paint: () =>
      sheet(512, 192, [fogBank(512, 192, 411), fogBank(512, 192, 412), fogBank(512, 192, 413)]),
  },
  ...PICKUPS.map((p): Job => ({
    id: `item-${p.id}`,
    scale: 40 * SOUT,
    paint: () => paintPart(p.size, p.paint, p.seed),
  })),
];

async function png(s: Surface): Promise<string> {
  const blob = await new Promise<Blob>((ok) => s.c.toBlob((b) => ok(b!), "image/png"));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000)
    bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function paintAll(only?: string[], wantSheet?: boolean) {
  const images = [];
  const painted: [string, Surface][] = [];
  for (const job of jobs) {
    if (
      only &&
      !only.some((o) => job.id === o || job.id.startsWith(`${o}-`) || job.id.startsWith(o))
    )
      continue;
    const t = performance.now();
    const s = await job.paint();
    console.log(
      `${job.id}: ${String(s.w)}x${String(s.h)} in ${(performance.now() - t).toFixed(0)} ms`,
    );
    painted.push([job.id, s]);
    images.push({
      id: job.id,
      png: `${job.id}.png`,
      w: s.w,
      h: s.h,
      scale: job.scale,
      ...(job.grid ? { grid: job.grid } : {}),
      ...(job.repeat ? { repeat: true } : {}),
      data: await png(s),
    });
  }
  let sheet: string | undefined;
  if (wantSheet) {
    const pad = 16;
    const W = 1600;
    let x = pad;
    let y = pad + 18;
    let rowH = 0;
    const places: [number, number, string, Surface][] = [];
    for (const [id, s] of painted) {
      const w = Math.min(s.w, W - pad * 2);
      const h = (s.h * w) / s.w;
      if (x + w > W - pad) {
        x = pad;
        y += rowH + pad + 18;
        rowH = 0;
      }
      places.push([x, y, id, s]);
      x += w + pad;
      rowH = Math.max(rowH, h);
    }
    const out = surface(W, y + rowH + pad);
    const g = out.g;
    g.fillStyle = "#6f7a6c";
    g.fillRect(0, 0, out.w, out.h);
    g.font = "12px sans-serif";
    for (const [px, py, id, s] of places) {
      const w = Math.min(s.w, W - pad * 2);
      g.fillStyle = "#1b1e1a";
      g.fillText(id, px, py - 5);
      g.drawImage(s.c, px, py, w, (s.h * w) / s.w);
    }
    sheet = await png(out);
  }
  return { images, sheet };
}
