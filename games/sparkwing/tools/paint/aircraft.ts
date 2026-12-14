/**
 * Plan-view aircraft, as a recognition chart shows them (session 13d): every type is invented.
 * A plane is a spec (fuselage profile, wing and tailplane planforms, nacelles, canopy, props,
 * paint scheme, markings) painted at four times its size: base paint, camouflage, engraved panel
 * lines and rivets, control surfaces, cylindrical shading, glazing, exhaust stains, grime, chipped
 * paint and the sun, then shrunk. Frames: the plane, the plane damaged, and three propeller frames.
 */
import {
  type Ctx,
  type Pt,
  type Surface,
  bevel,
  chips,
  clamp,
  edgeLine,
  engrave,
  fbm,
  grain,
  grime,
  lerp,
  mask,
  paintThrough,
  rgba,
  rivets,
  rng,
  shade,
  sheet,
  shrink,
  smooth,
  smoothPath,
  sunlight,
  surface,
  within,
} from "./kit.ts";

/** Output pixels per spec unit (painted twice native size, so it stays sharp when zoomed). */
export const OUT = 2;
/** Paint pixels per spec unit (a plane's `zoom` shrinks it in its frame). */
let S = 4 * OUT;
/** Painting a plane that faces down the screen (the Armada): the light stays top-left. */
let FLIP = false;
/** Which way a cast shadow goes in the painting frame. */
const sd = () => (FLIP ? -1 : 1);

export interface Wing {
  /** y of the root's leading edge (negative is forward). */
  readonly at: number;
  readonly root: number;
  readonly tip: number;
  /** Half span. */
  readonly span: number;
  /** How far aft the tip's leading edge is of the root's. */
  readonly sweep: number;
  /** 0 square tips to 1 fully round. */
  readonly round?: number;
}

export interface Scheme {
  readonly top: string;
  readonly camo?: readonly string[];
  readonly camoScale?: number;
  readonly metal?: boolean;
  readonly spinner: string;
  /** A band round the rear fuselage. */
  readonly band?: string;
  readonly wear?: number;
}

export interface PlaneSpec {
  readonly id: string;
  /** The frame, square, in px. */
  readonly size: number;
  /** Fuselage half widths from the nose back: [y, half width]. */
  readonly fus: readonly Pt[];
  readonly wing: Wing;
  readonly tail: Wing;
  readonly noseProp?: number;
  readonly blades?: number;
  /** Wing engines: x, front y, length, half width. */
  readonly engines?: readonly [number, number, number, number][];
  readonly canopy?: readonly [number, number, number];
  readonly glassNose?: number;
  readonly turrets?: readonly [number, number, number][];
  readonly floats?: readonly [number, number, number, number][];
  readonly radar?: boolean;
  readonly scheme: Scheme;
  readonly marks: "halcyra" | "armada" | "ace";
  readonly seed: number;
  /** Drawn smaller in its frame (spec units times this). */
  readonly zoom?: number;
  /** Nose down the screen (the Armada flies at the player). */
  readonly down?: boolean;
}

// ---- outlines -----------------------------------------------------------------------------

function halfWidth(spec: PlaneSpec, y: number): number {
  const f = spec.fus;
  if (y <= f[0]![0] || y >= f[f.length - 1]![0]) return 0;
  for (let i = 1; i < f.length; i++)
    if (y <= f[i]![0]) {
      const [y0, w0] = f[i - 1]!;
      const [y1, w1] = f[i]!;
      const t = (y - y0) / (y1 - y0);
      return lerp(w0, w1, t * t * (3 - 2 * t));
    }
  return 0;
}

function fusPath(spec: PlaneSpec): (g: Ctx) => void {
  const f = spec.fus;
  const left: Pt[] = f.map(([y, w]) => [-w, y]);
  const right: Pt[] = [...f].reverse().map(([y, w]) => [w, y]);
  const pts = [...left, ...right].map(([x, y]) => [x * S, y * S] as Pt);
  return (g) => smoothPath(g, pts, true, 0.55);
}

