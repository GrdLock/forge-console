/**
 * Meshes as four-sided faces (a triangle repeats its last corner): every face gets a patch of its
 * own in the texture, which is painted from the surface itself, so nothing is unwrapped by hand
 * and no seam shows. Hard pieces (boxes, turned shapes, tubes, plates) are made here; soft
 * bodies come from `skin.ts`.
 */
import { type V3, add, cross, dot, fromUp, len, scale, sub, turn, unit } from "./vec.ts";

export interface Mesh {
  readonly p: V3[];
  readonly n: V3[];
  readonly q: (readonly [number, number, number, number])[];
}
export const empty = (): Mesh => ({ p: [], n: [], q: [] });

/** Adds a face with its own corners; its normals are given or the face's own. */
export function face(m: Mesh, pts: readonly V3[], normals?: readonly V3[]): void {
  const [a, b, c] = [pts[0]!, pts[1]!, pts[2]!];
  const d = pts[3] ?? c;
  const f = unit(cross(sub(c, a), sub(d === c ? b : d, b === d ? a : b)));
  const flat = len(f) > 0.5 ? f : unit(cross(sub(b, a), sub(c, a)));
  const i = m.p.length;
  [a, b, c, d].forEach((v, k) => {
    m.p.push(v);
    m.n.push(normals?.[k] ?? normals?.[2] ?? flat);
  });
  m.q.push([i, i + 1, i + 2, i + 3]);
}

/** Turns every face to agree with its normals. */
export function outward(m: Mesh): Mesh {
  m.q.forEach(([a, b, c, d], i) => {
    const f = cross(sub(m.p[b]!, m.p[a]!), sub(m.p[c]!, m.p[a]!));
    const g = c === d ? f : add(f, cross(sub(m.p[c]!, m.p[a]!), sub(m.p[d]!, m.p[a]!)));
    const n = add(add(m.n[a]!, m.n[b]!), m.n[c]!);
    if (dot(g, n) < 0) (m.q as unknown as number[][])[i] = c === d ? [a, c, b, b] : [a, d, c, b];
  });
  return m;
}

export function moved(m: Mesh, fn: (p: V3) => V3, nfn: (n: V3) => V3): Mesh {
  return outward({ p: m.p.map(fn), n: m.n.map(nfn), q: [...m.q] });
}

/** A box with its edges cut by `bevel`, so they catch the light; `taper` narrows its top. */
export function box(w: number, h: number, d: number, bevel: number, taper = 1): Mesh {
  const m = empty();
  const b = Math.min(bevel, w * 0.45, h * 0.45, d * 0.45);
  const [x, y, z] = [w / 2, h / 2, d / 2];
  const at = (sx: number, sy: number, sz: number, along: 0 | 1 | 2): V3 => {
    const k = sy > 0 ? taper : 1;
    const p: V3 = [
      sx * (along === 0 ? x : x - b) * k,
      sy * (along === 1 ? y : y - b),
      sz * (along === 2 ? z : z - b) * k,
    ];
    return p;
  };
  const s = [-1, 1] as const;
  for (const i of s) {
    face(m, [at(i, -1, -1, 0), at(i, 1, -1, 0), at(i, 1, 1, 0), at(i, -1, 1, 0)], four([i, 0, 0]));
    face(m, [at(-1, i, -1, 1), at(1, i, -1, 1), at(1, i, 1, 1), at(-1, i, 1, 1)], four([0, i, 0]));
    face(m, [at(-1, -1, i, 2), at(1, -1, i, 2), at(1, 1, i, 2), at(-1, 1, i, 2)], four([0, 0, i]));
  }
  if (b > 1e-5)
    for (const i of s)
      for (const j of s) {
        face(
          m,
          [at(i, j, -1, 0), at(i, j, 1, 0), at(i, j, 1, 1), at(i, j, -1, 1)],
          four([i, j, 0]),
        );
        face(
          m,
          [at(i, -1, j, 0), at(i, 1, j, 0), at(i, 1, j, 2), at(i, -1, j, 2)],
          four([i, 0, j]),
        );
        face(
          m,
          [at(-1, i, j, 1), at(1, i, j, 1), at(1, i, j, 2), at(-1, i, j, 2)],
          four([0, i, j]),
        );
        for (const k of s)
          face(m, [at(i, j, k, 0), at(i, j, k, 1), at(i, j, k, 2)], four([i, j, k]));
      }
  return outward(m);
}
const four = (n: V3): V3[] => {
  const u = unit(n);
  return [u, u, u, u];
};

