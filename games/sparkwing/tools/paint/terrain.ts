/**
 * Seamless ground textures, seen from high above (session 13d): sea, sand, meadow, crops, forest
 * canopy, rock, snow, ice, marsh, dirt, roads, planks, steel plate and roof tiles. Each is 256 px
 * square and repeats both ways (every noise here has a period), and is laid in world space at 64
 * px a tile, so one picture covers four tiles. Colours come from a stage's palette.
 */
import {
  type RGB,
  type Surface,
  cells,
  clamp,
  fbm,
  mixRgb,
  noise,
  pixels,
  rgb,
  smooth,
  surface,
} from "./kit.ts";

export const TEX = 256;
/** Pixels a tile in a texture (a 256 px texture covers four tiles); water is laid larger, so its repeat is less plain. */
export const TEX_SCALE = 64;
export const scaleOf = (painter: string) => (painter === "water" ? 40 : TEX_SCALE);

export interface Pal {
  readonly lo: string;
  readonly mid: string;
  readonly hi: string;
  /** A fleck or accent colour (foam, lichen, flowers, rust). */
  readonly fleck?: string;
}

type Painter = (p: Pal, seed: number) => Surface;

const P = TEX;
/** Tileable fbm over the texture: `cellsAcross` noise cells across 256 px. */
const tf = (x: number, y: number, cellsAcross: number, seed: number, oct = 4) =>
  fbm((x / P) * cellsAcross, (y / P) * cellsAcross, seed, oct, cellsAcross);
const ramp3 = (p: Pal) => {
  const a = rgb(p.lo);
  const b = rgb(p.mid);
  const c = rgb(p.hi);
  return (t: number): RGB =>
    t < 0.5 ? mixRgb(a, b, clamp(t * 2)) : mixRgb(b, c, clamp(t * 2 - 1));
};
const out = (c: RGB, k = 1): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];

function make(fn: (x: number, y: number) => [number, number, number]): Surface {
  const s = surface(P, P);
  pixels(s, fn);
  return s;
}

const water: Painter = (p, seed) => {
  const col = ramp3(p);
  const foam = rgb(p.fleck ?? "#e8eeea");
  return make((x, y) => {
    const big = tf(x, y, 2, seed, 3);
    // wind waves: short crests across the screen, warped so no two lines are alike
    const warp = tf(x, y, 6, seed + 1, 2) - 0.5;
    const ph = (y / P) * 40 + warp * 6 + tf(x, y, 12, seed + 2, 2) * 2.4;
    const wave = 0.5 + 0.5 * Math.sin(ph * Math.PI * 2);
    const breakup = tf(x, y, 16, seed + 3, 3);
    const lines = wave * smooth(0.35, 0.7, breakup);
    const fine = tf(x, y, 48, seed + 4, 2);
    const t = 0.38 + (big - 0.5) * 0.55 + (lines - 0.4) * 0.22 + (fine - 0.5) * 0.12;
    let c = col(t);
    const crest =
      smooth(0.86, 0.98, wave) *
      smooth(0.6, 0.8, breakup) *
      smooth(0.3, 0.7, tf(x, y, 5, seed + 9, 3));
    c = mixRgb(c, foam, crest * 0.4);
    return out(c);
  });
};

const sand: Painter = (p, seed) => {
  const col = ramp3(p);
  return make((x, y) => {
    const big = tf(x, y, 3, seed, 3);
    const rip = Math.sin(((y + tf(x, y, 4, seed + 1, 2) * 40) / P) * Math.PI * 2 * 18);
    const grainV = noise(x * 0.9, y * 0.9, seed + 2, P * 0.9);
    const t = 0.45 + (big - 0.5) * 0.6 + rip * 0.05 + (grainV - 0.5) * 0.18;
    return out(col(t));
  });
};

const meadow: Painter = (p, seed) => {
  const col = ramp3(p);
  const fl = rgb(p.fleck ?? p.hi);
  return make((x, y) => {
    const a = tf(x, y, 2, seed, 4);
    const b = tf(x, y, 6, seed + 1, 4);
    const d = tf(x, y, 16, seed + 3, 2);
    const c = noise(x * 0.7, y * 0.7, seed + 2, P * 0.7);
    let k = col(0.1 + a * 0.6 + (b - 0.5) * 0.55 + (d - 0.5) * 0.2 + (c - 0.5) * 0.14);
    const speck = noise(x * 1.3, y * 1.3, seed + 4, P * 1.3);
    if (speck > 0.86) k = mixRgb(k, fl, 0.35);
    return out(k);
  });
};