/** Both halves of a wing as one outline (through the fuselage), tips rounded. */
function wingPts(w: Wing, side?: -1 | 1): Pt[] {
  const r = w.round ?? 0.6;
  const half = (s: number): Pt[] => {
    const le = w.at + w.sweep;
    const te = le + w.tip;
    const rx = w.tip * 0.5 * r;
    const pts: Pt[] = [];
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / n;
      const cy = (le + te) / 2;
      pts.push([s * (w.span - rx + Math.cos(a) * rx), cy + Math.sin(a) * (w.tip / 2)]);
    }
    return pts;
  };
  if (side) {
    const tip = half(side);
    return [[0, w.at], ...(side > 0 ? tip : [...tip].reverse()), [0, w.at + w.root]];
  }
  const right = half(1);
  const left = half(-1).reverse();
  return [[0, w.at], ...right, [0, w.at + w.root], ...left];
}
const pathOf = (pts: readonly Pt[]) => (g: Ctx) => {
  g.moveTo(pts[0]![0] * S, pts[0]![1] * S);
  for (const [x, y] of pts.slice(1)) g.lineTo(x * S, y * S);
  g.closePath();
};

/** The leading and trailing edge at a span station (0 root .. 1 tip), for panel lines. */
function chordAt(w: Wing, t: number): [number, number] {
  const le = w.at + w.sweep * t;
  return [le, le + lerp(w.root, w.tip, t)];
}

// ---- paint ---------------------------------------------------------------------------------

function camoMask(spec: PlaneSpec, n: number, layer: number): Surface {
  const sz = spec.size * S;
  const sc = (spec.scheme.camoScale ?? 14) * S;
  return mask(sz, sz, (x, y) => {
    const v = fbm(x / sc, y / sc, spec.seed * 13 + layer * 101, 3);
    const lo = 0.5 + (layer - (n - 1) / 2) * 0.09;
    return smooth(lo, lo + 0.015, v);
  });
}

function wingSurface(g: Ctx, spec: PlaneSpec, w: Wing, base: string, big: boolean): void {
  const path = pathOf(wingPts(w));
  g.beginPath();
  path(g);
  g.fillStyle = base;
  g.fill();
  within(g, path, () => {
    // a lit leading edge and a darker trailing edge
    for (const side of [-1, 1] as const) {
      const [le0, te0] = chordAt(w, 0);
      const grad = g.createLinearGradient(0, le0 * S, 0, te0 * S + w.sweep * S);
      grad.addColorStop(0, "rgba(255,255,245,0.16)");
      grad.addColorStop(0.18, "rgba(255,255,255,0)");
      grad.addColorStop(0.8, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.16)");
      g.fillStyle = grad;
      g.beginPath();
      pathOf(wingPts(w, side))(g);
      g.fill();
    }
  });
  void big;
}

function wingLines(g: Ctx, spec: PlaneSpec, w: Wing, big: boolean): void {
  const lw = (big ? 0.55 : 0.4) * S;
  within(g, pathOf(wingPts(w)), () => {
    for (const s of [-1, 1]) {
      const at = (t: number, f: number): Pt => {
        const [le, te] = chordAt(w, t);
        return [s * w.span * t * S, lerp(le, te, f) * S];
      };
      // spars
      for (const f of [0.22, 0.68])
        engrave(
          g,
          (gg) => {
            const a = at(0.12, f);
            const b = at(0.96, f);
            gg.moveTo(a[0], a[1]);
            gg.lineTo(b[0], b[1]);
          },
          lw,
          0.28,
          0.08,
        );
      // ribs
      for (let t = 0.2; t < 0.95; t += big ? 0.08 : 0.16)
        engrave(
          g,
          (gg) => {
            const a = at(t, 0.02);
            const b = at(t, 0.98);
            gg.moveTo(a[0], a[1]);
            gg.lineTo(b[0], b[1]);
          },
          lw * 0.7,
          0.14,
          0.05,
        );
      // aileron and flap
      const surf = (t0: number, t1: number, depth: number) =>
        engrave(
          g,
          (gg) => {
            const a = at(t0, 1);
            const b = at(t0, 1 - depth);
            const c = at(t1, 1 - depth);
            const d = at(t1, 1);
            gg.moveTo(a[0], a[1]);
            gg.lineTo(b[0], b[1]);
            gg.lineTo(c[0], c[1]);
            gg.lineTo(d[0], d[1]);
          },
          lw,
          0.42,
          0.12,
        );
      surf(0.56, 0.93, 0.27);
      surf(0.16, 0.52, 0.22);
      if (big) {
        rivets(g, at(0.14, 0.22), at(0.94, 0.22), 2.2 * S, 0.22 * S, 0.22);
        rivets(g, at(0.14, 0.68), at(0.94, 0.68), 2.2 * S, 0.22 * S, 0.22);
      }
    }
  });
}

