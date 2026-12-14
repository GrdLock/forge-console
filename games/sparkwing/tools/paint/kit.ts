/**
 * Sparkwing's painting kit (session 13d): plain canvas 2D, run in headless Chromium by `run.ts`.
 * Seeded noise (tileable when asked), colour helpers, soft bevels and inner shadows, panel lines
 * and rivets, grime and chipped paint, camouflage masks, and a supersampled canvas that paints at
 * three times the size and shrinks with good filtering. Every random number is seeded, so the
 * same code paints the same pixels.
 */

export type Ctx = CanvasRenderingContext2D;
export type RGB = [number, number, number];

export interface Surface {
  readonly c: HTMLCanvasElement;
  readonly g: Ctx;
  readonly w: number;
  readonly h: number;
}

export function surface(w: number, h: number): Surface {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const g = c.getContext("2d", { willReadFrequently: false })!;
  g.imageSmoothingQuality = "high";
  return { c, g, w: c.width, h: c.height };
}

/** Shrinks a canvas by halving steps (sharp but not aliased), to exactly w by h. */
export function shrink(src: HTMLCanvasElement, w: number, h: number): Surface {
  let cur = src;
  while (cur.width / 2 >= w * 1.01 && cur.height / 2 >= h * 1.01) {
    const half = surface(cur.width / 2, cur.height / 2);
    half.g.drawImage(cur, 0, 0, half.w, half.h);
    cur = half.c;
  }
  const out = surface(w, h);
  out.g.drawImage(cur, 0, 0, w, h);
  return out;
}

// ---- random and noise ----------------------------------------------------------------------

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x: number, y: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise in 0..1; with a period it repeats every `period` units both ways. */
export function noise(x: number, y: number, seed: number, period = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const w = (v: number) => (period ? ((v % period) + period) % period : v);
  const a = hash3(w(xi), w(yi), seed);
  const b = hash3(w(xi + 1), w(yi), seed);
  const c = hash3(w(xi), w(yi + 1), seed);
  const d = hash3(w(xi + 1), w(yi + 1), seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Fractal noise: `oct` octaves from `scale` units a cell; tileable over `period` cells. */
export function fbm(x: number, y: number, seed: number, oct = 4, period = 0): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise(x * f, y * f, seed + i * 17, period ? period * f : 0);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** Cellular (Worley) distance in cells: nearest feature point, tileable over `period` cells. */
export function cells(x: number, y: number, seed: number, period = 0): [number, number, number] {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i;
      const cy = yi + j;
      const wx = period ? ((cx % period) + period) % period : cx;
      const wy = period ? ((cy % period) + period) % period : cy;
      const px = cx + hash3(wx, wy, seed);
      const py = cy + hash3(wx, wy, seed + 1);
      const d = Math.hypot(px - x, py - y);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = hash3(wx, wy, seed + 2);
      } else if (d < d2) d2 = d;
    }
  return [d1, d2, id];
}

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---- colour --------------------------------------------------------------------------------

