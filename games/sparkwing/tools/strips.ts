/**
 * Short sample strips of each theme with a few of its sprites, bullets and effects: the look
 * checkpoint's page (adapters/pixi/dev/looks.html) draws them so the themes can be compared side
 * by side before the stages are built. `node games/sparkwing/tools/strips.ts` writes
 * `tools/strips.json`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Grid, fbm, noise } from "./terrain.ts";

const W = 28;
const H = 40;

function harbour(): Grid {
  const g = new Grid(W, H, "~");
  g.where(0, H, (x, y) => fbm(x, y, 9, 1) > 0.6, "-");
  g.blob(6, 10, 5, 4, ".", 2).blob(21, 26, 6, 5, ".", 3).blob(10, 33, 3, 2, ":", 4);
  g.ring(".", ":~-", ":");
  g.where(0, H, (x, y) => g.get(x, y) === "." && fbm(x, y, 4, 5) > 0.6, "T");
  g.rect(18, 24, 3, 2, "+").rect(22, 27, 2, 2, "+").rect(4, 9, 2, 2, "+");
  g.rect(14, 26, 4, 1, "w").rect(8, 12, 1, 3, "w");
  g.rect(3, 8, 1, 1, "#");
  return g;
}
function canyon(): Grid {
  const g = new Grid(W, H, "#");
  g.path(0, H, 14, 12, ",", 7, 5);
  g.path(0, H, 14, 3, "r", 7, 5, ",");
  g.where(0, H, (x, y) => g.get(x, y) === "#" && fbm(x, y, 5, 8) > 0.62, "M");
  g.where(0, H, (x, y) => g.get(x, y) === "M" && noise(x, y, 2, 9) > 0.6, "T");
  g.where(0, H, (x, y) => g.get(x, y) === "," && noise(x, y, 3, 10) > 0.75, ":");
  return g;
}
function marsh(): Grid {
  const g = new Grid(W, H, "%");
  g.where(0, H, (x, y) => fbm(x, y, 7, 11) > 0.58, "o");
  g.where(0, H, (x, y) => fbm(x, y, 7, 11) > 0.7, "-");
  g.where(0, H, (x, y) => fbm(x, y, 6, 12) < 0.32, ".");
  g.where(0, H, (x, y) => g.get(x, y) === "." && noise(x, y, 3, 13) > 0.55, "T");
  g.path(0, H, 6, 1, "w", 14, 3);
  return g;
}
function frost(): Grid {
  const g = new Grid(W, H, "*");
  g.where(0, 16, (x, y) => fbm(x, y, 6, 15) > 0.55, "^");
  g.where(0, 16, (x, y) => g.get(x, y) === "*" && noise(x, y, 3, 16) > 0.6, "T");
  g.where(14, 26, (x, y) => fbm(x, y, 6, 17) > 0.45, "i");
  g.where(26, H, () => true, "~");
  g.blob(8, 32, 3, 2, "i", 18).blob(20, 35, 2, 2, "i", 19);
  g.where(24, 27, (x, y) => g.get(x, y) === "*" && noise(x, y, 2, 20) > 0.5, "-");
  return g;
}
function gears(): Grid {
  const g = new Grid(W, H, "_");
  for (let y = 0; y < H; y += 8) g.rect(0, y + 6, W, 1, "=");
  g.rect(3, 2, 6, 3, "+").rect(17, 10, 8, 4, "+").rect(6, 18, 5, 4, "+").rect(19, 26, 5, 3, "+");
  g.rect(12, 0, 1, 40, "H").rect(13, 20, 6, 1, "H");
  g.rect(0, 30, 4, 6, "#").rect(24, 32, 4, 6, "#");
  return g;
}
function tower(): Grid {
  const g = new Grid(W, H, " ");
  g.blob(8, 8, 6, 4, "c", 21).blob(22, 22, 5, 5, "c", 22).blob(6, 32, 4, 3, "c", 23);
  g.rect(12, 14, 4, 20, "_").rect(11, 14, 1, 20, "H").rect(16, 14, 1, 20, "H");
  g.rect(12, 18, 4, 2, "+").rect(12, 26, 4, 3, "+");
  return g;
}
function starlight(): Grid {
  const g = new Grid(W, H, " ");
  g.blob(7, 10, 5, 3, "c", 24).blob(20, 24, 6, 4, "c", 25).blob(10, 34, 3, 2, "c", 26);
  g.blob(20, 24, 3, 2, ".", 27, 0.3, "c");
  return g;
}

/** A sprite to show on a strip: look, tile x, tile y (from the strip's top), and lift. */
type Show = [string, number, number, number?];
const strips: Record<
  string,
  { theme: string; background: string; rows: string[]; show: Show[]; bullets: [string, number][] }