function nacelle(
  g: Ctx,
  spec: PlaneSpec,
  [x, y, len, hw]: readonly [number, number, number, number],
  base: string,
): void {
  const pts: Pt[] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const wv = hw * (t < 0.2 ? 0.7 + 1.5 * t : t > 0.6 ? 1 - ((t - 0.6) / 0.4) ** 2 * 0.75 : 1);
    pts.push([(x - wv) * S, (y + len * t) * S]);
  }
  for (let i = n; i >= 0; i--) {
    const t = i / n;
    const wv = hw * (t < 0.2 ? 0.7 + 1.5 * t : t > 0.6 ? 1 - ((t - 0.6) / 0.4) ** 2 * 0.75 : 1);
    pts.push([(x + wv) * S, (y + len * t) * S]);
  }
  const path = (gg: Ctx) => smoothPath(gg, pts, true, 0.4);
  g.save();
  g.filter = `blur(${S}px)`;
  g.translate(sd() * S * 1.2, sd() * S * 1.6);
  g.beginPath();
  path(g);
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.fill();
  g.restore();
  g.beginPath();
  path(g);
  g.fillStyle = base;
  g.fill();
  cylinder(g, path, y * S, (y + len) * S, () => [x * S, hw * S]);
  within(g, path, () => {
    // the cowling ring and an exhaust stain
    engrave(
      g,
      (gg) => {
        gg.moveTo((x - hw) * S, (y + len * 0.32) * S);
        gg.lineTo((x + hw) * S, (y + len * 0.32) * S);
      },
      0.5 * S,
      0.4,
      0.1,
    );
    const grad = g.createLinearGradient(0, (y + len * 0.3) * S, 0, (y + len) * S);
    grad.addColorStop(0, "rgba(20,18,16,0.55)");
    grad.addColorStop(1, "rgba(20,18,16,0)");
    g.fillStyle = grad;
    g.fillRect((x - hw * 0.35) * S, (y + len * 0.3) * S, hw * 0.7 * S, len * 0.7 * S);
    g.fillStyle = "rgba(20,22,26,0.7)";
    g.beginPath();
    g.ellipse(x * S, (y + 0.6) * S, hw * 0.55 * S, 0.7 * S, 0, 0, Math.PI * 2);
    g.fill();
  });
}

/** Row by row, the light on a cylinder whose axis runs down the page. */
function cylinder(
  g: Ctx,
  path: (g: Ctx) => void,
  y0: number,
  y1: number,
  at: (y: number) => [number, number],
  k = 1,
): void {
  within(g, path, () => {
    for (let y = Math.floor(y0); y < y1; y++) {
      const [cx, hw] = at(y);
      if (hw <= 0.5) continue;
      const grad = FLIP
        ? g.createLinearGradient(cx + hw, 0, cx - hw, 0)
        : g.createLinearGradient(cx - hw, 0, cx + hw, 0);
      grad.addColorStop(0, `rgba(8,10,14,${0.5 * k})`);
      grad.addColorStop(0.18, `rgba(8,10,14,${0.1 * k})`);
      grad.addColorStop(0.36, `rgba(255,252,240,${0.22 * k})`);
      grad.addColorStop(0.5, "rgba(255,255,255,0)");
      grad.addColorStop(0.78, `rgba(8,10,14,${0.16 * k})`);
      grad.addColorStop(1, `rgba(8,10,14,${0.55 * k})`);
      g.fillStyle = grad;
      g.fillRect(cx - hw, y, hw * 2, 1);
    }
  });
}