export function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function hex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("")}`;
}
export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
export const mix = (a: string, b: string, t: number) => hex(mixRgb(rgb(a), rgb(b), t));
export const shade = (c: string, t: number) =>
  t > 0 ? mix(c, "#ffffff", t) : mix(c, "#000000", -t);
export const rgba = (c: string, a: number) => {
  const [r, g, b] = rgb(c);
  return `rgba(${r},${g},${b},${a})`;
};

/** A colour ramp: stops of [position 0..1, hex]. */
export function ramp(stops: [number, string][]): (t: number) => RGB {
  const s = stops.map(([p, c]) => [p, rgb(c)] as const);
  return (t) => {
    t = clamp(t);
    for (let i = 1; i < s.length; i++)
      if (t <= s[i]![0]) {
        const [p0, c0] = s[i - 1]!;
        const [p1, c1] = s[i]!;
        return mixRgb(c0, c1, (t - p0) / (p1 - p0 || 1));
      }
    return [...s[s.length - 1]![1]] as RGB;
  };
}

/** Fills a surface pixel by pixel. */
export function pixels(
  s: Surface,
  fn: (x: number, y: number) => [number, number, number, number?],
): void {
  const img = s.g.createImageData(s.w, s.h);
  const d = img.data;
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      const [r, g, b, a] = fn(x, y);
      const i = (y * s.w + x) * 4;
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = a ?? 255;
    }
  s.g.putImageData(img, 0, 0);
}

// ---- shapes and shading --------------------------------------------------------------------

export type Pt = readonly [number, number];

/** A smooth closed path through points (Catmull-Rom as cubic Béziers). */
export function smoothPath(g: Ctx, pts: readonly Pt[], closed = true, tension = 0.5): void {
  const n = pts.length;
  const at = (i: number) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  g.moveTo(pts[0]![0], pts[0]![1]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const k = tension / 3;
    g.bezierCurveTo(
      p1[0] + (p2[0] - p0[0]) * k,
      p1[1] + (p2[1] - p0[1]) * k,
      p2[0] - (p3[0] - p1[0]) * k,
      p2[1] - (p3[1] - p1[1]) * k,
      p2[0],
      p2[1],
    );
  }
  if (closed) g.closePath();
}

export function polyPath(g: Ctx, pts: readonly Pt[]): void {
  g.moveTo(pts[0]![0], pts[0]![1]);
  for (const [x, y] of pts.slice(1)) g.lineTo(x, y);
  g.closePath();
}

/** Runs `draw` clipped to `path`. */
export function within(g: Ctx, path: (g: Ctx) => void, draw: () => void): void {
  g.save();
  g.beginPath();
  path(g);
  g.clip();
  draw();
  g.restore();
}

/**
 * The soft light of a solid thing: inside its outline, a dark blurred rim on the shadow side and
 * a light one on the sun side (the sun is top-left of the screen), `size` px wide.
 */
export function bevel(
  g: Ctx,
  path: (g: Ctx) => void,
  size: number,
  dark = 0.45,
  light = 0.3,
  sun: Pt = [-0.7, -0.7],
): void {
  within(g, path, () => {
    g.save();
    g.filter = `blur(${Math.max(0.5, size * 0.45)}px)`;
    g.lineWidth = size * 2;
    g.translate(-sun[0] * size * 0.5, -sun[1] * size * 0.5);
    g.beginPath();
    path(g);
    g.strokeStyle = `rgba(10,12,16,${dark})`;
    g.stroke();
    g.restore();
    g.save();
    g.filter = `blur(${Math.max(0.5, size * 0.4)}px)`;
    g.lineWidth = size * 1.2;
    g.translate(sun[0] * size * 0.9, sun[1] * size * 0.9);
    g.beginPath();
    path(g);
    g.strokeStyle = `rgba(255,255,250,${light})`;
    g.stroke();
    g.restore();
  });
}

/** A drop shadow of a shape cast onto what is under it (down and to the right). */
export function castShadow(
  g: Ctx,
  path: (g: Ctx) => void,
  dx: number,
  dy: number,
  blur: number,
  alpha = 0.4,
): void {
  g.save();
  g.filter = `blur(${blur}px)`;
  g.translate(dx, dy);
  g.beginPath();
  path(g);
  g.fillStyle = `rgba(8,10,14,${alpha})`;
  g.fill();
  g.restore();
}

/** An engraved line: dark, with a faint light line beside it. */
export function engrave(
  g: Ctx,
  draw: (g: Ctx) => void,
  w: number,
  dark = 0.35,
  light = 0.12,
): void {
  g.save();
  g.lineCap = "round";
  g.lineWidth = w;
  g.strokeStyle = `rgba(14,16,20,${dark})`;
  g.beginPath();
  draw(g);
  g.stroke();
  g.translate(w * 0.8, w * 0.8);
  g.strokeStyle = `rgba(255,255,255,${light})`;
  g.beginPath();
  draw(g);
  g.stroke();
  g.restore();
}

/** Rivets along a line. */
export function rivets(g: Ctx, a: Pt, b: Pt, every: number, r: number, alpha = 0.28): void {
  const n = Math.max(1, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / every));
  for (let i = 0; i <= n; i++) {
    const x = lerp(a[0], b[0], i / n);
    const y = lerp(a[1], b[1], i / n);
    g.fillStyle = `rgba(10,12,16,${alpha})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = `rgba(255,255,255,${alpha * 0.6})`;
    g.beginPath();
    g.arc(x - r * 0.4, y - r * 0.4, r * 0.5, 0, Math.PI * 2);
    g.fill();
  }
}

/** A noise-made mask surface, w by h, alpha from `fn` (0..1). */
export function mask(w: number, h: number, fn: (x: number, y: number) => number): Surface {
  const s = surface(w, h);
  pixels(s, (x, y) => [255, 255, 255, Math.round(clamp(fn(x, y)) * 255)]);
  return s;
}

