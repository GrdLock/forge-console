/**
 * The surface painters: each kind of surface (asphalt, grass, brick, fur...) is painted once as a
 * small, tileable grey-level image with a matching normal map baked from its brightness, the way
 * Dead Hours does it: grain, stains, cracks and a few shapes, then a Sobel filter. Colour comes
 * from the vertex tints, so the textures are near white and the game keeps its own colours. Pure
 * (plain arrays, a seeded generator, no engine or canvas), so it runs and is tested in Node, and
 * the same seed always paints the same pixels.
 */
import { brushOver } from "./brush.ts";
import { type Brush, SURFACE_KINDS, type SurfaceKind } from "./lib.ts";
import { clamp, rng as makeRng } from "./vec.ts";

type Rng = () => number;

export interface PaintedSurface {
  readonly kind: SurfaceKind;
  readonly size: number;
  /** RGBA bytes, `size` x `size`, tileable. */
  readonly color: Uint8Array;
  /** RGBA bytes of a tangent-space normal map, or null when bumps are not wanted. */
  readonly normal: Uint8Array | null;
}

/** The sizes a painter accepts (the look tiers pick one). */
export const TEXTURE_SIZES = [64, 128, 256, 512] as const;

/** How the world meets a kind: metres a tile covers, on the world and on a model's own scale. */
export interface KindSpec {
  readonly tile: number;
  readonly modelTile: number;
  /** Normal map strength (a Sobel gain). */
  readonly bump: number;
  /** How far the grain moves the brightness either way, around 0.9. */
  readonly amp: number;
}

export const KIND_SPECS: Readonly<Record<SurfaceKind, KindSpec>> = {
  asphalt: { tile: 7, modelTile: 1, bump: 2.4, amp: 0.9 },
  dirt: { tile: 6, modelTile: 1, bump: 2.6, amp: 0.9 },
  grass: { tile: 8, modelTile: 1.4, bump: 2.2, amp: 1.15 },
  sand: { tile: 7, modelTile: 1, bump: 1.6, amp: 0.7 },
  snow: { tile: 9, modelTile: 1.4, bump: 0.9, amp: 0.45 },
  rock: { tile: 6, modelTile: 1.2, bump: 3.2, amp: 1 },
  wood: { tile: 4, modelTile: 1.2, bump: 2.2, amp: 0.9 },
  brick: { tile: 4, modelTile: 1.6, bump: 3.2, amp: 0.9 },
  metal: { tile: 3, modelTile: 0.9, bump: 1.8, amp: 1 },
  painted: { tile: 3, modelTile: 1.2, bump: 1.1, amp: 0.9 },
  fabric: { tile: 2, modelTile: 0.6, bump: 2.2, amp: 1 },
  water: { tile: 10, modelTile: 2, bump: 0.8, amp: 0.6 },
  concrete: { tile: 5, modelTile: 1.2, bump: 1.8, amp: 0.8 },
  plaster: { tile: 2.5, modelTile: 1.2, bump: 1.6, amp: 0.8 },
  tiles: { tile: 2, modelTile: 0.8, bump: 2.6, amp: 0.8 },
  rust: { tile: 3, modelTile: 0.9, bump: 2.4, amp: 1.1 },
  cobble: { tile: 4, modelTile: 1.2, bump: 3.4, amp: 1 },
  gravel: { tile: 4, modelTile: 1, bump: 3, amp: 1 },
  bark: { tile: 2, modelTile: 0.8, bump: 3.4, amp: 1 },
  mud: { tile: 6, modelTile: 1, bump: 2, amp: 0.9 },
  leather: { tile: 2, modelTile: 0.6, bump: 1.6, amp: 0.8 },
  glass: { tile: 4, modelTile: 1.4, bump: 0.4, amp: 0.4 },
  parquet: { tile: 2, modelTile: 1, bump: 2, amp: 0.9 },
  wallpaper: { tile: 1.6, modelTile: 0.8, bump: 1.2, amp: 0.9 },
  marble: { tile: 1.6, modelTile: 1.2, bump: 0.8, amp: 0.8 },
  carpet: { tile: 2.4, modelTile: 0.8, bump: 1.6, amp: 0.9 },
  panelling: { tile: 2, modelTile: 1, bump: 2.6, amp: 0.9 },
  ceiling: { tile: 3, modelTile: 1.2, bump: 2, amp: 0.8 },
};

/** The id a mesh stores for a kind (0 is "none"). */
export const kindId = (k: SurfaceKind): number => SURFACE_KINDS.indexOf(k) + 1;
export const kindOfId = (id: number): SurfaceKind | null => SURFACE_KINDS[id - 1] ?? null;

