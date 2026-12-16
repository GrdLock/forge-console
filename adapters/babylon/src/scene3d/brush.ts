/**
 * What a world is drawn with (session 15): a surface's grey picture made over as a cel, a
 * painting, an ink drawing or pixels, so the road and the walls belong to the same picture as
 * the sculpted things on them. Pure and tileable like the painters it follows; without a brush a
 * surface stays exactly as it was painted.
 */
import type { Brush } from "./lib.ts";
import { clamp } from "./vec.ts";

const wrap = (v: number, n: number): number => ((v % n) + n) % n;

export interface Brushed {
  /** Brightness round 0.5, as the painters make it. */
  readonly L: Float32Array;
  /** How much of the kind's own contrast and bumps is left. */
  readonly amp: number;
  readonly bump: number;
  /** A slight colour per pixel, -1 (cool) to 1 (warm). */
  readonly warm?: Float32Array;
}

function blur(L: Float32Array, n: number, r: number): Float32Array {
  let from = L;
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [1, 0],
    [0, 1],
  ] as const) {
    const to = new Float32Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let s = 0;
        for (let k = -r; k <= r; k++) s += from[wrap(y + dy * k, n) * n + wrap(x + dx * k, n)]!;
        to[y * n + x] = s / (2 * r + 1);
      }
    from = to;
  }
  return from;
}

/** The same contrast for every kind: its mean to 0.5 and its spread to `spread`. */
function level(L: Float32Array, spread: number): Float32Array {
  let m = 0;
  for (const v of L) m += v;
  m /= L.length;
  let s = 0;
  for (const v of L) s += (v - m) ** 2;
  s = Math.sqrt(s / L.length) || 1;
  return L.map((v) => clamp(0.5 + ((v - m) / s) * spread, 0, 1));
}

/** Flat steps with a soft edge, so they don't crawl when seen from far off. */
function steps(L: Float32Array, at: readonly number[], to: readonly number[]): Float32Array {
  return L.map((v) => {
    let out = to[0]!;
    at.forEach((a, i) => {
      const k = clamp((v - a) / 0.05 + 0.5, 0, 1);
      out += (to[i + 1]! - out) * k;
    });
    return out;
  });
}

/** Strokes of one tone each, taken from what lies under them, laid over one another. */
function daubs(
  under: Float32Array,
  n: number,
  rng: () => number,
  size: number,
  wild: number,
): { L: Float32Array; warm: Float32Array } {
  const L = under.slice();
  const warm = new Float32Array(n * n);
  const count = Math.round((n * n) / (size * size * 0.55));
  for (let s = 0; s < count; s++) {
    const cx = rng() * n;
    const cy = rng() * n;
    const at = under[Math.floor(cy) * n + Math.floor(cx)]!;
    const tone = at + (rng() - 0.5) * wild;
    const heat = (rng() - 0.5) * 2;
    const turn = -0.5 + (rng() - 0.5) * 1.1;
    const [c, si] = [Math.cos(turn), Math.sin(turn)];
    const long = size * (0.9 + rng() * 0.9);
    const wide = size * (0.28 + rng() * 0.2);
    const hairs = 4 + Math.floor(rng() * 3);
    const phase = rng() * 6;
    const r = Math.ceil(long);
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++) {
        const u = (x * c + y * si) / long;
        const v = (y * c - x * si) / wide;
        if (Math.abs(v) > 1 || Math.abs(u) > 1 - v * v * 0.3) continue;
        const i = wrap(Math.floor(cy) + y, n) * n + wrap(Math.floor(cx) + x, n);
        // the paint runs out along the stroke, hair by hair
        const dry = u > 0.4 + 0.5 * Math.sin(v * hairs + phase) ? 0.35 : 0.88;
        L[i] = L[i]! + (tone + Math.sin(v * hairs * 2 + phase) * 0.035 - L[i]!) * dry;
        warm[i] = warm[i]! + (heat - warm[i]!) * dry;
      }
  }
  return { L, warm };
}

export function brushOver(L: Float32Array, n: number, brush: Brush, rng: () => number): Brushed {
  const at = n / 256;
  const r = (px: number) => Math.max(1, Math.round(px * at));
  switch (brush) {
    case "cel":
      return {
        L: steps(level(blur(L, n, r(3)), 0.2), [0.24, 0.6], [0.2, 0.5, 0.64]),
        amp: 0.7,
        bump: 0,
      };
    case "lowpoly":
    case "flat":
      return { L: level(blur(L, n, r(8)), 0.12), amp: 0.25, bump: 0 };
    case "papercut": {
      const soft = steps(level(blur(L, n, r(5)), 0.2), [0.42], [0.36, 0.56]);
      return { L: soft.map((v) => v + (rng() - 0.5) * 0.08), amp: 0.7, bump: 0.12 };
    }
    case "gouache":
    case "oil": {
      const o = daubs(level(blur(L, n, r(2)), 0.2), n, rng, 17 * at, 0.2);
      return { ...o, amp: 0.62, bump: brush === "oil" ? 0.45 : 0.16 };
    }
    case "watercolour": {
      const wash = level(blur(L, n, r(7)), 0.17);
      // pigment gathers where a wash stops
      const edge = blur(wash, n, r(4));
      return {
        L: wash.map(
          (v, i) => 0.58 + (v - 0.5) * 0.8 - Math.abs(v - edge[i]!) * 1.8 + (rng() - 0.5) * 0.07,
        ),
        amp: 0.9,
        bump: 0,
      };
    }
    case "ink":
    case "pencil": {
      const tone = level(blur(L, n, r(6)), 0.19);
      const soft = brush === "pencil";
      const gap = Math.max(4, Math.round(11 * at));
      // a whole number of lines across the tile, so it still joins up
      const turns = Math.round(n / gap);
      return {
        L: tone.map((v, i) => {
          const x = i % n;
          const y = Math.floor(i / n);
          const bend = Math.sin((y / n) * Math.PI * 4) * 0.12;
          const a = Math.abs(((((x + y) / n + bend) * turns) % 1) - 0.5) * 2;
          const b = Math.abs(((((x - y) / n + bend + 2) * turns) % 1) - 0.5) * 2;
          const line = (w: number, d: number) => clamp((w - d) * 3, 0, 1);
          const dark = Math.max(
            line(clamp((0.5 - v) * 1.6, 0, 0.42), a),
            line(clamp((0.26 - v) * 1.6, 0, 0.3), b),
          );
          return 0.62 - dark * (soft ? 0.3 : 0.6) + (soft ? (rng() - 0.5) * 0.1 : 0);
        }),
        amp: 1.15,
        bump: 0,
      };
    }
    case "pixel": {
      const cell = Math.max(2, Math.round(n / 32));
      const tone = level(L, 0.17);
      const out = new Float32Array(n * n);
      for (let y = 0; y < n; y += cell)
        for (let x = 0; x < n; x += cell) {
          let s = 0;
          for (let j = 0; j < cell; j++)
            for (let i = 0; i < cell; i++) s += tone[(y + j) * n + x + i]!;
          const v = 0.5 + (s / (cell * cell) - 0.5) * 1.7;
          const q = Math.round(clamp(v, 0, 1) * 4) / 4;
          for (let j = 0; j < cell; j++)
            for (let i = 0; i < cell; i++) out[(y + j) * n + x + i] = q;
        }
      return { L: out, amp: 0.7, bump: 0 };
    }
    case "neon":
      return { L: level(blur(L, n, r(4)), 0.14), amp: 0.45, bump: 0.1 };
  }
}