function glass(g: Ctx, cx: number, cy: number, rx: number, ry: number, frames: number): void {
  const path = (gg: Ctx) => {
    gg.ellipse(cx * S, cy * S, rx * S, ry * S, 0, 0, Math.PI * 2);
  };
  g.beginPath();
  path(g);
  const grad = g.createLinearGradient((cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S);
  grad.addColorStop(0, "#9fb3be");
  grad.addColorStop(0.35, "#4d6070");
  grad.addColorStop(1, "#1c252e");
  g.fillStyle = grad;
  g.fill();
  within(g, path, () => {
    // the sky in the glass, and the frame
    g.fillStyle = "rgba(235,245,250,0.55)";
    g.beginPath();
    g.ellipse(
      (cx - rx * 0.35) * S,
      (cy - ry * 0.3) * S,
      rx * 0.28 * S,
      ry * 0.5 * S,
      -0.3,
      0,
      Math.PI * 2,
    );
    g.fill();
    g.strokeStyle = "rgba(30,34,38,0.85)";
    g.lineWidth = 0.45 * S;
    g.beginPath();
    g.moveTo(cx * S, (cy - ry) * S);
    g.lineTo(cx * S, (cy + ry) * S);
    for (let i = 1; i <= frames; i++) {
      const yy = cy - ry + (2 * ry * i) / (frames + 1);
      g.moveTo((cx - rx) * S, yy * S);
      g.lineTo((cx + rx) * S, yy * S);
    }
    g.stroke();
  });
  g.strokeStyle = "rgba(20,22,26,0.7)";
  g.lineWidth = 0.5 * S;
  g.beginPath();
  path(g);
  g.stroke();
}

function swiftBadge(g: Ctx, x: number, y: number, r: number): void {
  // Halcyra: a pale swift on a dark-blue disc with a thin pale ring
  g.save();
  g.translate(x * S, y * S);
  g.scale(r * S, r * S);
  if (FLIP) g.rotate(Math.PI);
  g.fillStyle = "#d8d6c6";
  g.beginPath();
  g.arc(0, 0, 1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#22324f";
  g.beginPath();
  g.arc(0, 0, 0.86, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#e2e0d2";
  g.beginPath();
  // swept crescent wings, a small head and a forked tail
  g.moveTo(0, -0.5);
  g.quadraticCurveTo(0.3, -0.22, 0.74, 0.1);
  g.quadraticCurveTo(0.36, -0.02, 0.12, 0.1);
  g.lineTo(0.26, 0.62);
  g.lineTo(0, 0.3);
  g.lineTo(-0.26, 0.62);
  g.lineTo(-0.12, 0.1);
  g.quadraticCurveTo(-0.36, -0.02, -0.74, 0.1);
  g.quadraticCurveTo(-0.3, -0.22, 0, -0.5);
  g.fill();
  g.restore();
}

function anchorBadge(g: Ctx, x: number, y: number, r: number, plate = "#4a525a"): void {
  // the Armada: a plain white anchor and bar on a slate plate
  g.save();
  g.translate(x * S, y * S);
  g.scale(r * S, r * S);
  if (FLIP) g.rotate(Math.PI);
  g.fillStyle = plate;
  g.fillRect(-1.1, -0.9, 2.2, 1.8);
  g.strokeStyle = "#ecebe4";
  g.lineWidth = 0.2;
  g.lineCap = "butt";
  g.beginPath();
  g.moveTo(0, -0.62);
  g.lineTo(0, 0.5);
  g.moveTo(-0.32, -0.38);
  g.lineTo(0.32, -0.38);
  g.moveTo(-0.5, 0.18);
  g.quadraticCurveTo(-0.42, 0.62, 0, 0.62);
  g.quadraticCurveTo(0.42, 0.62, 0.5, 0.18);
  g.stroke();
  g.fillStyle = "#ecebe4";
  g.fillRect(0.62, -0.62, 0.22, 1.24);
  g.restore();
}

function markings(g: Ctx, spec: PlaneSpec): void {
  const w = spec.wing;
  const t = 0.68;
  const [le, te] = chordAt(w, t);
  const r = Math.min((te - le) * 0.3, w.span * 0.13);
  for (const s of [-1, 1]) {
    const x = s * w.span * t;
    const y = (le + te) / 2;
    if (spec.marks === "halcyra") swiftBadge(g, x, y, r);
    else if (spec.marks === "armada") anchorBadge(g, x, y, r * 0.85);
    else anchorBadge(g, x, y, r * 0.85, "#6e1f1f");
  }
}

function band(g: Ctx, spec: PlaneSpec, color: string): void {
  const f = spec.fus;
  const yTail = f[f.length - 1]![0];
  const y0 = lerp(spec.wing.at + spec.wing.root, yTail, 0.55);
  within(g, fusPath(spec), () => {
    g.fillStyle = color;
    g.fillRect(-40 * S, y0 * S, 80 * S, Math.max(2.5, (yTail - y0) * 0.16) * S);
  });
}

export interface Painted {
  readonly body: Surface;
  readonly hurt: Surface;
  readonly props: Surface[];
}

/** One plane: its body, a damaged body, and three propeller frames (all `size` square). */
export function paintPlane(spec: PlaneSpec): Painted {
  S = 4 * OUT * (spec.zoom ?? 1);
  const sz = spec.size * 4 * OUT;
  const out = spec.size * OUT;
  const big = spec.size >= 120;
  const base = spec.scheme.top;
  const s = surface(sz, sz);
  const g = s.g;
  FLIP = spec.down === true;
  g.translate(sz / 2, sz / 2);
  if (FLIP) g.rotate(Math.PI);

  // floats sit under the wing
  for (const [x, y, len, hw] of spec.floats ?? []) {
    const path = (gg: Ctx) => {
      gg.beginPath();
      gg.ellipse(x * S, (y + len / 2) * S, hw * S, (len / 2) * S, 0, 0, Math.PI * 2);
    };
    g.save();
    g.filter = `blur(${S}px)`;
    g.translate(sd() * 1.5 * S, sd() * 2 * S);
    path(g);
    g.fillStyle = "rgba(0,0,0,0.3)";
    g.fill();
    g.restore();
    path(g);
    g.fillStyle = shade(base, -0.05);
    g.fill();
    cylinder(
      g,
      (gg) => gg.ellipse(x * S, (y + len / 2) * S, hw * S, (len / 2) * S, 0, 0, Math.PI * 2),
      y * S,
      (y + len) * S,
      (yy) => {
        const t = (yy / S - y) / len;
        return [x * S, hw * S * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2))];
      },
    );
  }

  // tailplane and wing, under the fuselage
  const tailPath = pathOf(wingPts(spec.tail));
  const wingPath = pathOf(wingPts(spec.wing));
  for (const [w, path] of [
    [spec.tail, tailPath],
    [spec.wing, wingPath],
  ] as const) {
    g.save();
    g.filter = `blur(${S * 0.8}px)`;
    g.translate(sd() * S, sd() * S * 1.3);
    g.beginPath();
    path(g);
    g.fillStyle = "rgba(0,0,0,0.3)";
    g.fill();
    g.restore();
    wingSurface(g, spec, w, base, big);
  }
  // camouflage over the flying surfaces and the fuselage (painted in one go below)
  const fp = fusPath(spec);
  g.beginPath();
  fp(g);
  g.fillStyle = base;
  g.fill();

  const camo = spec.scheme.camo ?? [];
  if (camo.length) {
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    camo.forEach((c, i) => paintThrough(g, camoMask(spec, camo.length, i), c));
    g.restore();
  }
  if (spec.scheme.metal) {
    // natural metal: panels of slightly different sheen
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    paintThrough(
      g,
      mask(sz, sz, (x, y) => (fbm(x / (5 * S), y / (2.2 * S), spec.seed, 2) > 0.55 ? 0.18 : 0)),
      "#ffffff",
    );
    g.restore();
  }

  wingLines(g, spec, spec.wing, big);
  wingLines(g, spec, spec.tail, false);
  markings(g, spec);
  bevel(g, wingPath, 1.6 * S, 0.3, 0.2);
  bevel(g, tailPath, 1.2 * S, 0.3, 0.2);
  // guns on the leading edge
  g.strokeStyle = "rgba(24,24,26,0.9)";
  g.lineWidth = 0.45 * S;
  for (const s2 of [-1, 1])
    for (const t of big ? [] : [0.3, 0.38]) {
      const [le] = chordAt(spec.wing, t);
      g.beginPath();
      g.moveTo(s2 * spec.wing.span * t * S, le * S);
      g.lineTo(s2 * spec.wing.span * t * S, (le - 1.5) * S);
      g.stroke();
    }

  for (const e of spec.engines ?? []) nacelle(g, spec, e, base);

  // the fuselage: its shadow on the wing, paint, band, panel lines, shading
  g.save();
  g.filter = `blur(${S}px)`;
  g.translate(sd() * S * 1.4, sd() * S * 1.8);
  g.beginPath();
  fp(g);
  g.fillStyle = "rgba(0,0,0,0.32)";
  g.fill();
  g.restore();
  g.beginPath();
  fp(g);
  g.fillStyle = base;
  g.fill();
  if (camo.length) {
    within(g, fp, () => {
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      camo.forEach((c, i) => paintThrough(g, camoMask(spec, camo.length, i), c, 1, "source-over"));
      g.restore();
    });
  }
  if (spec.scheme.band) band(g, spec, spec.scheme.band);
  else if (spec.marks === "halcyra") band(g, spec, "#1f2f4c");
  else band(g, spec, "#4a525a");
  const f = spec.fus;
  const nose = f[0]![0];
  const tailY = f[f.length - 1]![0];
  within(g, fp, () => {
    for (let k = 1; k < (big ? 9 : 5); k++) {
      const y = lerp(nose, tailY, k / (big ? 9 : 5));
      engrave(
        g,
        (gg) => {
          gg.moveTo(-30 * S, y * S);
          gg.lineTo(30 * S, y * S);
        },
        0.4 * S,
        0.22,
        0.06,
      );
    }
    engrave(
      g,
      (gg) => {
        gg.moveTo(0, (nose + 2) * S);
        gg.lineTo(0, (tailY - 1) * S);
      },
      0.35 * S,
      0.15,
      0.05,
    );
    if (spec.noseProp) {
      // exhaust stains along the cowling
      for (const s2 of [-1, 1]) {
        const y0 = nose + (tailY - nose) * 0.12;
        const hw = halfWidth(spec, y0);
        const grad = g.createLinearGradient(0, y0 * S, 0, (y0 + (tailY - nose) * 0.3) * S);
        grad.addColorStop(0, "rgba(22,20,18,0.6)");
        grad.addColorStop(1, "rgba(22,20,18,0)");
        g.fillStyle = grad;
        g.fillRect((s2 * hw * 0.75 - hw * 0.3) * S, y0 * S, hw * 0.6 * S, (tailY - nose) * 0.3 * S);
      }
    }
  });
  cylinder(g, fp, nose * S, tailY * S, (y) => [0, halfWidth(spec, y / S) * S], 1);

  if (spec.glassNose) {
    const y0 = nose;
    const hw = halfWidth(spec, y0 + spec.glassNose * 0.6);
    glass(g, 0, y0 + spec.glassNose / 2 + 0.5, hw * 0.92, spec.glassNose / 2, 2);
  }
  if (spec.canopy) {
    const [cy, len, w] = spec.canopy;
    g.save();
    g.filter = `blur(${S * 0.6}px)`;
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.beginPath();
    g.ellipse(0.6 * S, (cy + 0.8) * S, (w / 2) * S, (len / 2) * S, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    glass(g, 0, cy, w / 2, len / 2, Math.max(1, Math.round(len / 6)));
  }
  for (const [tx, ty, r] of spec.turrets ?? []) {
    g.fillStyle = "rgba(30,32,34,0.9)";
    g.beginPath();
    g.arc(tx * S, ty * S, r * 1.15 * S, 0, Math.PI * 2);
    g.fill();
    glass(g, tx, ty, r, r, 1);
    g.strokeStyle = "#1b1c1e";
    g.lineWidth = 0.7 * S;
    for (const dx of [-0.35, 0.35]) {
      g.beginPath();
      g.moveTo((tx + dx * r) * S, (ty - r) * S);
      g.lineTo((tx + dx * r) * S, (ty - r * 2.4) * S);
      g.stroke();
    }
  }
  if (spec.radar) {
    g.strokeStyle = "rgba(30,30,32,0.9)";
    g.lineWidth = 0.4 * S;
    for (const dx of [-2.2, 2.2])
      for (const dy of [0, 2]) {
        g.beginPath();
        g.moveTo((dx - 1) * S, (nose - 1 + dy) * S);
        g.lineTo((dx + 1) * S, (nose - 1 + dy) * S);
        g.moveTo(dx * S, (nose + 1 + dy) * S);
        g.lineTo(dx * S, (nose - 2.5 + dy) * S);
        g.stroke();
      }
  }
  if (spec.noseProp) {
    // the spinner
    const r = Math.max(1.6, halfWidth(spec, nose + 2) * 0.55);
    const grad = g.createRadialGradient(
      -r * 0.3 * S,
      (nose + 0.6 - r * 0.3) * S,
      0,
      0,
      (nose + 0.6) * S,
      r * S,
    );
    grad.addColorStop(0, shade(spec.scheme.spinner, 0.45));
    grad.addColorStop(1, shade(spec.scheme.spinner, -0.35));
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(0, (nose + 0.8) * S, r * S, r * 1.3 * S, 0, 0, Math.PI * 2);
    g.fill();
  }
  for (const [x, y] of spec.engines ?? []) {
    const r = 1.4;
    g.fillStyle = shade(spec.scheme.spinner, -0.15);
    g.beginPath();
    g.ellipse(x * S, (y + 0.3) * S, r * S, r * 1.2 * S, 0, 0, Math.PI * 2);
    g.fill();
  }

  // wear, grain and the sun on the whole plane
  g.setTransform(1, 0, 0, 1, 0, 0);
  const wear = spec.scheme.wear ?? 0.5;
  // sun-faded patches, and streaks the airflow drags back over the paint
  const fl = FLIP ? -1 : 1;
  paintThrough(
    g,
    mask(
      sz,
      sz,
      (x, y) =>
        smooth(0.5, 0.8, fbm(x / (9 * S), y / (9 * S), spec.seed + 21, 3)) * 0.22 * (0.4 + wear),
    ),
    "#e8e4d4",
  );
  paintThrough(
    g,
    mask(sz, sz, (x, y) => {
      const v = fbm(x / (0.9 * S), (fl * y) / (16 * S), spec.seed + 22, 3);
      return smooth(0.56, 0.75, v) * 0.3 * wear;
    }),
    "#24221e",
  );
  grime(s, spec.seed + 3, 0.22 * wear, 6 * S);
  // chips stay as small as on a fighter, however big the plane is painted
  const zoom = spec.zoom ?? 1;
  chips(
    s,
    spec.seed + 4,
    Math.round(900 * wear * (spec.size / 64) ** 2 * Math.min(4, zoom)),
    (x, y) => {
      // chips gather on leading edges and the wing roots
      const ly = (FLIP ? -1 : 1) * (y / S - sz / 2 / S);
      const lx = (FLIP ? -1 : 1) * (x / S - sz / 2 / S);
      const [le] = chordAt(spec.wing, clamp(Math.abs(lx) / spec.wing.span));
      return Math.abs(ly - le) < 2.5 || (Math.abs(lx) < 8 && Math.abs(ly - spec.wing.at) < 6)
        ? 0.9
        : 0.12;
    },
    (0.35 * S) / Math.max(1, zoom),
  );
  sunlight(s, 0.16);
  grain(s, spec.seed + 5, 0.035);

  const body = edgeLine(shrink(s.c, out, out), 0.55, 1.4);

  // damaged: holes, scorching and a streak of oil
  const hs = surface(sz, sz);
  hs.g.drawImage(s.c, 0, 0);
  const r = rng(spec.seed + 9);
  hs.g.save();
  hs.g.globalCompositeOperation = "source-atop";
  for (let i = 0; i < 5; i++) {
    const k = FLIP ? -1 : 1;
    const x = sz / 2 + k * (r() - 0.5) * spec.wing.span * 1.4 * S;
    const y = sz / 2 + k * (spec.wing.at + r() * spec.wing.root) * S;
    const grad = hs.g.createRadialGradient(x, y, 0, x, y, (3 + r() * 4) * S);
    grad.addColorStop(0, "rgba(12,10,8,0.85)");
    grad.addColorStop(1, "rgba(12,10,8,0)");
    hs.g.fillStyle = grad;
    hs.g.fillRect(x - 8 * S, y - 8 * S, 16 * S, 16 * S);
    hs.g.fillStyle = "rgba(10,8,6,1)";
    for (let k = 0; k < 4; k++) {
      hs.g.beginPath();
      hs.g.arc(
        x + (r() - 0.5) * 3 * S,
        y + (r() - 0.5) * 3 * S,
        (0.3 + r() * 0.4) * S,
        0,
        Math.PI * 2,
      );
      hs.g.fill();
    }
  }
  hs.g.restore();
  const hurt = edgeLine(shrink(hs.c, out, out), 0.55, 1.4);

  // propellers: a translucent disc and blurred blades, three phases
  const props: Surface[] = [];
  const hubs: [number, number, number][] = [];
  if (spec.noseProp) hubs.push([0, nose - 0.2, spec.noseProp]);
  for (const [x, y, , hw] of spec.engines ?? []) hubs.push([x, y - 0.2, Math.max(hw * 2.2, 5)]);
  for (let ph = 0; ph < 3; ph++) {
    const p = surface(sz, sz);
    const pg = p.g;
    pg.translate(sz / 2, sz / 2);
    if (FLIP) pg.rotate(Math.PI);
    for (const [x, y, rad] of hubs) {
      pg.save();
      pg.translate(x * S, y * S);
      pg.scale(1, 0.18);
      const disc = pg.createRadialGradient(0, 0, 0, 0, 0, rad * S);
      disc.addColorStop(0, "rgba(40,40,40,0.0)");
      disc.addColorStop(0.75, "rgba(40,40,40,0.16)");
      disc.addColorStop(0.92, "rgba(230,200,90,0.2)");
      disc.addColorStop(1, "rgba(40,40,40,0)");
      pg.fillStyle = disc;
      pg.beginPath();
      pg.arc(0, 0, rad * S, 0, Math.PI * 2);
      pg.fill();
      const n = spec.blades ?? 3;
      for (let b = 0; b < n; b++)
        for (let k = 0; k < 6; k++) {
          const a = (b / n) * Math.PI * 2 + ph * 0.7 + k * 0.07;
          pg.strokeStyle = `rgba(26,26,28,${0.13 - k * 0.015})`;
          pg.lineWidth = 1.4 * S;
          pg.lineCap = "round";
          pg.beginPath();
          pg.moveTo(0, 0);
          pg.lineTo(Math.cos(a) * rad * S, Math.sin(a) * rad * S);
          pg.stroke();
        }
      pg.restore();
    }
    props.push(shrink(p.c, out, out));
  }
  return { body, hurt, props };
}

/** A plane's sheet: body, damaged body, three propeller frames. */
export function planeSheet(spec: PlaneSpec): Surface {
  const p = paintPlane(spec);
  return sheet(spec.size * OUT, spec.size * OUT, [p.body, p.hurt, ...p.props]);
}

export { rgba };
