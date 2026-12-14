/**
 * Sample strips of the WWII look (session 13d), one per stage idea, with the painted planes, ships
 * and ground targets on them: the look page draws them for the look checkpoint
 * (`looks.html?game=sparkwing&strips=paint&strip=coast`). Writes `tools/paint/strips.json`.
 *
 *   node games/sparkwing/tools/paint/strips.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Grid, fbm, noise } from "../terrain.ts";

const W = 32;
const H = 44;

function coast(): Grid {
  // Gull Point: sea at the bottom, a cliffed coast, fields with hedges, a village and a quay
  const g = new Grid(W, H, ".");
  g.where(0, H, (x, y) => y > 24 + fbm(x, y, 6, 1) * 8 - x * 0.12, "~");
  g.where(0, H, (x, y) => g.get(x, y) === "~" && y < 30 + fbm(x, y, 5, 2) * 6 - x * 0.12, "-");
  g.ring(".", "-~", ":");
  g.where(0, 26, (x, y) => g.get(x, y) === "." && y > 15 + fbm(x, y, 5, 3) * 6 && x > 14, "#");
  g.where(0, 22, (x, y) => g.get(x, y) === "." && fbm(x, y, 4, 4) > 0.55, '"');
  g.where(0, 22, (x, y) => g.get(x, y) === "." && fbm(x, y, 5, 5) > 0.64, "T");
  g.path(0, 24, 8, 3, "=", 1, 9);
  g.rect(4, 14, 3, 2, "+").rect(8, 16, 2, 2, "+").rect(5, 18, 2, 1, "+");
  g.rect(6, 22, 1, 5, "w").rect(7, 26, 4, 1, "w");
  return g;
}
function fjord(): Grid {
  const g = new Grid(W, H, "~");
  g.where(0, H, (x, y) => Math.abs(x - 16 - Math.sin(y / 7) * 4) > 7 + fbm(x, y, 4, 6) * 4, "#");
  g.where(0, H, (x, y) => g.get(x, y) === "#" && Math.abs(x - 16 - Math.sin(y / 7) * 4) > 11, "*");
  g.where(0, H, (x, y) => g.get(x, y) === "*" && fbm(x, y, 4, 7) > 0.6, "T");
  g.where(0, H, (x, y) => g.get(x, y) === "*" && noise(x, y, 3, 8) > 0.8, "^");
  g.where(0, H, (x, y) => g.get(x, y) === "~" && Math.abs(x - 16 - Math.sin(y / 7) * 4) > 5, "-");
  g.blob(16, 6, 3, 2, "i", 9);
  return g;
}
function delta(): Grid {
  const g = new Grid(W, H, "%");
  g.where(0, H, (x, y) => fbm(x, y, 6, 11) < 0.42, ".");
  g.where(0, H, (x, y) => g.get(x, y) === "." && fbm(x, y, 4, 12) > 0.5, '"');
  g.where(0, H, (x, y) => g.get(x, y) === "%" && fbm(x, y, 3, 13) > 0.66, "o");
  g.where(0, H, (x, y) => g.get(x, y) === "." && noise(x, y, 3, 14) > 0.7, "T");
  g.path(0, H, 14, 3, "r", 9, 6);
  g.path(0, H, 22, 1, ",", 5, 15);
  g.rect(20, 12, 2, 2, "+").rect(23, 14, 2, 1, "+");
  g.rect(11, 20, 2, 1, "w");
  return g;
}
function ice(): Grid {
  const g = new Grid(W, H, "~");
  g.where(0, H, (x, y) => y < 14 + fbm(x, y, 6, 15) * 8, "i");
  g.where(0, H, (x, y) => g.get(x, y) === "i" && fbm(x, y, 5, 16) > 0.58, "*");
  g.where(0, H, (x, y) => g.get(x, y) === "*" && noise(x, y, 3, 17) > 0.7, "^");
  g.blob(8, 30, 3, 2, "i", 18).blob(24, 34, 2, 2, "i", 19).blob(16, 40, 2, 1, "i", 20);
  g.rect(18, 6, 6, 3, "_");
  return g;
}
function docks(): Grid {
  const g = new Grid(W, H, "~");
  g.rect(0, 0, W, 16, "=");
  g.where(0, 16, (x, y) => (x % 9 > 1 && y % 7 > 1) || (x % 9 > 1 && y % 7 === 0), "+");
  g.rect(0, 16, W, 3, "_");
  g.rect(4, 19, 3, 12, "w").rect(14, 19, 3, 9, "w").rect(24, 19, 3, 14, "w");
  g.rect(0, 5, W, 1, "=").rect(9, 0, 1, 16, "=").rect(18, 0, 1, 16, "=");
  g.where(30, H, (x, y) => noise(x, y, 4, 21) > 0.6, "-");
  return g;
}
function storm(): Grid {
  const g = new Grid(W, H, "~");
  g.where(0, H, (x, y) => fbm(x, y, 8, 23) > 0.64, "-");
  g.blob(26, 8, 4, 5, "#", 24).ring("#", "~-", ":");
  g.where(0, H, (x, y) => g.get(x, y) === "#" && fbm(x, y, 3, 25) > 0.62, ".");
  return g;
}
function moon(): Grid {
  const g = new Grid(W, H, "~");
  g.where(0, H, (x, y) => fbm(x, y, 7, 27) > 0.62, "-");
  g.blob(6, 12, 4, 3, ".", 28).ring(".", "~-", ":");
  g.where(0, H, (x, y) => g.get(x, y) === "." && noise(x, y, 2, 29) > 0.55, "T");
  return g;
}

type Show = [string, number, number, number?];
const strips: Record<
  string,
  {
    theme: string;
    background: string;
    rows: string[];
    show: Show[];
    bullets: [string, number][];
    craft: string;
  }
> = {
  coast: {
    theme: "ww-coast",
    background: "ww-coast",
    rows: coast().rows(),
    craft: "ww-swift",
    show: [
      ["ww-hake", 12, 4, 3],
      ["ww-hake", 14, 5, 3],
      ["ww-hake", 16, 6, 3],
      ["ww-freighter", 22, 12],
      ["ww-patrol", 8, 14],
      ["ww-pillbox", 20, 3],
      ["ww-flakpit", 26, 5],
      ["ww-can-guns", 14, 11, 2],
    ],
    bullets: [
      ["ww-tracer", 8],
      ["ww-flak", 6],
    ],
  },
  fjord: {
    theme: "ww-fjord",
    background: "ww-fjord",
    rows: fjord().rows(),
    craft: "ww-swift-olive",
    show: [
      ["ww-destroyer", 16, 9],
      ["ww-coastgun", 5, 6],
      ["ww-corvid", 20, 4, 3],
      ["ww-searchlight", 27, 12],
      ["ww-plate", 14, 15, 2],
    ],
    bullets: [
      ["ww-tracer", 4],
      ["ww-flak", 8],
    ],
  },
  delta: {
    theme: "ww-delta",
    background: "ww-delta",
    rows: delta().rows(),
    craft: "ww-swift-desert",
    show: [
      ["ww-gunboat", 15, 8],
      ["ww-armourcar", 22, 6],
      ["ww-skua", 10, 4, 3],
      ["ww-flakpit", 26, 12],
      ["ww-strike", 18, 14, 2],
    ],
    bullets: [
      ["ww-tracer", 8],
      ["ww-flak", 6],
    ],
  },
  ice: {
    theme: "ww-ice",
    background: "ww-ice",
    rows: ice().rows(),
    craft: "ww-swift",
    show: [
      ["ww-icebreaker", 12, 12],
      ["ww-marlin", 22, 5, 3],
      ["ww-turret-flak", 21, 4],
      ["ww-badge", 18, 14, 2],
    ],
    bullets: [
      ["ww-tracer", 8],
      ["ww-flak", 6],
    ],
  },
  docks: {
    theme: "ww-docks",
    background: "ww-docks",
    rows: docks().rows(),
    craft: "ww-swift-night",
    show: [
      ["ww-cranegun", 12, 3],
      ["ww-railgun", 20, 2],
      ["ww-searchlight", 4, 6],
      ["ww-nightjar", 16, 6, 3],
      ["ww-torpedo", 10, 13],
      ["ww-flare", 22, 14, 2],
    ],
    bullets: [
      ["ww-tracer", 10],
      ["ww-flak", 6],
    ],
  },
  storm: {
    theme: "ww-storm",
    background: "ww-storm",
    rows: storm().rows(),
    craft: "ww-swift-metal",
    show: [
      ["ww-carrier", 10, 8],
      ["ww-bulwark", 20, 5, 4],
      ["ww-destroyer", 24, 15],
      ["ww-goldwings", 16, 13, 2],
    ],
    bullets: [
      ["ww-tracer", 3],
      ["ww-flak", 8],
    ],
  },
  moon: {
    theme: "ww-moon",
    background: "ww-moon",
    rows: moon().rows(),
    craft: "ww-swift-silver",
    show: [
      ["ww-albatross", 18, 6, 4],
      ["ww-wingmate", 14, 16, 3],
      ["ww-wingmate", 18, 16, 3],
      ["ww-flakbarge", 6, 14],
    ],
    bullets: [
      ["ww-tracer", 10],
      ["ww-flak", 6],
    ],
  },
};

writeFileSync(join(import.meta.dirname, "strips.json"), `${JSON.stringify(strips, null, 1)}\n`);
console.log(`wrote ${String(Object.keys(strips).length)} strips`);