// ---- tileable building blocks -------------------------------------------------------------------

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Value noise that repeats every `n` pixels, with `cx` x `cy` lattice cells (0 to 1). */
function noise(n: number, cx: number, cy: number, rng: Rng): Float32Array {
  const grid = new Float32Array(cx * cy);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();
  const out = new Float32Array(n * n);
  const sx = cx / n;
  const sy = cy / n;
  for (let y = 0; y < n; y++) {
    const fy = y * sy;
    const y0 = Math.floor(fy);
    const ty = smooth(fy - y0);
    const r0 = (y0 % cy) * cx;
    const r1 = ((y0 + 1) % cy) * cx;
    for (let x = 0; x < n; x++) {
      const fx = x * sx;
      const x0 = Math.floor(fx);
      const tx = smooth(fx - x0);
      const x1 = (x0 + 1) % cx;
      const a = grid[r0 + (x0 % cx)]!;
      const b = grid[r0 + x1]!;
      const c = grid[r1 + (x0 % cx)]!;
      const d = grid[r1 + x1]!;
      out[y * n + x] = a + (b - a) * tx + (c - a + (a - b - c + d) * tx) * ty;
    }
  }
  return out;
}

/** Layered noise (0 to about 1), each layer twice as fine and `gain` as strong. */
function fbm(n: number, cells: number, octaves: number, rng: Rng, gain = 0.5): Float32Array {
  const out = new Float32Array(n * n);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const layer = noise(n, cells << o, cells << o, rng);
    for (let i = 0; i < out.length; i++) out[i]! += layer[i]! * amp;
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i]! /= total;
  return out;
}

const wrap = (v: number, n: number): number => ((v % n) + n) % n;

/** Per-pixel grain, plus or minus `amount`. */
function grain(L: Float32Array, rng: Rng, amount: number): void {
  for (let i = 0; i < L.length; i++) L[i]! += (rng() - 0.5) * 2 * amount;
}

/** Soft round spots (stains, pebbles, chips) that wrap round the edges. */
function blobs(
  L: Float32Array,
  n: number,
  rng: Rng,
  count: number,
  rMin: number,
  rMax: number,
  amp: number,
  hard = 0.5,
): void {
  for (let b = 0; b < count; b++) {
    const cx = rng() * n;
    const cy = rng() * n;
    const r = rMin + rng() * (rMax - rMin);
    const a = (rng() < 0.5 ? -1 : 1) * amp * (0.5 + rng() * 0.5);
    const ri = Math.ceil(r);
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        const d = Math.hypot(dx, dy) / r;
        if (d >= 1) continue;
        const f = d < hard ? 1 : 1 - (d - hard) / (1 - hard);
        L[wrap(Math.floor(cy) + dy, n) * n + wrap(Math.floor(cx) + dx, n)]! += a * f;
      }
    }
  }
}

/** A wandering thin line (a crack, a scratch), wrapping round the edges. */
function crack(
  L: Float32Array,
  n: number,
  rng: Rng,
  length: number,
  amp: number,
  heading = rng() * Math.PI * 2,
  wander = 0.5,
): void {
  let x = rng() * n;
  let y = rng() * n;
  let h = heading;
  for (let i = 0; i < length; i++) {
    h += (rng() - 0.5) * wander;
    x += Math.cos(h);
    y += Math.sin(h);
    const xi = wrap(Math.floor(x), n);
    const yi = wrap(Math.floor(y), n);
    L[yi * n + xi]! += amp;
    L[yi * n + wrap(xi + 1, n)]! += amp * 0.4;
    L[wrap(yi + 1, n) * n + xi]! += amp * 0.4;
  }
}

/** Short strokes (blades, hairs). */
function strokes(
  L: Float32Array,
  n: number,
  rng: Rng,
  count: number,
  lenMin: number,
  lenMax: number,
  amp: number,
  tilt: number,
  heading: number,
): void {
  for (let s = 0; s < count; s++) {
    let x = rng() * n;
    let y = rng() * n;
    const len = lenMin + rng() * (lenMax - lenMin);
    const h = heading + (rng() - 0.5) * tilt;
    const a = (rng() < 0.5 ? -1 : 1) * amp * (0.4 + rng() * 0.6);
    for (let i = 0; i < len; i++) {
      L[wrap(Math.floor(y), n) * n + wrap(Math.floor(x), n)]! += a * (1 - i / len);
      x += Math.cos(h);
      y += Math.sin(h);
    }
  }
}