> = {
  harbour: {
    theme: "harbour",
    background: "harbour",
    rows: harbour().rows(),
    show: [
      ["glider", 10, 6, 3],
      ["glider", 12, 7, 3],
      ["glider", 14, 8, 3],
      ["buoy", 20, 12],
      ["duckboat", 6, 20],
      ["cap-spread", 18, 16, 2],
      ["tugpup", 22, 4, 3],
    ],
    bullets: [
      ["b-round", 8],
      ["b-small", 6],
    ],
  },
  canyon: {
    theme: "canyon",
    background: "canyon",
    rows: canyon().rows(),
    show: [
      ["drillmole", 8, 8],
      ["tumbletop", 14, 6, 2],
      ["hopkite", 18, 10, 3],
      ["nest-turret", 20, 4],
      ["rockgate", 12, 14],
      ["pchip", 16, 15, 2],
    ],
    bullets: [
      ["b-petal", 8],
      ["b-round", 6],
    ],
  },
  marsh: {
    theme: "marsh",
    background: "marsh",
    rows: marsh().rows(),
    show: [
      ["frogtank", 8, 10],
      ["moth", 16, 6, 3],
      ["moth", 18, 8, 3],
      ["lilyraft", 20, 14],
      ["lantern-barge", 12, 4],
      ["bomb-item", 14, 15, 2],
    ],
    bullets: [
      ["b-big", 4],
      ["b-round", 8],
    ],
  },
  frost: {
    theme: "frost",
    background: "frost",
    rows: frost().rows(),
    show: [
      ["snowtank", 6, 4],
      ["icebat", 14, 8, 3],
      ["sled", 20, 6],
      ["floe-m", 10, 14],
      ["floe-s", 20, 15],
      ["icicle", 16, 3, 4],
      ["pip-item", 12, 11, 2],
    ],
    bullets: [
      ["b-flake", 8],
      ["b-blue", 6],
    ],
  },
  gears: {
    theme: "gears",
    background: "gears",
    rows: gears().rows(),
    show: [
      ["rivet", 6, 6, 3],
      ["rivet", 9, 7, 3],
      ["crane-arm", 20, 4],
      ["piston", 4, 13],
      ["searchtower", 22, 12],
      ["vent", 15, 9],
      ["steam", 15, 8],
      ["mate-item", 10, 14, 2],
    ],
    bullets: [
      ["b-small", 10],
      ["b-star", 6],
    ],
  },
  tower: {
    theme: "tower",
    background: "tower",
    rows: tower().rows(),
    show: [
      ["magnetbell", 8, 6, 3],
      ["junk", 14, 8],
      ["junk", 18, 12],
      ["glider-red", 20, 6, 3],
      ["feather", 6, 14, 2],
    ],
    bullets: [
      ["b-big", 3],
      ["b-petal", 8],
    ],
  },
  starlight: {
    theme: "starlight",
    background: "starlight",
    rows: starlight().rows(),
    show: [
      ["starbell", 10, 6, 3],
      ["starbell", 16, 6, 3],
      ["wingmate", 11, 15, 2],
      ["star", 18, 12, 1],
    ],
    bullets: [
      ["b-star", 10],
      ["b-blue", 6],
    ],
  },
};
writeFileSync(join(import.meta.dirname, "strips.json"), JSON.stringify(strips, null, 1) + "\n");
console.log(`wrote ${Object.keys(strips).length} strips`);
