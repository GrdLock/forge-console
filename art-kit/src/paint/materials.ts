/**
 * What things are made of: how a surface catches the light, and its fine texture as a value
 * (lighter and darker) and a height (bumps). Distances are in drawing units, so a texture has
 * the same size whatever the picture's resolution.
 */
import { cells, fbm, noise, smooth } from "../core/noise.ts";

export const MATERIALS = [
  "plain",
  "skin",
  "fur",
  "cloth",
  "leather",
  "metal",
  "wood",
  "stone",
  "brick",
  "bark",
  "leaf",
  "water",
  "glass",
  "paper",
  "bone",
  "rust",
  "ice",
  "plaster",
  "ground",
  "snow",
  "sand",
] as const;
export type Material = (typeof MATERIALS)[number];
export const materialIndex = new Map<string, number>(MATERIALS.map((m, i) => [m, i]));

export interface Surface {
  /** How strong and how tight the highlight is. */
  readonly shine: number;
  readonly gloss: number;
  /** Mirrors its surroundings, 0 to 1. */
  readonly mirror: number;
  /** Light passing through at the shadow's edge, 0 to 1 (skin, leaves, snow). */
  readonly soft: number;
  /** How much the fine heights tilt the light. */
  readonly bump: number;
}

const s = (shine: number, gloss: number, mirror: number, soft: number, bump: number): Surface => ({
  shine,
  gloss,
  mirror,
  soft,
  bump,
});

export const SURFACES: Readonly<Record<Material, Surface>> = {
  plain: s(0.1, 18, 0, 0.1, 0.25),
  skin: s(0.16, 16, 0.02, 0.6, 0.3),
  fur: s(0.07, 10, 0, 0.35, 0.9),
  cloth: s(0.02, 6, 0, 0.12, 0.8),
  leather: s(0.22, 22, 0.04, 0.05, 1),
  metal: s(0.9, 60, 0.75, 0, 0.35),
  wood: s(0.1, 16, 0.02, 0.05, 0.9),
  stone: s(0.05, 10, 0, 0, 1.5),
  brick: s(0.04, 10, 0, 0, 1.6),
  bark: s(0.03, 8, 0, 0, 1.8),
  leaf: s(0.05, 14, 0, 0.45, 1.3),
  water: s(0.9, 90, 0.6, 0.2, 0.9),
  glass: s(1, 120, 0.6, 0.1, 0.05),
  paper: s(0.01, 6, 0, 0.1, 0.35),
  bone: s(0.2, 20, 0.02, 0.25, 0.7),
  rust: s(0.06, 12, 0.02, 0, 1.6),
  ice: s(0.8, 70, 0.4, 0.5, 0.6),
  plaster: s(0.03, 8, 0, 0, 0.8),
  ground: s(0.02, 8, 0, 0, 1.4),
  snow: s(0.1, 14, 0, 0.6, 0.7),
  sand: s(0.04, 10, 0, 0.1, 0.8),
};

