/** Outlines: everything becomes closed rings of points (a ring is [x0, y0, x1, y1, …]). */
export type Ring = number[];
export type Point = readonly [number, number];

const MAX_POINTS = 4000;
const num = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error("a path needs plain numbers");
  return Math.max(-1e5, Math.min(1e5, v));
};

export const points = (pts: readonly Point[]): Point[] => {
  if (!Array.isArray(pts) || pts.length < 2) throw new Error("a path needs at least two points");
  if (pts.length > 400) throw new Error("at most 400 points in one path");
  return pts.map((p) => [num(p[0]), num(p[1])] as const);
};

/** A smooth curve through the points (centripetal enough for drawing), as a list of points. */
export function spline(pts: readonly Point[], closed: boolean, steps = 10): Point[] {
  const n = pts.length;
  if (n < 3 && !closed) return [...pts];
  const at = (i: number): Point =>
    closed ? pts[((i % n) + n) % n]! : pts[Math.max(0, Math.min(n - 1, i))]!;
  const out: Point[] = [];
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (!closed) out.push(pts[n - 1]!);
  return out;
}

export const ringOf = (pts: readonly Point[]): Ring => pts.flatMap((p) => [p[0], p[1]]);

export function ellipseRing(x: number, y: number, rx: number, ry: number, turn = 0): Ring {
  const out: Ring = [];
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  for (let i = 0; i < 40; i++) {
    const a = (i * Math.PI) / 20;
    const u = num(rx) * Math.cos(a);
    const v = num(ry) * Math.sin(a);
    out.push(num(x) + u * c - v * s, num(y) + u * s + v * c);
  }
  return out;
}

export function rectRing(x: number, y: number, w: number, h: number, r = 0): Ring {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  if (rr === 0) return [x, y, x + w, y, x + w, y + h, x, y + h].map(num);
  const out: Ring = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let k = 0; k <= 6; k++) {
      const a = ((a0 + k * 15) * Math.PI) / 180;
      out.push(num(cx + rr * Math.cos(a)), num(cy + rr * Math.sin(a)));
    }
  };
  corner(x + w - rr, y + rr, -90);
  corner(x + w - rr, y + h - rr, 0);
  corner(x + rr, y + h - rr, 90);
  corner(x + rr, y + rr, 180);
  return out;
}

/**
 * A line with a width at each point, as overlapping convex pieces (their union is the shape).
 * Each point is [x, y, radius].
 */
export function limbRings(
  pts: readonly (readonly [number, number, number])[],
  curved = true,
): Ring[] {
  const base: Point[] = pts.map((p) => [num(p[0]), num(p[1])]);
  const steps = curved && pts.length > 2 ? 8 : 1;
  const line = steps > 1 ? spline(base, false, steps) : base;
  const radius = (i: number): number => {
    const t = i / steps;
    const a = Math.min(pts.length - 1, Math.floor(t));
    const b = Math.min(pts.length - 1, a + 1);
    const f = t - a;
    const s = f * f * (3 - 2 * f);
    return Math.max(0.01, num(pts[a]![2]) * (1 - s) + num(pts[b]![2]) * s);
  };
  const out: Ring[] = [];
  for (let i = 0; i < line.length; i++) {
    const [x, y] = line[i]!;
    const r = radius(i);
    out.push(ellipseRing(x, y, r, r));
    const next = line[i + 1];
    if (!next) continue;
    const r2 = radius(i + 1);
    const dx = next[0] - x;
    const dy = next[1] - y;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    out.push([
      x + nx * r,
      y + ny * r,
      next[0] + nx * r2,
      next[1] + ny * r2,
      next[0] - nx * r2,
      next[1] - ny * r2,
      x - nx * r,
      y - ny * r,
    ]);
  }
  return out;
}