/** Turns `[radius, height]` points round the upright axis. */
export function turned(profile: readonly (readonly [number, number])[], sides: number): Mesh {
  const m = empty();
  const n = profile.length;
  const hard = (k: number) => {
    // a sharp corner in the profile keeps an edge
    if (k <= 0 || k >= n - 1) return true;
    const [a, b, c] = [profile[k - 1]!, profile[k]!, profile[k + 1]!];
    const [u, v] = [
      [b[0] - a[0], b[1] - a[1]],
      [c[0] - b[0], c[1] - b[1]],
    ];
    const l = Math.hypot(u[0]!, u[1]!) * Math.hypot(v[0]!, v[1]!) || 1;
    return (u[0]! * v[0]! + u[1]! * v[1]!) / l < 0.72;
  };
  const slope = (k: number): readonly [number, number] => {
    const [a, b] = [profile[k]!, profile[k + 1]!];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  };
  const normal = (k: number, seg: number): readonly [number, number] => {
    if (hard(k)) return slope(seg);
    const [a, b] = [slope(k - 1), slope(k)];
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  const round = (r: number, y: number, s: number): V3 => {
    const a = (s / sides) * Math.PI * 2;
    return [Math.sin(a) * r, y, Math.cos(a) * r];
  };
  for (let k = 0; k < n - 1; k++) {
    const [p, q] = [profile[k]!, profile[k + 1]!];
    if (p[0] < 1e-6 && q[0] < 1e-6) continue;
    const [np, nq] = [normal(k, k), normal(k + 1, k)];
    for (let s = 0; s < sides; s++) {
      const corners: [V3, V3][] = [
        [round(p[0], p[1], s), round(np[0], np[1], s)],
        [round(p[0], p[1], s + 1), round(np[0], np[1], s + 1)],
        [round(q[0], q[1], s + 1), round(nq[0], nq[1], s + 1)],
        [round(q[0], q[1], s), round(nq[0], nq[1], s)],
      ];
      const use = p[0] < 1e-6 ? corners.slice(1) : q[0] < 1e-6 ? corners.slice(0, 3) : corners;
      face(
        m,
        use.map((c) => c[0]),
        use.map((c) => c[1]),
      );
    }
  }
  for (const [k, up] of [
    [0, profile[n - 1]![1] >= profile[0]![1] ? -1 : 1],
    [n - 1, profile[n - 1]![1] >= profile[0]![1] ? 1 : -1],
  ] as const) {
    const [r, y] = profile[k]!;
    if (r < 1e-5) continue;
    for (let s = 0; s < sides; s += 2)
      face(
        m,
        [[0, y, 0], round(r, y, s), round(r, y, s + 1), round(r, y, Math.min(sides, s + 2))],
        four([0, up, 0]),
      );
  }
  return outward(m);
}

export const ball = (rx: number, ry: number, rz: number, sides = 12): Mesh => {
  const rings = Math.max(4, Math.round(sides * 0.6));
  const m = turned(
    Array.from({ length: rings + 1 }, (_, k) => {
      const a = Math.PI * (k / rings - 0.5);
      return [k === 0 || k === rings ? 0 : Math.cos(a), Math.sin(a)] as const;
    }),
    sides,
  );
  return moved(
    m,
    (p) => [p[0] * rx, p[1] * ry, p[2] * rz],
    (n) => unit([n[0] / rx, n[1] / ry, n[2] / rz]),
  );
};

/** A tube through points `[x, y, z, radius]`, its ends closed; `flat` squeezes it sideways. */
export function tube(
  pts: readonly (readonly [number, number, number, number])[],
  sides: number,
  flat = 1,
): Mesh {
  const m = empty();
  const at = pts.map((p): V3 => [p[0], p[1], p[2]]);
  const dir = at.map((_, k) =>
    unit(sub(at[Math.min(at.length - 1, k + 1)]!, at[Math.max(0, k - 1)]!)),
  );
  let side = unit(cross(dir[0]!, Math.abs(dir[0]![1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]));
  const rings = at.map((c, k) => {
    const d = dir[k]!;
    side = unit(sub(side, scale(d, dot(side, d))));
    const other = cross(d, side);
    const r = pts[k]![3];
    return Array.from({ length: sides + 1 }, (_, s): [V3, V3] => {
      const a = (s / sides) * Math.PI * 2;
      const [u, v] = [Math.cos(a), Math.sin(a)];
      return [
        add(c, add(scale(side, u * r), scale(other, v * r * flat))),
        unit(add(scale(side, u * flat), scale(other, v))),
      ];
    });
  });
  for (let k = 0; k < rings.length - 1; k++)
    for (let s = 0; s < sides; s++) {
      const c = [rings[k]![s]!, rings[k]![s + 1]!, rings[k + 1]![s + 1]!, rings[k + 1]![s]!];
      face(
        m,
        c.map((x) => x[0]),
        c.map((x) => x[1]),
      );
    }
  for (const k of [0, rings.length - 1]) {
    if (pts[k]![3] < 1e-4) continue;
    const n = k ? dir[k]! : scale(dir[0]!, -1);
    const tip = add(at[k]!, scale(n, pts[k]![3] * 0.45));
    for (let s = 0; s < sides; s++) {
      const [a, b] = [rings[k]![s]!, rings[k]![s + 1]!];
      face(m, [a[0], b[0], tip], [unit(add(a[1], n)), unit(add(b[1], n)), n]);
    }
  }
  return outward(m);
}

/** A flat outline `[x, y]` (a star, a fin, a roof side) given a thickness. */
export function plate(outline: readonly (readonly [number, number])[], thick: number): Mesh {
  const m = empty();
  const t = triangles(outline);
  for (const z of [thick / 2, -thick / 2])
    for (let i = 0; i < t.length; i += 3)
      face(
        m,
        [0, 1, 2].map((k): V3 => [outline[t[i + k]!]![0], outline[t[i + k]!]![1], z]),
        four([0, 0, z]),
      );
  const area = outline.reduce((s, [x, y], i) => {
    const b = outline[(i + 1) % outline.length]!;
    return s + x * b[1] - b[0] * y;
  }, 0);
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    const out: V3 = scale([b[1] - a[1], a[0] - b[0], 0], area > 0 ? 1 : -1);
    const h = thick / 2;
    face(
      m,
      [
        [a[0], a[1], -h],
        [b[0], b[1], -h],
        [b[0], b[1], h],
        [a[0], a[1], h],
      ],
      four(out),
    );
  });
  return outward(m);
}