const crops: Painter = (p, seed) => {
  const col = ramp3(p);
  return make((x, y) => {
    // rows across a field, a strip every 8 px, wobbling a little
    const row = 0.5 + 0.5 * Math.sin(((x + (tf(x, y, 2, seed, 2) - 0.5) * 6) / 4) * Math.PI * 2);
    const tone = tf(x, y, 2, seed + 1, 4);
    const strip = tf(x, y, 8, seed + 3, 2);
    const speck = noise(x * 0.8, y * 0.8, seed + 2, P * 0.8);
    return out(
      col(0.15 + tone * 0.6 + (strip - 0.5) * 0.25 + row * 0.08 + (speck - 0.5) * 0.14),
      0.95 + row * 0.05,
    );
  });
};

const canopy: Painter = (p, seed) => {
  const col = ramp3(p);
  const N = 22;
  return make((x, y) => {
    const u = (x / P) * N;
    const v = (y / P) * N;
    const [d1, d2, id] = cells(u, v, seed, N);
    // each crown a dome lit from the top left
    const [dx] = cells(u + 0.18, v + 0.18, seed, N);
    const lit = clamp(dx - d1 + 0.5);
    const crown = smooth(0.95, 0.45, d1);
    const gap = smooth(0.12, 0.02, d2 - d1);
    const leaf = noise(x * 0.8, y * 0.8, seed + 3, P * 0.8);
    const tone = tf(x, y, 3, seed + 5, 3);
    let t =
      0.12 +
      crown * 0.5 +
      (1 - lit) * 0.25 +
      (leaf - 0.5) * 0.2 +
      (id - 0.5) * 0.2 +
      (tone - 0.5) * 0.3;
    t -= gap * 0.35;
    return out(col(t), 0.8 + crown * 0.2);
  });
};

const rock: Painter = (p, seed) => {
  const col = ramp3(p);
  const li = rgb(p.fleck ?? p.hi);
  return make((x, y) => {
    // eroded rock: ridges and gullies from folded noise, a few deep clefts
    const r1 = 1 - Math.abs(tf(x, y, 3, seed, 5) * 2 - 1);
    const r2 = 1 - Math.abs(tf(x, y, 9, seed + 4, 3) * 2 - 1);
    const lit = tf(x - 2, y - 2, 3, seed, 5) - tf(x + 2, y + 2, 3, seed, 5);
    const cleft = smooth(0.1, 0.0, r1) * 0.6;
    const grainV = noise(x * 0.9, y * 0.9, seed + 2, P * 0.9);
    let c = col(0.15 + r1 * 0.45 + r2 * 0.2 + lit * 7 + (grainV - 0.5) * 0.16 - cleft * 0.5);
    const lichen = smooth(0.66, 0.8, tf(x, y, 6, seed + 3, 3));
    c = mixRgb(c, li, lichen * 0.3);
    return out(c);
  });
};

const snow: Painter = (p, seed) => {
  const col = ramp3(p);
  return make((x, y) => {
    const a = tf(x, y, 2, seed, 4);
    const drift = Math.sin(((x * 0.3 + y + tf(x, y, 3, seed + 1, 2) * 60) / P) * Math.PI * 2 * 6);
    const sp = noise(x * 1.1, y * 1.1, seed + 2, P * 1.1);
    return out(col(0.45 + (a - 0.5) * 0.7 + drift * 0.08 + (sp > 0.9 ? 0.2 : 0)));
  });
};

const ice: Painter = (p, seed) => {
  const col = ramp3(p);
  return make((x, y) => {
    const a = tf(x, y, 3, seed, 4);
    const [d1, d2] = cells((x / P) * 5, (y / P) * 5, seed + 1, 5);
    const crack = smooth(0.035, 0.0, d2 - d1);
    const [e1, e2] = cells((x / P) * 13, (y / P) * 13, seed + 2, 13);
    const fine = smooth(0.03, 0.0, e2 - e1) * 0.5;
    void d1;
    void e1;
    return out(col(0.4 + (a - 0.5) * 0.6 + crack * 0.45 - fine * 0.2));
  });
};