/** Fine texture at a point, as [value around 0, height 0..1]. `p` repeats over that many units. */
export function texture(
  m: Material,
  x: number,
  y: number,
  seed: number,
  p = 0,
): readonly [number, number] {
  // cells in the repeat at this scale, when the texture must be seamless
  const per = (scale: number) => (p ? Math.max(1, Math.round(p * scale)) : 0);
  const at = (scale: number) => (p ? per(scale) / p : scale);
  const f = (scale: number, o: number, k = 0) => {
    const q = at(scale);
    return fbm(x * q, y * q, seed + k, o, per(scale));
  };
  switch (m) {
    case "fur": {
      const n = noise(x * 1.6, y * 0.35, seed);
      const b = f(0.12, 3, 5);
      return [(n - 0.5) * 0.16 + (b - 0.5) * 0.22, n];
    }
    case "cloth": {
      const q = at(1.1) * Math.PI * 2;
      const weave = (Math.sin(x * q) * Math.sin(y * q) + 1) / 2;
      const big = f(0.07, 3);
      // a game shows about four pixels a unit, where a strong weave turns into dots
      return [(weave - 0.5) * 0.025 + (big - 0.5) * 0.24, weave * 0.07 + big * 1.1];
    }
    case "leather": {
      const [d1, d2] = cells(x * at(0.45), y * at(0.45), seed, per(0.45));
      const edge = smooth(0, 0.18, d2 - d1);
      return [(edge - 0.8) * 0.12 + (f(0.06, 3) - 0.5) * 0.3, edge * 0.6];
    }
    case "metal": {
      const brush = noise(x * at(0.1), y * at(2.2), seed, 0);
      const smear = f(0.05, 4, 3);
      return [(brush - 0.5) * 0.05 + (smear - 0.5) * 0.24, brush * 0.12 + smear * 0.3];
    }
    case "wood":
    case "bark": {
      const k = m === "bark" ? 1.6 : 1;
      const warp = f(0.04, 3, 9) * 6;
      const ring = noise(x * 0.5 * k + warp, y * 0.035, seed);
      const fine = noise(x * 2.4 * k + warp * 2, y * 0.09, seed + 4);
      const v = ring * 0.65 + fine * 0.35;
      return [(v - 0.5) * 0.42 * k, smooth(0.3, 0.75, v)];
    }
    case "stone":
    case "plaster": {
      const k = m === "stone" ? 1 : 0.45;
      const n = f(0.11, 5);
      const pit = smooth(0.62, 0.8, f(0.5, 2, 7));
      return [((n - 0.5) * 0.5 - pit * 0.16) * k, n - pit * 0.35];
    }
    case "brick": {
      const rows = p ? Math.max(2, Math.round(p / 18) * 2) : 0;
      const bh = rows ? p / rows : 9;
      const cols = p ? Math.max(1, Math.round(p / 20)) : 0;
      const bw = cols ? p / cols : 20;
      const row = Math.floor(y / bh);
      const xx = x / bw + (row % 2 ? 0.5 : 0);
      const col = Math.floor(xx);
      const fx = (xx - col) * bw;
      const fy = y - row * bh;
      const rough = (noise(x * at(0.6), y * at(0.6), seed, per(0.6)) - 0.5) * 0.9;
      const gap = Math.min(fx, bw - fx, fy, bh - fy) + rough;
      const body = smooth(0.4, 1.4, gap);
      const wc = cols ? ((col % cols) + cols) % cols : col;
      const wr = rows ? ((row % rows) + rows) % rows : row;
      const own = noise(wc * 7.3 + 0.5, wr * 3.1 + 0.5, seed + 3);
      const n = f(0.25, 4);
      return [
        body > 0.5 ? (own - 0.5) * 0.36 + (n - 0.5) * 0.3 : -0.28 + (n - 0.5) * 0.2,
        body * 0.8 + n * 0.3,
      ];
    }
    case "leaf": {
      // clumps of small leaves, each catching the light its own way
      const n = f(0.14, 3);
      const [d1, d2] = cells(x * at(0.55), y * at(0.55), seed, per(0.55));
      const blade = smooth(0, 0.3, d2 - d1);
      return [(n - 0.5) * 0.4 + (blade - 0.65) * 0.22 + (0.4 - d1) * 0.2, n * 0.4 + blade * 0.5];
    }
    case "water": {
      const n = noise(x * at(0.09) + f(0.05, 2) * 2, y * at(0.34), seed);
      const n2 = noise(x * at(0.2), y * at(0.8), seed + 2);
      return [(n - 0.5) * 0.2, n * 0.7 + n2 * 0.3];
    }
    case "rust": {
      const n = f(0.12, 5);
      const flake = smooth(0.48, 0.6, f(0.3, 4, 8));
      return [(n - 0.5) * 0.6 - flake * 0.2, n + flake * 0.4];
    }
    case "bone": {
      const n = f(0.1, 4);
      const crack = smooth(0.04, 0, Math.abs(f(0.09, 3, 11) - 0.5));
      return [(n - 0.5) * 0.28 - crack * 0.18, n - crack * 0.5];
    }
    case "ice": {
      const [d1, d2] = cells(x * at(0.07), y * at(0.07), seed, per(0.07));
      const e = smooth(0.06, 0, d2 - d1);
      return [e * 0.2 + (f(0.09, 3) - 0.5) * 0.3, e * 0.5 + d1 * 0.4];
    }
    case "ground":
    case "sand": {
      const n = f(0.1, 4);
      const grit = noise(x * at(1.4), y * at(1.4), seed + 6, per(1.4));
      const k = m === "sand" ? 0.5 : 1;
      return [(n - 0.5) * 0.5 * k + (grit - 0.5) * 0.22 * k, n * 0.7 + grit * 0.4];
    }
    case "snow": {
      const n = f(0.07, 3);
      return [(n - 0.5) * 0.12, n];
    }
    case "skin": {
      const n = f(0.08, 3);
      const pore = noise(x * 1.7, y * 1.7, seed);
      return [(n - 0.5) * 0.18 + (pore - 0.5) * 0.04, pore * 0.3 + n * 0.3];
    }
    case "paper": {
      const n = f(0.6, 3);
      return [(n - 0.5) * 0.08, n];
    }
    case "glass":
      return [0, 0];
    default: {
      const n = f(0.09, 3);
      return [(n - 0.5) * 0.12, n * 0.5];
    }
  }
}