/** Cuts a simple outline into triangles (ear clipping). */
function triangles(poly: readonly (readonly [number, number])[]): number[] {
  const idx = poly.map((_, i) => i);
  const area = poly.reduce((s, [x, y], i) => {
    const b = poly[(i + 1) % poly.length]!;
    return s + x * b[1] - b[0] * y;
  }, 0);
  if (area < 0) idx.reverse();
  const side = (p: number, q: number, r: number) => {
    const [a, b, c] = [poly[p]!, poly[q]!, poly[r]!];
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  };
  const out: number[] = [];
  for (let guard = 0; idx.length > 3 && guard < 2000; guard++) {
    const k = idx.findIndex((b, i) => {
      const a = idx[(i + idx.length - 1) % idx.length]!;
      const c = idx[(i + 1) % idx.length]!;
      if (side(a, b, c) <= 1e-12) return false;
      return !idx.some(
        (j) =>
          j !== a &&
          j !== b &&
          j !== c &&
          side(a, b, j) >= 0 &&
          side(b, c, j) >= 0 &&
          side(c, a, j) >= 0,
      );
    });
    const i = k < 0 ? 0 : k;
    out.push(idx[(i + idx.length - 1) % idx.length]!, idx[i]!, idx[(i + 1) % idx.length]!);
    idx.splice(i, 1);
  }
  return [...out, ...idx.slice(0, 3)];
}

/** A smooth path through points (any number of values each), `steps` between two of them. */
export function smoothPath<T extends readonly number[]>(pts: readonly T[], steps: number): T[] {
  const out: T[] = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const [a, b, c, d] = [
      pts[Math.max(0, k - 1)]!,
      pts[k]!,
      pts[k + 1]!,
      pts[Math.min(pts.length - 1, k + 2)]!,
    ];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push(
        b.map((p, i) => {
          const [a1, c1, d1] = [a[i]!, c[i]!, d[i]!];
          return (
            0.5 *
            (2 * p +
              (c1 - a1) * t +
              (2 * a1 - 5 * p + 4 * c1 - d1) * t * t +
              (3 * p - a1 - 3 * c1 + d1) * t * t * t)
          );
        }) as unknown as T,
      );
    }
  }
  out.push(pts.at(-1)!);
  return out;
}
export { fromUp, turn };