const marsh: Painter = (p, seed) => {
  const col = ramp3(p);
  const pool = rgb(p.fleck ?? "#3a4a44");
  return make((x, y) => {
    const a = tf(x, y, 3, seed, 4);
    const w = tf(x, y, 5, seed + 1, 4);
    const reed = noise(x * 0.5, y * 1.6, seed + 2, P * 0.5);
    let c = col(0.25 + a * 0.5 + (reed - 0.5) * 0.3);
    const wet = smooth(0.58, 0.64, w);
    c = mixRgb(c, pool, wet * 0.85);
    return out(c);
  });
};

const dirt: Painter = (p, seed) => {
  const col = ramp3(p);
  return make((x, y) => {
    const a = tf(x, y, 3, seed, 5);
    const pebble = smooth(0.82, 0.9, noise(x * 0.5, y * 0.5, seed + 1, P * 0.5));
    const g = noise(x, y, seed + 2, P);
    return out(col(0.2 + a * 0.6 + (g - 0.5) * 0.2 + pebble * 0.2));
  });
};

const cobbles: Painter = (p, seed) => {
  const col = ramp3(p);
  const N = 24;
  return make((x, y) => {
    const [d1, d2, id] = cells((x / P) * N, (y / P) * N, seed, N);
    const joint = smooth(0.08, 0.02, d2 - d1);
    const dome = 1 - d1 * 0.6;
    const g = noise(x, y, seed + 2, P);
    return out(col(0.2 + dome * 0.45 + (id - 0.5) * 0.25 + (g - 0.5) * 0.1 - joint * 0.5));
  });
};

const asphalt: Painter = (p, seed) => {
  const col = ramp3(p);
  return make((x, y) => {
    const a = tf(x, y, 3, seed, 4);
    const g = noise(x * 1.2, y * 1.2, seed + 2, P * 1.2);
    const patchV = smooth(0.62, 0.66, tf(x, y, 4, seed + 3, 3));
    return out(col(0.3 + a * 0.4 + (g - 0.5) * 0.25 - patchV * 0.12));
  });
};

const planks: Painter = (p, seed) => {
  const col = ramp3(p);
  const W = 16; // plank width
  return make((x, y) => {
    const row = Math.floor(y / W);
    const fy = (y % W) / W;
    // planks butt at different places on each row
    const off = (((row * 97) % 7) / 7) * P;
    const seg = Math.floor(((x + off) % P) / 64);
    const fx = (((x + off) % P) % 64) / 64;
    const id = noise(row * 3.1, seg * 5.3, seed, 0);
    const grainV = noise(((x + off) % P) * 0.08, y * 1.2, seed + row, P * 0.08);
    const gap = fy < 0.07 || fx < 0.015 ? 0.45 : 0;
    const bolt = fx > 0.05 && fx < 0.08 && Math.abs(fy - 0.5) < 0.12 ? 0.3 : 0;
    const t = 0.35 + (id - 0.5) * 0.35 + (grainV - 0.5) * 0.3 + (1 - Math.abs(fy - 0.5) * 2) * 0.08;
    return out(col(t - gap - bolt));
  });
};

const steel: Painter = (p, seed) => {
  const col = ramp3(p);
  const rust = rgb(p.fleck ?? "#6e3e20");
  return make((x, y) => {
    const px = x % 64;
    const py = y % 128;
    const seam = px < 1.5 || py < 1.5 ? 0.35 : 0;
    const lip = px < 3 || py < 3 ? -0.08 : 0;
    const riv =
      (px < 6 || px > 60 || py < 6 || py > 122) && (px + py) % 8 < 1.6 && (px < 5 || py < 5)
        ? 0.18
        : 0;
    const plate = noise(Math.floor(x / 64) * 1.7, Math.floor(y / 128) * 2.3, seed, 0);
    const a = tf(x, y, 4, seed + 1, 4);
    const streak = fbm((x / P) * 32, (y / P) * 3, seed + 2, 3, 0);
    let c = col(0.35 + (plate - 0.5) * 0.25 + (a - 0.5) * 0.3 - seam + lip + riv);
    c = mixRgb(c, rust, smooth(0.62, 0.78, streak) * 0.5 + smooth(0.68, 0.8, a) * 0.3);
    return out(c);
  });
};

