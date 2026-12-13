/**
 * Small helpers for Sparkwing's vector art (looks.json): shapes in tiles with a dark outline,
 * shaded parts and a little sine wiggle per state. Play looks are drawn round their centre (0, 0),
 * since a shooter's things turn and are placed by their middle; HUD looks stand on their feet.
 */
export type Json = Record<string, unknown>;
export const OUT = "#2a1f3d";
const stroke = (color = OUT, width = 0.05) => ({ color, width });
const r3 = (v: number) => +v.toFixed(3);

export const ellipse = (
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string,
  line: string | null = OUT,
  w = 0.05,
): Json => ({
  t: "ellipse",
  x: r3(x),
  y: r3(y),
  rx: r3(rx),
  ry: r3(ry),
  fill,
  ...(line ? { stroke: stroke(line, w) } : {}),
});
export const circle = (
  x: number,
  y: number,
  r: number,
  fill: string,
  line: string | null = OUT,
  w = 0.05,
): Json => ({
  t: "circle",
  x: r3(x),
  y: r3(y),
  r: r3(r),
  fill,
  ...(line ? { stroke: stroke(line, w) } : {}),
});
export const rect = (
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  r = 0,
  line: string | null = OUT,
  lw = 0.05,
): Json => ({
  t: "rect",
  x: r3(x),
  y: r3(y),
  w: r3(w),
  h: r3(h),
  ...(r ? { r } : {}),
  fill,
  ...(line ? { stroke: stroke(line, lw) } : {}),
});
export const poly = (
  pts: number[],
  fill: string,
  line: string | null = OUT,
  closed = true,
  w = 0.05,
): Json => ({
  t: "poly",
  pts: pts.map(r3),
  closed,
  fill,
  ...(line ? { stroke: stroke(line, w) } : {}),
});
export const line = (pts: number[], color: string, width = 0.06): Json => ({
  t: "line",
  pts: pts.map(r3),
  color,
  width,
});
export const eye = (x: number, y: number, r: number): Json => ({ t: "eye", x, y, r });

/** A polygon mirrored across x = 0: give the right half's points from top to bottom. */
export const mirror = (half: number[]): number[] => {
  const pts = [...half];
  for (let i = half.length - 2; i >= 0; i -= 2) pts.push(-half[i]!, half[i + 1]!);
  return pts;
};
/** A star with `n` points. */
export const starPts = (
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  n = 5,
  rot = 0,
): number[] => {
  const pts: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? r0 : r1;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return pts;
};
/** A gear outline with `n` teeth. */
export const gearPts = (cx: number, cy: number, r0: number, r1: number, n = 8): number[] => {
  const pts: number[] = [];
  for (let i = 0; i < n * 4; i++) {
    const a = (i / (n * 4)) * Math.PI * 2;
    const r = i % 4 < 2 ? r1 : r0;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return pts;
};
/** A regular polygon, or a circle made of `n` points. */
export const ngon = (cx: number, cy: number, r: number, n: number, rot = 0): number[] => {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return pts;
};
/** Rivets in a row. */
export const rivets = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  n: number,
  fill: string,
): Json[] =>
  Array.from({ length: n }, (_, i) => {
    const f = n === 1 ? 0.5 : i / (n - 1);
    return circle(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, 0.035, fill, null);
  });

export type Wig = Partial<Record<"rot" | "x" | "y" | "sx" | "sy", [number, number]>> & {
  hold?: number;
};
export type Anim = Partial<Record<string, Wig>>;
export const part = (shapes: Json[], extra: Json = {}): Json => ({ shapes, ...extra });
/** Wiggle speeds are capped at 40 by the schema. */
const capFreq = (a: Anim): Anim => {
  const out: Anim = {};
  for (const [k, w] of Object.entries(a)) {
    if (!w) continue;
    const c: Wig = { ...w };
    for (const key of ["rot", "x", "y", "sx", "sy"] as const) {
      const v = c[key];
      if (v) c[key] = [v[0], Math.min(40, v[1])];
    }
    out[k] = c;
  }
  return out;
};
export const anim = (a: Anim): Json => capFreq(a);

/** A body that hovers: a gentle bob at rest, a shake when hit. */
export const HOVER: Anim = {
  idle: { y: [0.03, 3] },
  run: { y: [0.03, 6] },
  hurt: { rot: [0.2, 40] },
  hit: { rot: [0.12, 40] },
  attack: { sy: [0.05, 14] },
  special: { sy: [0.05, 8] },
  happy: { y: [0.08, 10] },
};
export const hover = (shapes: Json[], over: Anim = {}, extra: Json = {}): Json =>
  part(shapes, { anim: anim({ ...HOVER, ...over }), ...extra });
/** A spinning part (a propeller, a rotor, a gear): turns at `speed` (radians a second wobble). */
export const spin = (shapes: Json[], pivot: [number, number], speed = 30, z = 1): Json =>
  part(shapes, {
    pivot,
    z,
    anim: anim({
      idle: { rot: [3.1, speed] },
      run: { rot: [3.1, speed] },
      attack: { rot: [3.1, speed * 1.4] },
      hurt: { rot: [3.1, speed * 0.5] },
      hit: { rot: [3.1, speed] },
      special: { rot: [3.1, speed] },
      happy: { rot: [3.1, speed] },
    }),
  });
/** Wings that flutter by squashing across. */
export const flutter = (shapes: Json[], speed = 26, amp = 0.25, z = 0): Json =>
  part(shapes, {
    z,
    anim: anim({
      idle: { sx: [amp, speed] },
      run: { sx: [amp, speed * 1.2] },
      attack: { sx: [amp, speed] },
      hurt: { sx: [amp * 1.5, speed * 1.5] },
      hit: { sx: [amp, speed] },
      special: { sx: [amp, speed] },
      happy: { sx: [amp, speed] },
    }),
  });

/** Mixes two hex colours. */
export function mix(a: string, b: string, t: number): string {
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  const ch = (s: number) =>
    Math.round(((x >> s) & 255) + (((y >> s) & 255) - ((x >> s) & 255)) * t);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}
export const light = (c: string, t = 0.35) => mix(c, "#ffffff", t);
export const dark = (c: string, t = 0.3) => mix(c, "#000000", t);

/**
 * A shaded round body: an outline, a darker lower-right crescent (the sun is top-left) and a
 * highlight upper-left. Most machines are built from a few of these.
 */
export const ball = (x: number, y: number, rx: number, ry: number, fill: string): Json[] => [
  ellipse(x, y, rx, ry, fill),
  ellipse(x + rx * 0.12, y + ry * 0.14, rx * 0.86, ry * 0.84, dark(fill, 0.18), null),
  ellipse(x - rx * 0.06, y - ry * 0.06, rx * 0.8, ry * 0.78, fill, null),
  ellipse(x - rx * 0.32, y - ry * 0.36, rx * 0.34, ry * 0.26, light(fill, 0.45), null),
];
/** A shaded box: outline, a dark band on the right and bottom, a light band top-left. */
export const box = (x: number, y: number, w: number, h: number, fill: string, r = 0.08): Json[] => [
  rect(x, y, w, h, fill, r),
  rect(x + w * 0.62, y + 0.04, w * 0.34, h - 0.08, dark(fill, 0.16), Math.min(r, w * 0.15), null),
  rect(x + 0.05, y + h * 0.7, w - 0.1, h * 0.26, dark(fill, 0.12), Math.min(r, h * 0.12), null),
  rect(x + 0.08, y + 0.08, w * 0.45, h * 0.18, light(fill, 0.3), Math.min(r, 0.05), null),
];