function addNoise(L: Float32Array, field: Float32Array, amp: number, centre = 0.5): void {
  for (let i = 0; i < L.length; i++) L[i]! += (field[i]! - centre) * amp;
}

// ---- the kinds ------------------------------------------------------------------------------------

type Painter = (n: number, rng: Rng) => Float32Array;
const base = (n: number): Float32Array => new Float32Array(n * n).fill(0.5);

const PAINTERS: Readonly<Record<SurfaceKind, Painter>> = {
  asphalt(n, rng) {
    const L = base(n);
    addNoise(L, fbm(n, 3, 3, rng), 0.55);
    grain(L, rng, 0.2);
    blobs(L, n, rng, Math.round(n * 1.2), 0.8, 1.8, 0.22, 0.7);
    blobs(L, n, rng, Math.round(n / 10), n / 14, n / 7, 0.09, 0.2);
    for (let i = 0; i < 4; i++) crack(L, n, rng, n * 0.7, -0.3, undefined, 0.6);
    return L;
  },
  dirt(n, rng) {
    const L = base(n);
    addNoise(L, fbm(n, 4, 3, rng), 0.7);
    grain(L, rng, 0.13);
    blobs(L, n, rng, Math.round(n * 0.5), 1.5, n / 28 + 2, 0.24, 0.55);
    blobs(L, n, rng, Math.round(n / 14), n / 18, n / 8, 0.1, 0.2);
    return L;
  },
  grass(n, rng) {
    const L = base(n);
    addNoise(L, fbm(n, 5, 3, rng), 0.5);
    grain(L, rng, 0.06);
    strokes(L, n, rng, n * 9, 3, Math.max(5, n / 24), 0.2, 0.7, -Math.PI / 2);
    blobs(L, n, rng, Math.round(n / 8), n / 20, n / 9, 0.1, 0.1);
    return L;
  },
  sand(n, rng) {
    const L = base(n);
    const warp = fbm(n, 3, 2, rng);
    const freq = Math.max(3, Math.round(n / 28));
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const w = warp[y * n + x]!;
        L[y * n + x]! +=
          Math.sin(((x * 2 + y) / n) * freq * Math.PI * 2 + w * 5) * 0.13 + (w - 0.5) * 0.25;
      }
    }
    grain(L, rng, 0.11);
    blobs(L, n, rng, Math.round(n / 3), 0.6, 1.4, 0.18, 0.8);
    return L;
  },
  snow(n, rng) {
    const L = base(n);
    L.fill(0.58);
    addNoise(L, fbm(n, 3, 3, rng), 0.28);
    blobs(L, n, rng, Math.round(n / 14), n / 16, n / 7, 0.06, 0.05);
    grain(L, rng, 0.04);
    for (let i = 0; i < n * 0.5; i++) L[Math.floor(rng() * L.length)]! = 1.1;
    return L;
  },
  rock(n, rng) {
    const L = base(n);
    const f = fbm(n, 4, 4, rng, 0.55);
    for (let i = 0; i < L.length; i++) L[i]! += (1 - Math.abs(f[i]! * 2 - 1) - 0.7) * 0.9;
    for (let y = 0; y < n; y++) {
      const band = Math.sin((y / n) * Math.PI * 2 * 6) * 0.05;
      for (let x = 0; x < n; x++) L[y * n + x]! += band;
    }
    grain(L, rng, 0.07);
    for (let i = 0; i < 7; i++) crack(L, n, rng, n * 0.55, -0.32, undefined, 0.9);
    blobs(L, n, rng, Math.round(n / 8), n / 30, n / 12, 0.12, 0.3);
    return L;
  },
  wood(n, rng) {
    const L = base(n);
    const planks = 4;
    const ph = n / planks;
    const streak = noise(n, 3, 40, rng);
    const fine = noise(n, 6, 96, rng);
    for (let p = 0; p < planks; p++) {
      const tone = (rng() - 0.5) * 0.2;
      const joint = Math.floor(rng() * n);
      for (let y = Math.floor(p * ph); y < Math.floor((p + 1) * ph); y++) {
        const edge = Math.min(y - p * ph, (p + 1) * ph - y);
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          let v = tone + (streak[i]! - 0.5) * 0.42 + (fine[i]! - 0.5) * 0.22;
          if (edge < 1.6) v -= 0.4;
          if (Math.abs(wrap(x - joint, n)) < 1.5) v -= 0.4;
          L[i]! += v;
        }
      }
    }
    grain(L, rng, 0.04);
    blobs(L, n, rng, 3, n / 40, n / 22, -0.25, 0.4);
    return L;
  },
  brick(n, rng) {
    const L = base(n);
    const rows = 8;
    const per = 4;
    const bh = n / rows;
    const bw = n / per;
    const mortar = Math.max(2, Math.round(n / 80));
    const fine = fbm(n, 6, 2, rng);
    for (let r = 0; r < rows; r++) {
      const off = r % 2 === 0 ? 0 : bw / 2;
      for (let b = 0; b <= per; b++) {
        const tone = (rng() - 0.5) * 0.26;
        const x0 = Math.floor(b * bw - off);
        for (let y = Math.floor(r * bh); y < Math.floor((r + 1) * bh); y++) {
          for (let x = x0; x < Math.floor(x0 + bw); x++) {
            const xx = wrap(x, n);
            const inY = y - r * bh;
            const inX = x - x0;
            const edge = inY < mortar || inX < mortar;
            L[y * n + xx]! = edge ? 0.16 : 0.5 + tone + (fine[y * n + xx]! - 0.5) * 0.3;
          }
        }
      }
    }
    grain(L, rng, 0.07);
    blobs(L, n, rng, Math.round(n / 10), 1.5, 4, 0.1, 0.4);
    return L;
  },
  metal(n, rng) {
    const L = base(n);
    const brushed = noise(n, 2, n >> 1, rng);
    addNoise(L, brushed, 0.34);
    addNoise(L, noise(n, 2, 3, rng), 0.3);
    grain(L, rng, 0.04);
    for (let i = 0; i < 16; i++) crack(L, n, rng, n * 0.25, (rng() < 0.5 ? -1 : 1) * 0.16, 0, 0.05);
    // plates: dark seams a third of a tile apart, and a rivet at every corner, so a bolted part
    // still reads as metal when it is a few pixels across
    const plate = Math.max(8, Math.floor(n / 3));
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = x % plate;
        const dy = y % plate;
        if (dx < 2 || dy < 2) L[y * n + x]! -= 0.3;
        else if (dx === 2 || dy === 2) L[y * n + x]! += 0.12;
        const rx = dx - 6;
        const ry = dy - 6;
        if (rx * rx + ry * ry < 5) L[y * n + x]! += 0.28;
      }
    }
    return L;
  },
  painted(n, rng) {
    const L = base(n);
    L.fill(0.6);
    addNoise(L, fbm(n, 3, 3, rng), 0.2);
    grain(L, rng, 0.07);
    blobs(L, n, rng, Math.round(n / 7), 0.9, 2.6, -0.28, 0.6);
    blobs(L, n, rng, 6, n / 22, n / 11, -0.08, 0.1);
    for (let i = 0; i < 5; i++) crack(L, n, rng, n * 0.2, -0.22, undefined, 0.4);
    // a broad sheen where the paint catches the light, and a few bigger chips
    addNoise(L, noise(n, 2, 2, rng), 0.42);
    blobs(L, n, rng, 7, n / 14, n / 7, -0.3, 0.5);
    return L;
  },
  fabric(n, rng) {
    const L = base(n);
    const weave = Math.max(8, Math.round(n / 14));
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const a = Math.sin((x / n) * weave * Math.PI * 2);
        const b = Math.sin((y / n) * weave * Math.PI * 2);
        L[y * n + x]! += (a * b > 0 ? 0.09 : -0.09) + (a + b) * 0.03;
      }
    }
    addNoise(L, fbm(n, 4, 3, rng), 0.25);
    grain(L, rng, 0.1);
    strokes(L, n, rng, n * 5, 3, 7, 0.16, 1.6, Math.PI / 3);
    // clumps of fur: broad light and dark patches and long tufts, readable from far away
    addNoise(L, noise(n, 5, 5, rng), 0.5);
    strokes(L, n, rng, n * 1.5, Math.round(n / 8), Math.round(n / 4), 0.22, 3.2, Math.PI / 2.4);
    return L;
  },
  // ---- session 13d: non-toy surfaces --------------------------------------------------------
  concrete(n, rng) {
    const L = base(n);
    addNoise(L, fbm(n, 4, 3, rng), 0.35);
    grain(L, rng, 0.1);
    // pour lines, pits, stains and a few cracks
    for (let y = 0; y < n; y++)
      if (y % Math.max(8, Math.round(n / 3)) < 1.5)
        for (let x = 0; x < n; x++) L[y * n + x]! -= 0.18;
    blobs(L, n, rng, Math.round(n * 0.8), 0.5, 1.2, -0.22, 0.8);
    blobs(L, n, rng, Math.round(n / 12), n / 14, n / 6, -0.12, 0.1);
    for (let i = 0; i < 5; i++) crack(L, n, rng, n * 0.6, -0.34, undefined, 0.7);
    return L;
  },
  plaster(n, rng) {
    const L = base(n);
    L.fill(0.62);
    addNoise(L, fbm(n, 5, 3, rng), 0.22);
    grain(L, rng, 0.05);
    // chips where the lath shows through: dark patches with horizontal slats
    const lath = Math.max(4, Math.round(n / 16));
    for (let c = 0; c < 4; c++) {
      const cx = rng() * n;
      const cy = rng() * n;
      const r = n / 14 + rng() * (n / 10);
      for (let dy = -Math.ceil(r); dy <= r; dy++)
        for (let dx = -Math.ceil(r); dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r * (0.7 + 0.3 * Math.sin(dx * 0.9 + dy * 1.3))) continue;
          const y = wrap(Math.floor(cy) + dy, n);
          L[y * n + wrap(Math.floor(cx) + dx, n)] = y % lath < lath / 2 ? 0.34 : 0.2;
        }
    }
    for (let i = 0; i < 3; i++) crack(L, n, rng, n * 0.3, -0.22, undefined, 0.8);
    return L;
  },
  tiles(n, rng) {
    const L = base(n);
    const per = 4;
    const t = n / per;
    const grout = Math.max(2, Math.round(n / 64));
    for (let ty = 0; ty < per; ty++)
      for (let tx = 0; tx < per; tx++) {
        const tone = (rng() - 0.5) * 0.12;
        for (let y = Math.floor(ty * t); y < Math.floor((ty + 1) * t); y++)
          for (let x = Math.floor(tx * t); x < Math.floor((tx + 1) * t); x++) {
            const edge = y - ty * t < grout || x - tx * t < grout;
            L[y * n + x] = edge ? 0.22 : 0.62 + tone;
          }
      }
    addNoise(L, fbm(n, 3, 2, rng), 0.12);
    grain(L, rng, 0.03);
    for (let i = 0; i < 4; i++) crack(L, n, rng, n * 0.18, -0.35, undefined, 0.5);
    return L;
  },
  rust(n, rng) {
    const L = base(n);
    addNoise(L, noise(n, 2, n >> 1, rng), 0.18);
    const flake = fbm(n, 6, 4, rng, 0.6);
    for (let i = 0; i < L.length; i++) {
      const f = flake[i]!;
      L[i]! += f > 0.55 ? -0.25 - (f - 0.55) * 0.8 : (f - 0.5) * 0.3;
    }
    grain(L, rng, 0.14);
    blobs(L, n, rng, Math.round(n * 0.6), 0.6, 1.6, 0.2, 0.7);
    return L;
  },
  cobble(n, rng) {
    const L = base(n);
    const cells = 6;
    const pts: [number, number][] = [];
    for (let i = 0; i < cells * cells; i++)
      pts.push([
        ((i % cells) + 0.2 + rng() * 0.6) * (n / cells),
        (Math.floor(i / cells) + 0.2 + rng() * 0.6) * (n / cells),
      ]);
    const tone = pts.map(() => (rng() - 0.5) * 0.2);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let d1 = 1e9;
        let d2 = 1e9;
        let k = 0;
        for (let i = 0; i < pts.length; i++) {
          const dx = Math.min(Math.abs(x - pts[i]![0]), n - Math.abs(x - pts[i]![0]));
          const dy = Math.min(Math.abs(y - pts[i]![1]), n - Math.abs(y - pts[i]![1]));
          const d = dx * dx + dy * dy;
          if (d < d1) {
            d2 = d1;
            d1 = d;
            k = i;
          } else if (d < d2) d2 = d;
        }
        const gap = Math.sqrt(d2) - Math.sqrt(d1);
        L[y * n + x] = gap < n / 60 + 1 ? 0.18 : 0.5 + tone[k]! + Math.min(0.15, gap / n);
      }
    grain(L, rng, 0.06);
    return L;
  },
  gravel(n, rng) {
    const L = base(n);
    L.fill(0.4);
    blobs(L, n, rng, Math.round(n * 2.2), 1, Math.max(2, n / 40), 0.28, 0.5);
    blobs(L, n, rng, Math.round(n * 0.6), Math.max(2, n / 50), Math.max(3, n / 26), 0.24, 0.6);
    grain(L, rng, 0.1);
    return L;
  },
  bark(n, rng) {
    const L = base(n);
    const ridges = noise(n, 14, 3, rng);
    const fine = fbm(n, 6, 3, rng);
    for (let i = 0; i < L.length; i++) {
      const r = ridges[i]!;
      L[i]! += (r > 0.5 ? 0.18 : -0.3) + (fine[i]! - 0.5) * 0.3;
    }
    for (let i = 0; i < 10; i++) crack(L, n, rng, n * 0.8, -0.3, Math.PI / 2, 0.2);
    grain(L, rng, 0.06);
    return L;
  },
  mud(n, rng) {
    const L = base(n);
    addNoise(L, fbm(n, 3, 4, rng), 0.6);
    // wet pools: smooth and darker
    const wet = fbm(n, 2, 2, rng);
    for (let i = 0; i < L.length; i++) if (wet[i]! > 0.6) L[i] = 0.32 + (L[i]! - 0.5) * 0.15;
    grain(L, rng, 0.08);
    strokes(L, n, rng, n, 4, n / 8, 0.12, 0.6, rng() * Math.PI);
    return L;
  },
  leather(n, rng) {
    const L = base(n);
    addNoise(L, fbm(n, 8, 2, rng), 0.25);
    for (let i = 0; i < 26; i++) crack(L, n, rng, n * 0.12, -0.12, undefined, 1.4);
    blobs(L, n, rng, 5, n / 12, n / 6, 0.1, 0.1);
    grain(L, rng, 0.04);
    return L;
  },
  glass(n, rng) {
    const L = base(n);
    L.fill(0.7);
    addNoise(L, noise(n, 2, 2, rng), 0.22);
    // a soft diagonal sheen and a few fine scratches
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        L[y * n + x]! += Math.max(0, Math.sin(((x + y) / n) * Math.PI * 2)) * 0.12;
    for (let i = 0; i < 4; i++) crack(L, n, rng, n * 0.3, 0.12, undefined, 0.1);
    return L;
  },
  parquet(n, rng) {
    // herringbone blocks, each with its own grain and tone, worn paler down a walking path
    const L = base(n);
    const bw = n / 8;
    const bl = bw * 4;
    const tones = Array.from({ length: 64 }, () => (rng() - 0.5) * 0.22);
    const grainF = fbm(n, 2, 3, rng);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        // a herringbone: rows of blocks at 45 degrees, alternating direction
        const u = (x + y) / Math.SQRT2;
        const v = (x - y + n) / Math.SQRT2;
        const row = Math.floor(v / bw);
        const along = row % 2 === 0 ? u : v;
        const across = row % 2 === 0 ? v : u;
        const blk = Math.floor((along + (row % 4) * bl * 0.5) / bl);
        const inA = (along + (row % 4) * bl * 0.5) % bl;
        const inB = across % bw;
        const seam = inA < 1.2 || inB < 1.2;
        const t = tones[(blk * 7 + row * 13) & 63]!;
        const streak = Math.sin(inB * 1.7 + t * 40) * 0.04;
        L[y * n + x] = seam ? 0.24 : 0.55 + t + streak + (grainF[y * n + x]! - 0.5) * 0.18;
      }
    grain(L, rng, 0.04);
    for (let i = 0; i < 10; i++) crack(L, n, rng, n * 0.2, -0.12, Math.PI / 4, 0.2);
    return L;
  },
  wallpaper(n, rng) {
    // a damask: a repeated flower in two tones, damp stains and peeling seams
    const L = base(n);
    const rep = n / 2;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = ((x % rep) / rep) * 2 - 1;
        const v = ((y % rep) / rep) * 2 - 1;
        const r = Math.hypot(u, v * 0.8);
        const a = Math.atan2(v, u);
        const petal = Math.cos(a * 4) * 0.25 + 0.55;
        const flower = r < petal ? 1 : 0;
        const stem = Math.abs(u) < 0.05 && Math.abs(v) > 0.6 ? 1 : 0;
        const ring = Math.abs(r - 0.78) < 0.04 ? 1 : 0;
        L[y * n + x] = 0.5 + (flower || stem || ring ? 0.14 : 0);
      }
    const damp = fbm(n, 3, 3, rng);
    for (let i = 0; i < L.length; i++) {
      const d = damp[i]!;
      if (d > 0.6) L[i]! -= (d - 0.6) * 1.1;
      if (Math.abs(d - 0.6) < 0.008) L[i]! -= 0.25;
    }
    // seams every half tile, some lifting
    for (let y = 0; y < n; y++)
      for (const sx of [0, Math.floor(n / 2)]) {
        L[y * n + sx]! -= 0.2;
        if (rng() < 0.3) L[y * n + wrap(sx + 1, n)]! += 0.12;
      }
    grain(L, rng, 0.03);
    return L;
  },
  marble(n, rng) {
    // pale stone with dark veins that wander, and a few chips
    const L = base(n);
    L.fill(0.64);
    const turb = fbm(n, 3, 4, rng, 0.55);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const t = turb[y * n + x]!;
        const vein = Math.abs(Math.sin(((x + y * 0.4) / n) * Math.PI * 4 + t * 9));
        L[y * n + x]! -= Math.pow(1 - vein, 10) * 0.45 + (t - 0.5) * 0.12;
      }
    blobs(L, n, rng, Math.round(n / 16), 0.8, 2.5, -0.25, 0.6);
    grain(L, rng, 0.015);
    // the joint between slabs
    for (let i = 0; i < n; i++) {
      L[i]! -= 0.25;
      L[i * n]! -= 0.25;
    }
    return L;
  },
  carpet(n, rng) {
    // a runner's border and a woven field, the pile flattened down the middle
    const L = base(n);
    const fibres = noise(n, 1, n, rng);
    addNoise(L, fibres, 0.25);
    const band = n / 8;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const bx = Math.min(x, n - 1 - x);
        const border =
          bx < band ? (bx < band * 0.25 || (bx > band * 0.5 && bx < band * 0.7) ? 0.18 : -0.06) : 0;
        const diamond =
          Math.abs((x % (n / 4)) - n / 8) + Math.abs((y % (n / 4)) - n / 8) < n / 12 ? 0.08 : 0;
        L[y * n + x]! += border + (bx >= band ? diamond : 0);
        if (bx > n * 0.3) L[y * n + x]! += 0.05;
      }
    blobs(L, n, rng, Math.round(n / 20), n / 30, n / 10, -0.15, 0.2);
    return L;
  },
  panelling(n, rng) {
    // dark raised panels in a frame of rails and stiles, with wood grain
    const L = base(n);
    const grainF = fbm(n, 2, 3, rng);
    const half = n / 2;
    const rail = n / 12;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const px = x % half;
        const py = y % n;
        const inPanel = px > rail && px < half - rail && py > rail && py < n - rail;
        const bevel =
          inPanel &&
          (px < rail * 1.6 || px > half - rail * 1.6 || py < rail * 1.6 || py > n - rail * 1.6);
        const g = Math.sin(y * 0.9 + grainF[y * n + x]! * 30) * 0.06;
        L[y * n + x] = (inPanel ? (bevel ? 0.38 : 0.52) : 0.58) + g;
        if (px === Math.floor(rail) || px === Math.floor(half - rail)) L[y * n + x]! -= 0.25;
      }
    grain(L, rng, 0.03);
    for (let i = 0; i < 6; i++) crack(L, n, rng, n * 0.15, -0.18, Math.PI / 2, 0.1);
    return L;
  },
  ceiling(n, rng) {
    // plaster coffers: a grid of sunken squares, cracked and water-stained
    const L = base(n);
    L.fill(0.6);
    addNoise(L, fbm(n, 4, 3, rng), 0.14);
    const cell = n / 2;
    const beam = n / 10;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const cx = x % cell;
        const cy = y % cell;
        const e = Math.min(cx, cy, cell - cx, cell - cy);
        L[y * n + x]! += e < beam ? 0.1 : e < beam * 1.4 ? -0.14 : -0.04;
      }
    for (let i = 0; i < 4; i++) crack(L, n, rng, n * 0.35, -0.2, undefined, 0.9);
    const stain = fbm(n, 2, 3, rng);
    for (let i = 0; i < L.length; i++) if (stain[i]! > 0.68) L[i]! -= (stain[i]! - 0.68) * 0.7;
    return L;
  },
  water(n, rng) {
    const L = base(n);
    const a = fbm(n, 4, 3, rng);
    const b = fbm(n, 5, 2, rng);
    for (let i = 0; i < L.length; i++) {
      const c = 1 - Math.abs(a[i]! * 2 - 1);
      const d = 1 - Math.abs(b[i]! * 2 - 1);
      L[i]! += c * c * 0.7 + d * d * 0.35 - 0.45;
    }
    grain(L, rng, 0.02);
    return L;
  },
};

