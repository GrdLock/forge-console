/**
 * Wexley's texture painters. They run in headless Chromium (Canvas 2D), as Sparkwing's do: one
 * self-contained function is sent to the page, paints every job and returns PNGs as base64. Each
 * job paints a colour map and, from a height map painted beside it, a normal map. Seeded, tileable
 * where the material repeats, and the same every run on a software canvas (`--disable-gpu`).
 *
 * Nothing in here may refer to anything outside `paintAll`: the page only sees its source.
 */
import { chromium } from "playwright";

export interface PaintJob {
  id: string;
  kind: string;
  size: number;
  seed: number;
  /** Colours and amounts, by painter. */
  p?: Record<string, string | number>;
  /** Also bake a normal map (`<id>-n`). */
  normal?: boolean;
  /** PNG keeps alpha (wings, glass); everything else is a JPEG, a fifth of the size. */
  alpha?: boolean;
}

export type PaintResult = Record<string, string>;

/** The whole painting kit and every painter, in one function for `page.evaluate`. */
export function paintAll(jobs: PaintJob[]): PaintResult {
  // the few canvas calls the painters use, typed here (the repo's Node typecheck has no DOM)
  interface Pixels {
    data: Uint8ClampedArray;
  }
  interface Gradient {
    addColorStop(at: number, color: string): void;
  }
  interface Ctx {
    fillStyle: string | Gradient;
    strokeStyle: string;
    lineWidth: number;
    lineCap: string;
    globalAlpha: number;
    beginPath(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    stroke(): void;
    fillRect(x: number, y: number, w: number, h: number): void;
    save(): void;
    restore(): void;
    translate(x: number, y: number): void;
    rotate(a: number): void;
    createRadialGradient(
      x0: number,
      y0: number,
      r0: number,
      x1: number,
      y1: number,
      r1: number,
    ): Gradient;
    getImageData(x: number, y: number, w: number, h: number): Pixels;
    createImageData(w: number, h: number): Pixels;
    putImageData(img: Pixels, x: number, y: number): void;
  }
  interface Canvas {
    width: number;
    height: number;
    getContext(kind: "2d"): Ctx | null;
    toDataURL(type: string, quality?: number): string;
  }
  const document = (globalThis as unknown as { document: { createElement(tag: "canvas"): Canvas } })
    .document;
  const out: Record<string, string> = {};

  const rng = (seed: number) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const hex = (h: string): [number, number, number] => [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
  ];
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);
  const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

  /** Tileable value noise over a lattice of `period` cells. */
  const makeNoise = (seed: number, period: number) => {
    const r = rng(seed);
    const lat = new Float32Array(period * period);
    for (let k = 0; k < lat.length; k++) lat[k] = r();
    const sm = (t: number) => t * t * (3 - 2 * t);
    return (x: number, y: number) => {
      const fx = x * period,
        fy = y * period;
      const xi = Math.floor(fx),
        yi = Math.floor(fy);
      const tx = sm(fx - xi),
        ty = sm(fy - yi);
      const g = (i: number, j: number) =>
        lat[(((j % period) + period) % period) * period + (((i % period) + period) % period)]!;
      const a = g(xi, yi) + (g(xi + 1, yi) - g(xi, yi)) * tx;
      const b = g(xi, yi + 1) + (g(xi + 1, yi + 1) - g(xi, yi + 1)) * tx;
      return a + (b - a) * ty;
    };
  };
  /** Fractal noise, 0 to 1, tileable. */
  const makeFbm = (seed: number, base: number, oct = 4) => {
    const ns = Array.from({ length: oct }, (_, o) => makeNoise(seed + o * 101, base << o));
    return (x: number, y: number) => {
      let v = 0,
        amp = 0.5,
        tot = 0;
      for (const n of ns) {
        v += n(x, y) * amp;
        tot += amp;
        amp *= 0.5;
      }
      return v / tot;
    };
  };

  /** A colour map and a height map, painted pixel by pixel or with canvas strokes. */
  interface Layer {
    rgb: Float32Array;
    a: Float32Array;
    h: Float32Array;
    s: number;
  }
  const layer = (s: number, base: number[]): Layer => {
    const rgb = new Float32Array(s * s * 3);
    for (let k = 0; k < s * s; k++) rgb.set(base, k * 3);
    return { rgb, a: new Float32Array(s * s).fill(1), h: new Float32Array(s * s).fill(0.5), s };
  };
  const each = (L: Layer, fn: (u: number, v: number, k: number) => void) => {
    for (let y = 0; y < L.s; y++)
      for (let x = 0; x < L.s; x++) fn((x + 0.5) / L.s, (y + 0.5) / L.s, y * L.s + x);
  };
  const tintAt = (L: Layer, k: number, col: number[], t: number) => {
    for (let c = 0; c < 3; c++)
      L.rgb[k * 3 + c] = L.rgb[k * 3 + c]! + (col[c]! - L.rgb[k * 3 + c]!) * t;
  };
  const scaleAt = (L: Layer, k: number, f: number) => {
    for (let c = 0; c < 3; c++) L.rgb[k * 3 + c] = L.rgb[k * 3 + c]! * f;
  };
  /** Strokes drawn on a canvas, then read back as a mask (0 to 1) for colour and height. */
  const strokeMask = (s: number, draw: (c: Ctx) => void): Float32Array => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = s;
    const c = cv.getContext("2d")!;
    c.fillStyle = "#000";
    c.fillRect(0, 0, s, s);
    c.strokeStyle = c.fillStyle = "#fff";
    // draw three times shifted so strokes over an edge come back on the other side
    for (const ox of [-s, 0, s])
      for (const oy of [-s, 0, s]) {
        c.save();
        c.translate(ox, oy);
        draw(c);
        c.restore();
      }
    const d = c.getImageData(0, 0, s, s).data;
    const m = new Float32Array(s * s);
    for (let k = 0; k < m.length; k++) m[k] = d[k * 4]! / 255;
    return m;
  };
  const cracksMask = (s: number, r: () => number, n: number, w = 1, steps = 16, len = 0.03) =>
    strokeMask(s, (c) => {
      c.lineCap = "round";
      for (let i = 0; i < n; i++) {
        let x = r() * s,
          y = r() * s,
          a = r() * Math.PI * 2;
        c.lineWidth = w * (0.5 + r());
        c.globalAlpha = 0.5 + r() * 0.5;
        c.beginPath();
        c.moveTo(x, y);
        for (let k = 0; k < steps; k++) {
          a += (r() - 0.5) * 1.2;
          x += Math.cos(a) * s * len * (0.4 + r());
          y += Math.sin(a) * s * len * (0.4 + r());
          c.lineTo(x, y);
          if (r() < 0.12) {
            // a branch
            const bx = x,
              by = y;
            let ba = a + (r() - 0.5) * 2;
            c.moveTo(bx, by);
            let px = bx,
              py = by;
            for (let j = 0; j < 5; j++) {
              ba += r() - 0.5;
              px += Math.cos(ba) * s * len * 0.6;
              py += Math.sin(ba) * s * len * 0.6;
              c.lineTo(px, py);
            }
            c.moveTo(x, y);
          }
        }
        c.stroke();
      }
    });
  const blobsMask = (s: number, r: () => number, n: number, r0: number, r1: number) =>
    strokeMask(s, (c) => {
      for (let i = 0; i < n; i++) {
        const x = r() * s,
          y = r() * s,
          rad = (r0 + r() * (r1 - r0)) * s;
        const g = c.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, `rgba(255,255,255,${0.4 + r() * 0.6})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g;
        c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
    });

  // ---------- the painters ----------
  // Each paints `L` (colour, alpha, height) for a job.
  const P: Record<string, (L: Layer, j: PaintJob, r: () => number) => void> = {
    /** Wax figure skin: pale, mottled, pores, a fine craze and grime. */
    wax(L, j, r) {
      const base = hex(String(j.p?.color ?? "#d8c3a0"));
      const blush = hex(String(j.p?.blush ?? "#c99486"));
      const grime = hex("#5a4a36");
      const n1 = makeFbm(j.seed, 4),
        n2 = makeFbm(j.seed + 7, 16, 3),
        n3 = makeNoise(j.seed + 9, 128);
      const craze = cracksMask(L.s, r, 60, 0.7, 10, 0.02);
      const big = cracksMask(L.s, r, 4, 1.4, 22, 0.035);
      each(L, (u, v, k) => {
        const m = n1(u, v),
          d = n2(u, v);
        L.rgb.set(mix(base, blush, clamp((m - 0.5) * 2.2) * 0.45), k * 3);
        scaleAt(L, k, 0.88 + d * 0.22);
        const pore = n3(u, v) > 0.82 ? 1 : 0;
        if (pore) scaleAt(L, k, 0.86);
        tintAt(
          L,
          k,
          grime,
          clamp((makeFbmCache(u, v) - 0.55) * 2) * 0.5 + craze[k]! * 0.35 + big[k]! * 0.6,
        );
        L.h[k] = 0.5 + d * 0.15 - pore * 0.1 - craze[k]! * 0.18 - big[k]! * 0.35;
      });
      function makeFbmCache(u: number, v: number) {
        return n1(u * 2 + 0.3, v * 2 + 0.7);
      }
    },
    /** Heavy wool cloth: a twill weave, lint, dust and wear. */
    wool(L, j, r) {
      const base = hex(String(j.p?.color ?? "#2a2622"));
      const n = makeFbm(j.seed, 8),
        fine = makeNoise(j.seed + 3, 256);
      const dust = blobsMask(L.s, r, 20, 0.05, 0.22);
      const holes = Number(j.p?.holes ?? 0);
      const hm = holes ? blobsMask(L.s, r, holes, 0.008, 0.02) : null;
      each(L, (u, v, k) => {
        const tw = Math.sin((u + v) * L.s * 0.9) * 0.5 + 0.5; // diagonal twill
        const f = 0.78 + tw * 0.14 + (fine(u, v) - 0.5) * 0.2 + (n(u, v) - 0.5) * 0.3;
        L.rgb.set(base, k * 3);
        scaleAt(L, k, f);
        tintAt(L, k, [150, 140, 125], dust[k]! * 0.28);
        L.h[k] = 0.45 + tw * 0.2 + (fine(u, v) - 0.5) * 0.15;
        if (hm && hm[k]! > 0.55) {
          L.rgb.set([12, 10, 9], k * 3);
          L.h[k] = 0.1;
        }
      });
    },
    /** Brass: brushed, dented, dark tarnish and verdigris in the low places. */
    brass(L, j, r) {
      const base = hex(String(j.p?.color ?? "#9b7a3a"));
      const n = makeFbm(j.seed, 6),
        brush = makeNoise(j.seed + 2, 256);
      const dents = blobsMask(L.s, r, 26, 0.02, 0.07);
      const verd = makeFbm(j.seed + 5, 5);
      const vg = Number(j.p?.verdigris ?? 0.5);
      each(L, (u, v, k) => {
        const t = n(u, v);
        L.rgb.set(mix(base, [60, 42, 22], clamp((t - 0.45) * 2.5) * 0.7), k * 3);
        scaleAt(L, k, 0.9 + brush(u * 0.05, v) * 0.2);
        const vv = clamp((verd(u, v) - (0.62 - vg * 0.2)) * 5);
        tintAt(L, k, [70, 118, 96], vv * 0.8);
        L.h[k] = 0.5 - dents[k]! * 0.35 + vv * 0.12 + brush(u * 0.05, v) * 0.05;
      });
    },
    /** Iron or steel: dark, with rust spreading from spots. */
    iron(L, j, r) {
      const base = hex(String(j.p?.color ?? "#3b3a38"));
      const n = makeFbm(j.seed, 6);
      const rust = blobsMask(L.s, r, 30, 0.02, 0.1);
      const pits = makeNoise(j.seed + 4, 200);
      each(L, (u, v, k) => {
        L.rgb.set(base, k * 3);
        scaleAt(L, k, 0.8 + n(u, v) * 0.4);
        const rr = clamp(rust[k]! * 1.4 * (0.6 + n(u * 3, v * 3)));
        tintAt(L, k, [112, 58, 30], rr * Number(j.p?.rust ?? 0.7));
        L.h[k] = 0.5 + rr * 0.15 - (pits(u, v) > 0.85 ? 0.15 : 0);
      });
    },
    /** Old canvas (a diving suit, a dust sheet): a coarse weave, creases, stains and patches. */
    canvas(L, j, r) {
      const base = hex(String(j.p?.color ?? "#8c7a5c"));
      const n = makeFbm(j.seed, 6);
      const stains = blobsMask(L.s, r, 18, 0.04, 0.16);
      const creases = cracksMask(L.s, r, 14, 2.2, 8, 0.05);
      const patches = Number(j.p?.patches ?? 3);
      const pm = strokeMask(L.s, (c) => {
        for (let i = 0; i < patches; i++) {
          const w = (0.08 + r() * 0.1) * L.s,
            h = (0.06 + r() * 0.1) * L.s;
          c.save();
          c.translate(r() * L.s, r() * L.s);
          c.rotate((r() - 0.5) * 0.4);
          c.fillRect(-w / 2, -h / 2, w, h);
          c.restore();
        }
      });
      each(L, (u, v, k) => {
        const wx = Math.sin(u * L.s * 1.6) * 0.5 + 0.5,
          wy = Math.sin(v * L.s * 1.6) * 0.5 + 0.5;
        const weave = (wx + wy) / 2;
        L.rgb.set(base, k * 3);
        scaleAt(L, k, 0.8 + weave * 0.16 + (n(u, v) - 0.5) * 0.35);
        if (pm[k]! > 0.5) scaleAt(L, k, 0.78);
        tintAt(L, k, [58, 46, 32], stains[k]! * 0.45);
        scaleAt(L, k, 1 - creases[k]! * 0.3);
        L.h[k] = 0.45 + weave * 0.2 - creases[k]! * 0.3 + (pm[k]! > 0.5 ? 0.08 : 0);
      });
    },
    /** Varnished dark wood, its grain running along U. */
    wood(L, j, r) {
      const base = hex(String(j.p?.color ?? "#4a2e1c"));
      const n = makeFbm(j.seed, 4),
        grain = makeNoise(j.seed + 8, 64);
      const scratches = cracksMask(L.s, r, 25, 0.6, 4, 0.04);
      each(L, (u, v, k) => {
        const g = Math.sin((v * 40 + n(u, v) * 6 + grain(u * 0.1, v) * 2) * Math.PI);
        L.rgb.set(base, k * 3);
        scaleAt(L, k, 0.82 + g * 0.1 + (n(u * 2, v * 2) - 0.5) * 0.3);
        tintAt(L, k, [150, 120, 90], scratches[k]! * 0.25);
        L.h[k] = 0.5 + g * 0.06 - scratches[k]! * 0.2;
      });
    },
    /** Paint over wood, chipped to the grain beneath (the marionettes, the lodge's shutters). */
    chipped(L, j, r) {
      const paint = hex(String(j.p?.color ?? "#6d1f1f"));
      const wood = hex(String(j.p?.under ?? "#6b4a2c"));
      const n = makeFbm(j.seed, 6),
        chipN = makeFbm(j.seed + 3, 12, 3);
      const craze = cracksMask(L.s, r, 30, 0.8, 8, 0.025);
      const chip = Number(j.p?.chip ?? 0.35);
      each(L, (u, v, k) => {
        const c = chipN(u, v);
        const bare = c > 1 - chip * 0.6;
        const g = Math.sin((v * 30 + n(u, v) * 5) * Math.PI) * 0.5 + 0.5;
        if (bare) {
          L.rgb.set(wood, k * 3);
          scaleAt(L, k, 0.75 + g * 0.25);
        } else {
          L.rgb.set(paint, k * 3);
          scaleAt(L, k, 0.86 + (n(u, v) - 0.5) * 0.3);
          scaleAt(L, k, 1 - craze[k]! * 0.4);
        }
        tintAt(L, k, [40, 32, 24], clamp((n(u * 2, v * 2) - 0.6) * 2) * 0.4);
        L.h[k] = bare ? 0.35 : 0.55 - craze[k]! * 0.2;
      });
    },
    /** Porcelain glaze: white, a crazing net, grime in the cracks, one long break. */
    porcelain(L, j, r) {
      const base = hex(String(j.p?.color ?? "#e8e2d4"));
      const n = makeFbm(j.seed, 5);
      const craze = cracksMask(L.s, r, 140, 0.6, 6, 0.02);
      const big = cracksMask(L.s, r, Number(j.p?.breaks ?? 2), 1.8, 30, 0.03);
      each(L, (u, v, k) => {
        L.rgb.set(base, k * 3);
        scaleAt(L, k, 0.92 + n(u, v) * 0.1);
        tintAt(L, k, [80, 68, 52], craze[k]! * 0.45 + big[k]! * 0.85);
        tintAt(L, k, [150, 130, 100], clamp((n(u * 3, v * 3) - 0.6) * 2) * 0.3);
        L.h[k] = 0.6 - craze[k]! * 0.1 - big[k]! * 0.5;
      });
    },
    /** A glass eye on a sphere whose pole looks forward: V runs from the pupil out. */
    eye(L, j) {
      const iris = hex(String(j.p?.iris ?? "#5c6a58"));
      const n = makeNoise(j.seed, 64),
        veins = makeFbm(j.seed + 1, 10, 3);
      each(L, (u, v, k) => {
        const d = v; // 0 at the front pole
        if (d < 0.05) L.rgb.set([8, 7, 6], k * 3);
        else if (d < 0.14) {
          L.rgb.set(iris, k * 3);
          scaleAt(L, k, 0.6 + n(u * 4, d * 2) * 0.7);
          if (d > 0.125) scaleAt(L, k, 0.5);
        } else {
          L.rgb.set([214, 203, 176], k * 3);
          const vv = clamp((veins(u, d) - 0.62) * 6);
          tintAt(L, k, [150, 60, 50], vv * 0.5);
          scaleAt(L, k, 0.92 + n(u, d) * 0.08);
        }
        L.h[k] = 0.5;
      });
    },
    /** A moth's wing over a 0..1 square: dusty bands, an eye-spot, veins, frayed edges, holes. */
    wing(L, j, r) {
      const a = hex(String(j.p?.color ?? "#6a5440")),
        b = hex(String(j.p?.band ?? "#2e241b")),
        pale = hex(String(j.p?.pale ?? "#b5a07c"));
      const n = makeFbm(j.seed, 6),
        scale = makeNoise(j.seed + 3, 220);
      const fray = makeFbm(j.seed + 9, 14, 3);
      const holes = blobsMask(L.s, r, 7, 0.01, 0.03);
      const ex = Number(j.p?.eyeX ?? 0.6),
        ey = Number(j.p?.eyeY ?? 0.5);
      each(L, (u, v, k) => {
        // u from the body (0) to the tip (1)
        const band = Math.sin(u * 9 + n(u, v) * 3) * 0.5 + 0.5;
        L.rgb.set(mix(a, b, clamp((band - 0.55) * 3) * 0.8), k * 3);
        scaleAt(L, k, 0.85 + scale(u, v) * 0.25);
        const de = Math.hypot((u - ex) * 1.4, v - ey);
        if (de < 0.11) L.rgb.set(mix([20, 16, 12], pale, clamp((de - 0.04) * 20)), k * 3);
        if (de < 0.025) L.rgb.set(pale, k * 3);
        // veins fan out from the root
        const ang = Math.atan2(v - 0.5, u + 0.05);
        const vein = Math.abs(Math.sin(ang * 9)) < 0.06 ? 1 : 0;
        if (vein) scaleAt(L, k, 0.7);
        tintAt(L, k, [120, 110, 95], clamp((n(u * 2, v * 2) - 0.6) * 2) * 0.4);
        // frayed edge near the outline (the mesh cuts the shape; this frays inside it)
        const edge = Math.min(u, 1 - u, v, 1 - v);
        L.a[k] = edge < 0.06 && fray(u, v) > 0.5 + edge * 4 ? 0 : 1;
        if (holes[k]! > 0.5) L.a[k] = 0;
        L.h[k] = 0.5 + vein * 0.1 + (scale(u, v) - 0.5) * 0.1;
      });
    },
    /** Fur (the moth's body): strands along V. */
    fur(L, j, r) {
      const base = hex(String(j.p?.color ?? "#5b4a38"));
      const m = strokeMask(L.s, (c) => {
        c.lineWidth = 1;
        for (let i = 0; i < 2200; i++) {
          const x = r() * L.s,
            y = r() * L.s;
          c.globalAlpha = 0.2 + r() * 0.6;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + (r() - 0.5) * 4, y + 6 + r() * 10);
          c.stroke();
        }
      });
      each(L, (_u, _v, k) => {
        L.rgb.set(base, k * 3);
        scaleAt(L, k, 0.55 + m[k]! * 0.6);
        L.h[k] = 0.4 + m[k]! * 0.3;
      });
    },
    /** Velvet: soft, deep, worn to the pile in places. */
    velvet(L, j, r) {
      const base = hex(String(j.p?.color ?? "#4a1018"));
      const n = makeFbm(j.seed, 6);
      const worn = blobsMask(L.s, r, 12, 0.05, 0.18);
      each(L, (u, v, k) => {
        L.rgb.set(base, k * 3);
        scaleAt(L, k, 0.75 + n(u, v) * 0.4 + worn[k]! * 0.25);
        L.h[k] = 0.5 + (n(u * 4, v * 4) - 0.5) * 0.1;
      });
    },
    /** Dark rubber or leather, cracked with age. */
    rubber(L, j, r) {
      const base = hex(String(j.p?.color ?? "#2b221c"));
      const n = makeFbm(j.seed, 6);
      const cr = cracksMask(L.s, r, 50, 0.8, 7, 0.02);
      each(L, (u, v, k) => {
        L.rgb.set(base, k * 3);
        scaleAt(L, k, 0.8 + n(u, v) * 0.4);
        tintAt(L, k, [110, 100, 85], cr[k]! * 0.3);
        L.h[k] = 0.55 - cr[k]! * 0.3;
      });
    },
    /** Glass with a faint grime and finger smears (cases, helmet ports). */
    glass(L, j, r) {
      const base = hex(String(j.p?.color ?? "#c8d4d0"));
      const smears = blobsMask(L.s, r, 10, 0.03, 0.1);
      const n = makeFbm(j.seed, 6);
      each(L, (u, v, k) => {
        L.rgb.set(base, k * 3);
        tintAt(L, k, [90, 85, 70], smears[k]! * 0.4 + clamp(n(u, v) - 0.55) * 0.5);
        L.a[k] = 0.18 + smears[k]! * 0.25 + clamp(n(u, v) - 0.6);
        L.h[k] = 0.5;
      });
    },
    /** A plain colour with grain and grime, for small parts. */
    grime(L, j, r) {
      const base = hex(String(j.p?.color ?? "#777777"));
      const n = makeFbm(j.seed, 6);
      const st = blobsMask(L.s, r, 12, 0.04, 0.14);
      each(L, (u, v, k) => {
        L.rgb.set(base, k * 3);
        scaleAt(L, k, 0.82 + n(u, v) * 0.35);
        tintAt(L, k, [40, 34, 28], st[k]! * 0.4);
        L.h[k] = 0.5 + (n(u * 3, v * 3) - 0.5) * 0.2;
      });
    },
  };

  const toImage = (s: number, png: boolean, fill: (d: Uint8ClampedArray) => void): string => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = s;
    const c = cv.getContext("2d")!;
    const img = c.createImageData(s, s);
    fill(img.data);
    c.putImageData(img, 0, 0);
    const url = png ? cv.toDataURL("image/png") : cv.toDataURL("image/jpeg", 0.88);
    return url.slice(url.indexOf(",") + 1);
  };

  for (const j of jobs) {
    const painter = P[j.kind];
    if (!painter) throw new Error(`no painter "${j.kind}"`);
    const L = layer(j.size, [128, 128, 128]);
    painter(L, j, rng(j.seed));
    out[j.id] = toImage(j.size, !!j.alpha, (d) => {
      for (let k = 0; k < j.size * j.size; k++) {
        d[k * 4] = L.rgb[k * 3]!;
        d[k * 4 + 1] = L.rgb[k * 3 + 1]!;
        d[k * 4 + 2] = L.rgb[k * 3 + 2]!;
        d[k * 4 + 3] = L.a[k]! * 255;
      }
    });
    if (j.normal) {
      const s = j.size,
        str = 2.5;
      out[`${j.id}-n`] = toImage(s, false, (d) => {
        for (let y = 0; y < s; y++)
          for (let x = 0; x < s; x++) {
            const h = (xx: number, yy: number) => L.h[((yy + s) % s) * s + ((xx + s) % s)]!;
            const dx = (h(x + 1, y) - h(x - 1, y)) * str,
              dy = (h(x, y + 1) - h(x, y - 1)) * str;
            const l = Math.hypot(dx, dy, 1);
            const k = (y * s + x) * 4;
            d[k] = (-dx / l) * 127 + 128;
            d[k + 1] = (dy / l) * 127 + 128;
            d[k + 2] = (1 / l) * 127 + 128;
            d[k + 3] = 255;
          }
      });
    }
  }
  return out;
}

/** Paints every job in headless Chromium and returns image bytes (PNG or JPEG) by id. */
export async function paint(jobs: PaintJob[]): Promise<Record<string, Uint8Array>> {
  const browser = await chromium.launch({ args: ["--disable-gpu", "--disable-lcd-text"] });
  try {
    const page = await browser.newPage();
    const res = await page.evaluate(paintAll, jobs);
    const out: Record<string, Uint8Array> = {};
    for (const [id, b64] of Object.entries(res))
      out[id] = new Uint8Array(Buffer.from(b64, "base64"));
    return out;
  } finally {
    await browser.close();
  }
}