/** SVG path data (M L H V C S Q T A Z, both cases) as rings; open parts are closed. */
export function svgRings(d: string): Ring[] {
  if (typeof d !== "string" || d.length > 20000) throw new Error("a path is text of up to 20000");
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const rings: Ring[] = [];
  let ring: Ring = [];
  let i = 0;
  let cmd = "";
  let [x, y, sx, sy, cx, cy] = [0, 0, 0, 0, 0, 0];
  let last = "";
  const more = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]!);
  const n = () => {
    const v = Number(tokens[i++]);
    return num(v);
  };
  const put = (px: number, py: number) => {
    ring.push(px, py);
    if (ring.length > MAX_POINTS * 2) throw new Error("the path is too long");
  };
  const close = () => {
    if (ring.length >= 6) rings.push(ring);
    ring = [];
  };
  const cubic = (x1: number, y1: number, x2: number, y2: number, ex: number, ey: number) => {
    for (let k = 1; k <= 14; k++) {
      const t = k / 14;
      const u = 1 - t;
      const f = (a: number, b: number, c: number, e: number) =>
        u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * e;
      put(f(x, x1, x2, ex), f(y, y1, y2, ey));
    }
    [cx, cy, x, y] = [x2, y2, ex, ey];
  };
  while (i < tokens.length) {
    if (!more()) cmd = tokens[i++]!;
    else if (!cmd) throw new Error("a path starts with M");
    const rel = cmd === cmd.toLowerCase();
    const [ox, oy] = rel ? [x, y] : [0, 0];
    switch (cmd.toUpperCase()) {
      case "M":
        close();
        x = ox + n();
        y = oy + n();
        [sx, sy] = [x, y];
        put(x, y);
        cmd = rel ? "l" : "L";
        break;
      case "L":
        x = ox + n();
        y = oy + n();
        put(x, y);
        break;
      case "H":
        x = ox + n();
        put(x, y);
        break;
      case "V":
        y = oy + n();
        put(x, y);
        break;
      case "C":
        cubic(ox + n(), oy + n(), ox + n(), oy + n(), ox + n(), oy + n());
        break;
      case "S": {
        const smoothed = last === "C" || last === "S";
        const [ax, ay] = smoothed ? [2 * x - cx, 2 * y - cy] : [x, y];
        cubic(ax, ay, ox + n(), oy + n(), ox + n(), oy + n());
        break;
      }
      case "Q":
      case "T": {
        let qx: number;
        let qy: number;
        if (cmd.toUpperCase() === "Q") {
          qx = ox + n();
          qy = oy + n();
        } else {
          const smoothed = last === "Q" || last === "T";
          qx = smoothed ? 2 * x - cx : x;
          qy = smoothed ? 2 * y - cy : y;
        }
        const ex = ox + n();
        const ey = oy + n();
        cubic(
          x + ((qx - x) * 2) / 3,
          y + ((qy - y) * 2) / 3,
          ex + ((qx - ex) * 2) / 3,
          ey + ((qy - ey) * 2) / 3,
          ex,
          ey,
        );
        [cx, cy] = [qx, qy];
        break;
      }
      case "A": {
        const [rx, ry, turn, large, sweep] = [n(), n(), n(), n(), n()];
        const ex = ox + n();
        const ey = oy + n();
        arc(
          x,
          y,
          Math.abs(rx),
          Math.abs(ry),
          (turn * Math.PI) / 180,
          large !== 0,
          sweep !== 0,
          ex,
          ey,
          put,
        );
        [x, y] = [ex, ey];
        break;
      }
      case "Z":
        [x, y] = [sx, sy];
        close();
        if (more()) throw new Error("numbers after Z in a path");
        break;
      default:
        throw new Error(`a path has no ${cmd} command`);
    }
    last = cmd.toUpperCase();
  }
  close();
  if (rings.length === 0) throw new Error("the path has no area");
  return rings;
}

function arc(
  x0: number,
  y0: number,
  rx: number,
  ry: number,
  phi: number,
  large: boolean,
  sweep: boolean,
  x: number,
  y: number,
  put: (x: number, y: number) => void,
) {
  if (rx < 1e-6 || ry < 1e-6) return put(x, y);
  const [c, s] = [Math.cos(phi), Math.sin(phi)];
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const u = c * dx + s * dy;
  const v = -s * dx + c * dy;
  const grow = (u * u) / (rx * rx) + (v * v) / (ry * ry);
  if (grow > 1) {
    rx *= Math.sqrt(grow);
    ry *= Math.sqrt(grow);
  }
  const q =
    (large === sweep ? -1 : 1) *
    Math.sqrt(
      Math.max(
        0,
        (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) /
          (rx * rx * v * v + ry * ry * u * u || 1),
      ),
    );
  const cu = (q * rx * v) / ry;
  const cv = (-q * ry * u) / rx;
  const a0 = Math.atan2((v - cv) / ry, (u - cu) / rx);
  let da = Math.atan2((-v - cv) / ry, (-u - cu) / rx) - a0;
  if (sweep && da < 0) da += Math.PI * 2;
  if (!sweep && da > 0) da -= Math.PI * 2;
  for (let k = 1; k <= 20; k++) {
    const a = a0 + (da * k) / 20;
    const px = cu + rx * Math.cos(a);
    const py = cv + ry * Math.sin(a);
    put(c * px - s * py + (x0 + x) / 2, s * px + c * py + (y0 + y) / 2);
  }
}