const tiles: Painter = (p, seed) => {
  const col = ramp3(p);
  return make((x, y) => {
    const rowH = 8;
    const row = Math.floor(y / rowH);
    const fy = (y % rowH) / rowH;
    const off = row % 2 ? 5 : 0;
    const fx = ((x + off) % 10) / 10;
    const id = noise(Math.floor((x + off) / 10) * 1.3, row * 2.1, seed, 0);
    const a = tf(x, y, 3, seed + 1, 3);
    const shadeV = fy > 0.78 ? -0.3 : fy < 0.2 ? 0.08 : 0;
    const gap = fx < 0.08 ? -0.15 : 0;
    return out(col(0.4 + (id - 0.5) * 0.3 + (a - 0.5) * 0.35 + shadeV + gap));
  });
};

export const PAINTERS: Record<string, Painter> = {
  water,
  sand,
  meadow,
  crops,
  canopy,
  rock,
  snow,
  ice,
  marsh,
  dirt,
  cobbles,
  asphalt,
  planks,
  steel,
  tiles,
};

/** A stage's textures: tile code → [painter, palette]. */
export type ThemeTextures = Record<string, [keyof typeof PAINTERS, Pal]>;

export const THEMES: Record<string, ThemeTextures> = {
  // Gull Point: grey-green coast and a slate sea
  coast: {
    deep: ["water", { lo: "#24363e", mid: "#2f4650", hi: "#4a6268" }],
    shallow: ["water", { lo: "#3c5a58", mid: "#4f706a", hi: "#6f8c82" }],
    sand: ["sand", { lo: "#9c9074", mid: "#b8aa88", hi: "#d2c6a4" }],
    grass: ["meadow", { lo: "#4a5638", mid: "#5f6c45", hi: "#7c8656", fleck: "#a7a070" }],
    field: ["crops", { lo: "#6e6a3c", mid: "#8a8248", hi: "#a89c5e" }],
    forest: ["canopy", { lo: "#1e2818", mid: "#334028", hi: "#56633c" }],
    road: ["asphalt", { lo: "#4c4a46", mid: "#5f5c56", hi: "#77746c" }],
    dirt: ["dirt", { lo: "#5c4c38", mid: "#76644a", hi: "#94805e" }],
    rock: ["rock", { lo: "#4a4c48", mid: "#6a6c66", hi: "#8c8c84", fleck: "#8a9064" }],
    dock: ["planks", { lo: "#4a3a2a", mid: "#6a5440", hi: "#8a7258" }],
    roof: ["tiles", { lo: "#5a3a30", mid: "#7a4c3c", hi: "#94604a" }],
    deck: ["steel", { lo: "#4c5254", mid: "#646a6c", hi: "#80868a" }],
  },
  // Kessel Fjord: black basalt, snow and cold green water
  fjord: {
    deep: ["water", { lo: "#141e24", mid: "#1e2c32", hi: "#34464a" }],
    shallow: ["water", { lo: "#263a3a", mid: "#33504c", hi: "#4f6a62" }],
    snow: ["snow", { lo: "#9aa6ae", mid: "#c6ced2", hi: "#eef2f2" }],
    rock: ["rock", { lo: "#1e2022", mid: "#34383a", hi: "#54585a", fleck: "#6a7064" }],
    forest: ["canopy", { lo: "#141c18", mid: "#24302a", hi: "#3e4c42" }],
    ice: ["ice", { lo: "#8aa0aa", mid: "#a8bcc4", hi: "#d4e2e6" }],
    grass: ["meadow", { lo: "#3e4636", mid: "#525a44", hi: "#6c7058", fleck: "#9c9a86" }],
    dock: ["planks", { lo: "#3a3028", mid: "#54463a", hi: "#6c5c4c" }],
    road: ["asphalt", { lo: "#3a3a3a", mid: "#4a4a48", hi: "#62625e" }],
    roof: ["tiles", { lo: "#2c3034", mid: "#3e4448", hi: "#565c60" }],
  },
  // Saltreed Delta: ochre and olive, brown water
  delta: {
    deep: ["water", { lo: "#3a3a2a", mid: "#4c4a34", hi: "#66624a" }],
    shallow: ["water", { lo: "#4e4c34", mid: "#625e40", hi: "#7c7654" }],
    river: ["water", { lo: "#4a4630", mid: "#5e583c", hi: "#787052" }],
    marsh: ["marsh", { lo: "#4e5230", mid: "#646a3a", hi: "#7e8250", fleck: "#3a3e2c" }],
    grass: ["meadow", { lo: "#5a5a30", mid: "#727238", hi: "#8e8a4c", fleck: "#b4a25a" }],
    field: ["crops", { lo: "#5a6a38", mid: "#728444", hi: "#8e9e58" }],
    forest: ["canopy", { lo: "#20281a", mid: "#38442a", hi: "#58643c" }],
    sand: ["sand", { lo: "#8c7448", mid: "#a68a58", hi: "#c0a470" }],
    dirt: ["dirt", { lo: "#6a5034", mid: "#866a46", hi: "#a2865c" }],
    dock: ["planks", { lo: "#4a3a28", mid: "#66503a", hi: "#806a50" }],
    roof: ["tiles", { lo: "#6a5a3a", mid: "#86744c", hi: "#9e8c60" }],
  },
  // Rimefast Shelf: white ice, blue-grey shadow and a black sea
  ice: {
    deep: ["water", { lo: "#0c1418", mid: "#152026", hi: "#2a3a40" }],
    shallow: ["water", { lo: "#1c2c32", mid: "#2a3e44", hi: "#46585c" }],
    ice: ["ice", { lo: "#90a6b2", mid: "#b2c6ce", hi: "#e2eef0" }],
    snow: ["snow", { lo: "#a4b0ba", mid: "#ccd6dc", hi: "#f4f8f8" }],
    rock: ["rock", { lo: "#2a2e32", mid: "#40464a", hi: "#62686c", fleck: "#7a8288" }],
    deck: ["steel", { lo: "#40484c", mid: "#566064", hi: "#727c80", fleck: "#5a3a26" }],
  },
  // Ashmoor Docks at night: blue-black water, wet stone and sodium light
  docks: {
    deep: ["water", { lo: "#0a0e14", mid: "#121a22", hi: "#2a3038", fleck: "#c08a40" }],
    shallow: ["water", { lo: "#121a20", mid: "#1c262c", hi: "#343c40", fleck: "#c08a40" }],
    road: ["cobbles", { lo: "#1c1c20", mid: "#2c2c30", hi: "#46443e" }],
    dock: ["planks", { lo: "#1e1812", mid: "#30261c", hi: "#463a2c" }],
    deck: ["steel", { lo: "#1e2226", mid: "#2c3236", hi: "#444a4c", fleck: "#4a2a18" }],
    roof: ["tiles", { lo: "#18181c", mid: "#26262a", hi: "#3a3a3c" }],
    dirt: ["dirt", { lo: "#1e1a16", mid: "#2c2620", hi: "#403830" }],
    grass: ["meadow", { lo: "#141a14", mid: "#1e261c", hi: "#2c3428", fleck: "#3c4232" }],
  },
  // Corvane's Anchorage: a storm-slate sea under a gold dawn
  storm: {
    deep: ["water", { lo: "#1e282e", mid: "#2c3a40", hi: "#4e5c60", fleck: "#d8d4c4" }],
    shallow: ["water", { lo: "#2e3e40", mid: "#405452", hi: "#5e726c" }],
    sand: ["sand", { lo: "#7a705e", mid: "#968a72", hi: "#b2a68a" }],
    grass: ["meadow", { lo: "#3a4232", mid: "#4c5640", hi: "#666e52", fleck: "#8a8a68" }],
    rock: ["rock", { lo: "#363a3a", mid: "#505454", hi: "#727470", fleck: "#7a8060" }],
    deck: ["steel", { lo: "#3c4246", mid: "#525a5e", hi: "#6c7478" }],
    dock: ["planks", { lo: "#3e3228", mid: "#58483a", hi: "#706050" }],
  },
  // The Moonlight Run: navy sea, silver light
  moon: {
    deep: ["water", { lo: "#0c1426", mid: "#16223a", hi: "#3a4a66", fleck: "#c8d2e0" }],
    shallow: ["water", { lo: "#162438", mid: "#22344c", hi: "#46587a", fleck: "#c8d2e0" }],
    sand: ["sand", { lo: "#4a5060", mid: "#5e6476", hi: "#7a8090" }],
    rock: ["rock", { lo: "#1a2030", mid: "#2a3244", hi: "#465064", fleck: "#5a6478" }],
    forest: ["canopy", { lo: "#0e1420", mid: "#18202e", hi: "#2a3444" }],
    grass: ["meadow", { lo: "#141c28", mid: "#1e2836", hi: "#2e3a4a", fleck: "#5a6a80" }],
  },
};
