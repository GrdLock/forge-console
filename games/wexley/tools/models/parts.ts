/**
 * Shared pieces for Wexley's figures: faces pushed out of an ellipsoid, glass eyes, hands with
 * long fingers, folds in cloth. All in a part's own space: Y up, +Z forward, metres.
 */
import {
  type Mesh,
  type V3,
  capsule,
  chain,
  displace,
  ellipsoid,
  fbm,
  lathe,
  merge,
  RX,
  RY,
  RZ,
  S,
  T,
  transform,
} from "./mesh.ts";

const g2 = (x: number, y: number, sx: number, sy: number) =>
  Math.exp(-((x / sx) ** 2) - (y / sy) ** 2);

export interface FaceOpts {
  /** Overall size (1 is a man's head: 0.11 wide, 0.14 tall, 0.12 deep). */
  k?: number;
  nose?: number;
  brow?: number;
  sockets?: number;
  /** Wax sag: the lower face pulled down and out of true. */
  sag?: number;
  cheeks?: number;
  chin?: number;
  /** A thin mouth line (negative) or closed lips (positive). */
  mouth?: number;
  /** Noise over the whole face (wood carving, uneven wax). */
  rough?: number;
  seed?: number;
  seg?: number;
}

/** A head with a face carved into the front of an ellipsoid. The face looks along +Z. */
export function head(o: FaceOpts = {}): Mesh {
  const k = o.k ?? 1;
  const rx = 0.11 * k,
    ry = 0.14 * k,
    rz = 0.12 * k;
  const seg = o.seg ?? 40;
  const base = ellipsoid(rx, ry, rz, seg, Math.round(seg * 0.7));
  return displace(base, (p) => {
    const [x, y, z] = [p[0] / k, p[1] / k, p[2] / k];
    if (z < 0)
      return o.rough ? fbm(p[0] * 30, p[1] * 30, p[2] * 30, 2, o.seed ?? 0) * o.rough * 0.004 : 0;
    const front = Math.min(1, z / 0.06);
    let d = 0;
    // the nose: a ridge down the middle, a tip and nostril wings
    d +=
      (o.nose ?? 1) *
      (0.026 * g2(x, y + 0.025, 0.016, 0.045) + 0.01 * g2(x, y + 0.06, 0.022, 0.012));
    // the brow
    d += (o.brow ?? 1) * 0.012 * g2(0, y - 0.035, 1, 0.014) * (Math.abs(x) < 0.075 ? 1 : 0.3);
    // eye sockets
    d -= (o.sockets ?? 1) * 0.022 * g2(Math.abs(x) - 0.04, y - 0.012, 0.022, 0.016);
    // cheekbones
    d += (o.cheeks ?? 1) * 0.008 * g2(Math.abs(x) - 0.058, y + 0.02, 0.02, 0.018);
    // the mouth and chin
    d += (o.mouth ?? -1) * 0.004 * g2(x, y + 0.078, 0.03, 0.005);
    d += (o.chin ?? 1) * 0.01 * g2(x, y + 0.112, 0.03, 0.02);
    // a flattened face plane, so it isn't an egg
    d -= 0.008 * g2(x, y, 0.08, 0.1);
    if (o.sag) {
      // wax that slumped: the lower half pulled down and one side lower
      d += o.sag * 0.006 * Math.max(0, -y - 0.03) * 40 * (0.7 + 0.3 * Math.tanh(x * 30));
    }
    if (o.rough) d += fbm(p[0] * 30, p[1] * 30, p[2] * 30, 2, o.seed ?? 0) * o.rough * 0.004;
    return d * front * k;
  });
}

/**
 * A glass eye of radius r, its pupil looking along +Z (the eye painter's V runs from the pupil).
 */
export function eyeball(r: number): Mesh {
  const prof: [number, number][] = [];
  const rings = 14;
  for (let k = 0; k <= rings; k++) {
    const a = Math.PI * (k / rings - 0.5);
    prof.push([Math.cos(a), Math.sin(a)]);
  }
  prof[0] = [0, -1];
  prof[rings] = [0, 1];
  // V by arc length over a unit sphere is 0..π; scale it to 0..1
  return transform(lathe(prof, 18, { caps: false, uvs: 1 / Math.PI }), chain(S(r), RX(-90)));
}

/** Where a head's eyes sit (for `head()` with the same k): left and right. */
export const eyeSpots = (k = 1): [V3, V3] => [
  [-0.04 * k, 0.012 * k, 0.088 * k],
  [0.04 * k, 0.012 * k, 0.088 * k],
];

/**
 * A hand hanging down from the wrist (y = 0 to about -0.2 × k): a palm and four long fingers and a
 * thumb, each a capsule, slightly curled.
 */
export function hand(k = 1, curl = 15, fingerLen = 1): Mesh {
  const palm = transform(ellipsoid(0.045, 0.055, 0.018, 12, 8), T(0, -0.06, 0));
  const parts: Mesh[] = [palm];
  for (let f = 0; f < 4; f++) {
    const x = -0.03 + f * 0.02;
    const len = (0.06 + (f === 1 || f === 2 ? 0.012 : 0)) * fingerLen;
    // a capsule points up; turn it down and curl it in
    parts.push(
      transform(capsule(0.008, len, 8, 3), chain(T(x, -0.105, 0.004), RX(180 - curl), RX(0))),
    );
  }
  parts.push(transform(capsule(0.009, 0.05, 8, 3), chain(T(0.042, -0.05, 0.01), RZ(140), RY(-30))));
  return transform(merge(...parts), S(k));
}

/** Vertical folds in hanging cloth: a displacement by angle round Y and height. */
export const folds =
  (amount: number, count: number, seed = 0) =>
  (p: V3): number => {
    const a = Math.atan2(p[0], p[2]);
    return (
      amount *
      (Math.sin(a * count + fbm(p[0] * 3, p[1] * 1.5, p[2] * 3, 2, seed) * 2.5) * 0.6 +
        fbm(p[0] * 8, p[1] * 4, p[2] * 8, 2, seed + 3) * 0.6)
    );
  };

/** A limb: a tapered, slightly bulging tube hanging down from y = 0 to -len. */
export function limb(r0: number, r1: number, len: number, seg = 12, bulge = 0.12): Mesh {
  const prof: [number, number][] = [];
  const n = 8;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const r = r0 + (r1 - r0) * t;
    prof.push([r * (1 + bulge * Math.sin(Math.PI * t)), -len * t]);
  }
  prof.unshift([0, 0]);
  prof.push([0, -len]);
  return lathe(prof, seg, { caps: false, uvs: 1 });
}