/** Grime pooled low, scuffs and drip streaks, darkening a surface by `wear` (0 to 1). */
function wearOver(L: Float32Array, n: number, rng: Rng, wear: number): void {
  const grime = fbm(n, 3, 3, rng);
  for (let i = 0; i < L.length; i++) L[i]! -= Math.max(0, grime[i]! - 0.45) * 0.9 * wear;
  blobs(L, n, rng, Math.round(n * 0.3 * wear), 1, n / 30 + 1, -0.25 * wear, 0.4);
  for (let s = 0; s < Math.round(10 * wear); s++)
    crack(L, n, rng, n * 0.5, -0.12 * wear, Math.PI / 2, 0.1);
  for (let s = 0; s < Math.round(8 * wear); s++)
    crack(L, n, rng, n * 0.15, -0.2 * wear, undefined, 1.2);
}

/** A stable number for a string, to seed each kind's painter. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Paints one surface kind: a tileable near-white colour image and, when `bump` is true, a normal
 * map baked from its brightness. The same kind, size and seed always give the same pixels.
 */
export function paintSurface(
  kind: SurfaceKind,
  size: number,
  options: { seed?: number; bump?: boolean; grain?: number; wear?: number; brush?: Brush } = {},
): PaintedSurface {
  if (!(TEXTURE_SIZES as readonly number[]).includes(size))
    throw new Error(`texture size ${size} is not one of ${TEXTURE_SIZES.join(", ")}`);
  const spec = KIND_SPECS[kind];
  const rng = makeRng(hash(kind) ^ ((options.seed ?? 0) * 2654435761));
  const L = PAINTERS[kind](size, rng);
  // a world's wear (session 13d): grime, scuffs and streaks over any kind; 0 paints as before
  if (options.wear)
    wearOver(L, size, makeRng(hash(`wear:${kind}`) ^ (options.seed ?? 0)), options.wear);
  if (options.brush) return brushed(kind, size, L, options.brush, options.bump !== false);
  const strength = options.grain ?? 1;
  const color = new Uint8Array(size * size * 4);
  for (let i = 0; i < L.length; i++) {
    // around 0.9, so that a tint keeps its colour and the grain only darkens and lightens it
    const v = clamp(0.9 + (L[i]! - 0.5) * spec.amp * 0.62 * strength, 0.2, 1);
    const b = Math.round(v * 255);
    color[i * 4] = b;
    color[i * 4 + 1] = b;
    color[i * 4 + 2] = b;
    color[i * 4 + 3] = 255;
  }
  return {
    kind,
    size,
    color,
    normal: options.bump === false ? null : bake(L, size, spec.bump * strength),
  };
}