/** Paints `color` through a mask over what is drawn (keeps its alpha). */
export function paintThrough(
  g: Ctx,
  m: Surface,
  color: string,
  alpha = 1,
  op: GlobalCompositeOperation = "source-atop",
): void {
  const tmp = surface(m.w, m.h);
  tmp.g.drawImage(m.c, 0, 0);
  tmp.g.globalCompositeOperation = "source-in";
  tmp.g.fillStyle = color;
  tmp.g.fillRect(0, 0, m.w, m.h);
  g.save();
  g.globalAlpha = alpha;
  g.globalCompositeOperation = op;
  g.drawImage(tmp.c, 0, 0);
  g.restore();
}

/** Grime: dark noise, multiplied over what is drawn. */
export function grime(s: Surface, seed: number, amount: number, scale = 18): void {
  const m = mask(
    s.w,
    s.h,
    (x, y) => smooth(0.45, 0.85, fbm(x / scale, y / scale, seed, 4)) * amount,
  );
  paintThrough(s.g, m, "#1c1a16", 1, "source-atop");
}

/** Fine grain over everything drawn (light and dark specks). */
export function grain(s: Surface, seed: number, amount: number): void {
  const img = s.g.getImageData(0, 0, s.w, s.h);
  const d = img.data;
  const r = rng(seed);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const v = (r() - 0.5) * 2 * amount * 255;
    d[i] = clamp(d[i]! + v, 0, 255);
    d[i + 1] = clamp(d[i + 1]! + v, 0, 255);
    d[i + 2] = clamp(d[i + 2]! + v, 0, 255);
  }
  s.g.putImageData(img, 0, 0);
}

/** Small light chips of bare metal, denser where `near` says (0..1). */
export function chips(
  s: Surface,
  seed: number,
  count: number,
  near: (x: number, y: number) => number,
  size: number,
): void {
  const r = rng(seed);
  s.g.save();
  s.g.globalCompositeOperation = "source-atop";
  for (let i = 0; i < count; i++) {
    const x = r() * s.w;
    const y = r() * s.h;
    if (r() > near(x, y)) continue;
    s.g.fillStyle = `rgba(200,198,188,${0.35 + r() * 0.35})`;
    s.g.beginPath();
    s.g.ellipse(x, y, size * (0.4 + r()), size * (0.3 + r() * 0.6), r() * 3, 0, Math.PI * 2);
    s.g.fill();
  }
  s.g.restore();
}

/** The sun on a finished sprite: lighter top-left, darker bottom-right, kept to its alpha. */
export function sunlight(s: Surface, strength = 0.22): void {
  const grad = s.g.createLinearGradient(0, 0, s.w, s.h);
  grad.addColorStop(0, `rgba(255,250,235,${strength})`);
  grad.addColorStop(0.5, "rgba(255,255,255,0)");
  grad.addColorStop(1, `rgba(0,0,10,${strength * 1.2})`);
  s.g.save();
  s.g.globalCompositeOperation = "source-atop";
  s.g.fillStyle = grad;
  s.g.fillRect(0, 0, s.w, s.h);
  s.g.restore();
}

/** A faint dark edge round a finished sprite, so it reads on any ground. */
export function edgeLine(s: Surface, alpha = 0.5, blur = 1.2): Surface {
  const out = surface(s.w, s.h);
  out.g.save();
  out.g.shadowColor = `rgba(8,10,14,${alpha})`;
  out.g.shadowBlur = blur;
  out.g.drawImage(s.c, 0, 0);
  out.g.restore();
  out.g.drawImage(s.c, 0, 0);
  return out;
}

/** A sheet of frames: draws each frame into its cell, left to right then top to bottom. */
export function sheet(fw: number, fh: number, frames: Surface[], cols = frames.length): Surface {
  const rows = Math.ceil(frames.length / cols);
  const s = surface(fw * cols, fh * rows);
  frames.forEach((f, i) => {
    const x = (i % cols) * fw + (fw - f.w) / 2;
    const y = Math.floor(i / cols) * fh + (fh - f.h) / 2;
    s.g.drawImage(f.c, Math.round(x), Math.round(y));
  });
  return s;
}

/** Rotates a surface by a multiple of 90 degrees (1 = a quarter turn clockwise). */
export function turn(s: Surface, quarters: number): Surface {
  const q = ((quarters % 4) + 4) % 4;
  const out = q % 2 ? surface(s.h, s.w) : surface(s.w, s.h);
  out.g.translate(out.w / 2, out.h / 2);
  out.g.rotate((q * Math.PI) / 2);
  out.g.drawImage(s.c, -s.w / 2, -s.h / 2);
  return out;
}