/** The surface in a world's own medium: every kind keeps its pattern, none keeps its photo look. */
function brushed(
  kind: SurfaceKind,
  size: number,
  from: Float32Array,
  brush: Brush,
  bump: boolean,
): PaintedSurface {
  const b = brushOver(from, size, brush, makeRng(hash(`${brush}:${kind}`)));
  const color = new Uint8Array(size * size * 4);
  for (let i = 0; i < from.length; i++) {
    const v = clamp(0.9 + (b.L[i]! - 0.5) * b.amp, 0.12, 1);
    const heat = (b.warm?.[i] ?? 0) * 0.045;
    color[i * 4] = Math.round(clamp(v * (1 + heat), 0, 1) * 255);
    color[i * 4 + 1] = Math.round(v * 255);
    color[i * 4 + 2] = Math.round(clamp(v * (1 - heat), 0, 1) * 255);
    color[i * 4 + 3] = 255;
  }
  return {
    kind,
    size,
    color,
    normal: bump ? bake(b.L, size, KIND_SPECS[kind].bump * b.bump) : null,
  };
}

/** A normal map from a brightness field by a wrapping Sobel filter. */
export function bake(L: Float32Array, n: number, strength: number): Uint8Array {
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    const ym = wrap(y - 1, n) * n;
    const y0 = y * n;
    const yp = wrap(y + 1, n) * n;
    for (let x = 0; x < n; x++) {
      const xm = wrap(x - 1, n);
      const xp = wrap(x + 1, n);
      const dx =
        L[ym + xp]! + 2 * L[y0 + xp]! + L[yp + xp]! - L[ym + xm]! - 2 * L[y0 + xm]! - L[yp + xm]!;
      const dy =
        L[yp + xm]! + 2 * L[yp + x]! + L[yp + xp]! - L[ym + xm]! - 2 * L[ym + x]! - L[ym + xp]!;
      let nx = -dx * strength * 0.25;
      let ny = -dy * strength * 0.25;
      const nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      const i = (y0 + x) * 4;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}
