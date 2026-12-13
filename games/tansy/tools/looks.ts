/**
 * The vector art for Tansy and the Windborne Map, as data. Everything is built from a few shapes
 * with a dark outline, highlights and a little sine wiggle per state. Origin is the feet (bottom
 * centre); y grows downwards, so up is negative. Units are tiles.
 */

type Json = Record<string, unknown>;
const OUT = "#2b2140";
const stroke = (color = OUT, width = 0.05) => ({ color, width });

const ellipse = (
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string,
  line: string | null = OUT,
  w = 0.05,
): Json => ({
  t: "ellipse",
  x,
  y,
  rx,
  ry,
  fill,
  ...(line ? { stroke: stroke(line, w) } : {}),
});
const circle = (
  x: number,
  y: number,
  r: number,
  fill: string,
  line: string | null = OUT,
  w = 0.05,
): Json => ({
  t: "circle",
  x,
  y,
  r,
  fill,
  ...(line ? { stroke: stroke(line, w) } : {}),
});
const rect = (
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
  x,
  y,
  w,
  h,
  ...(r ? { r } : {}),
  fill,
  ...(line ? { stroke: stroke(line, lw) } : {}),
});
const poly = (
  pts: number[],
  fill: string,
  line: string | null = OUT,
  closed = true,
  w = 0.05,
): Json => ({
  t: "poly",
  pts,
  closed,
  fill,
  ...(line ? { stroke: stroke(line, w) } : {}),
});
const line = (pts: number[], color: string, width = 0.06): Json => ({
  t: "line",
  pts,
  color,
  width,
});
const eye = (x: number, y: number, r: number): Json => ({ t: "eye", x, y, r });
/** Sun-like rays around a point, for glows (colours cannot be see-through). */
const rays = (cx: number, cy: number, r0: number, r1: number, n: number, color: string): Json[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return line(
      [cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1],
      color,
      0.05,
    );
  });
const part = (shapes: Json[], extra: Json = {}): Json => ({ shapes, ...extra });

type Wig = Partial<Record<"rot" | "x" | "y" | "sx" | "sy", [number, number]>> & { hold?: number };
type Anim = Partial<Record<string, Wig>>;
const anim = (a: Anim): Json => a;

const looks: Record<string, Json> = {};
const add = (id: string, size: [number, number], parts: Json[], extra: Json = {}) => {
  looks[id] = { size, parts, ...extra };
};

// ---- shared pieces -----------------------------------------------------------------------------

/** A heart outline as polygon points, centred on (cx, cy), about `s` wide. */
const heartPts = (cx: number, cy: number, s: number): number[] => {
  const pts: number[] = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push(+(cx + (x / 34) * s).toFixed(3), +(cy - (y / 34) * s).toFixed(3));
  }
  return pts;
};
/** A star with `n` points. */
const starPts = (cx: number, cy: number, r0: number, r1: number, n = 5): number[] => {
  const pts: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? r0 : r1;
    pts.push(+(cx + Math.cos(a) * r).toFixed(3), +(cy + Math.sin(a) * r).toFixed(3));
  }
  return pts;
};
/** A swirl as one open polyline. */
const spiral = (cx: number, cy: number, r1: number, turns: number, rot = 0): number[] => {
  const pts: number[] = [];
  const n = 15;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const a = rot + f * turns * Math.PI * 2;
    const r = 0.05 + f * r1;
    pts.push(+(cx + Math.cos(a) * r).toFixed(3), +(cy + Math.sin(a) * r).toFixed(3));
  }
  return pts;
};

/** The usual wiggle for a body: breathing at rest, a bob on the move, a shake when hurt. */
const BODY: Anim = {
  idle: { sy: [0.025, 3], y: [0.01, 3] },
  run: { y: [0.05, 16], rot: [0.06, 8] },
  jump: { y: [-0.06, 1] },
  fall: { sy: [-0.12, 5] },
  hurt: { rot: [0.25, 30] },
  attack: { sx: [0.06, 18], rot: [0.08, 12] },
  special: { sy: [0.06, 10] },
  sleep: { sy: [0.04, 2], hold: 0.25 },
  happy: { y: [0.1, 12], sy: [0.05, 12] },
};
const body = (shapes: Json[], over: Anim = {}, extra: Json = {}): Json =>
  part(shapes, { pivot: [0, 0], anim: anim({ ...BODY, ...over }), ...extra });
/** Something that rides on the body (a face, a hat): bobs with it. */
const rider = (shapes: Json[], pivotY: number, over: Anim = {}, z = 1): Json =>
  part(shapes, {
    z,
    pivot: [0, pivotY],
    anim: anim({
      idle: { y: [0.01, 3] },
      run: { y: [0.05, 16], rot: [0.06, 8] },
      hurt: { rot: [0.25, 30] },
      sleep: { y: [0.02, 2], hold: 0.25 },
      happy: { y: [0.1, 12] },
      ...over,
    }),
  });
/** A pair of feet that scurry. */
const feet = (y: number, dx: number, rx: number, ry: number, fill: string, amp = 0.07): Json =>
  part([ellipse(-dx, y, rx, ry, fill), ellipse(dx, y, rx, ry, fill)], {
    z: 2,
    anim: anim({
      run: { x: [amp, 16], y: [0.04, 16] },
      jump: { y: [-0.06, 1] },
      happy: { y: [0.1, 12] },
    }),
  });
/** Two cheeks and a tiny smile. */
const smile = (y: number, dx = 0.2, w = 0.06): Json[] => [
  ellipse(-dx, y, w, w * 0.65, "#ff9ec2", null),
  ellipse(dx, y, w, w * 0.65, "#ff9ec2", null),
  line([-0.05, y - 0.02, 0, y + 0.03, 0.05, y - 0.02], "#7a3b2e", 0.03),
];
const angryBrows = (y: number, dx: number): Json[] => [
  line([-dx - 0.1, y - 0.12, -dx + 0.08, y - 0.06], OUT, 0.05),
  line([dx + 0.1, y - 0.12, dx - 0.08, y - 0.06], OUT, 0.05),
];

// ---- Tansy, the hero ---------------------------------------------------------------------------
const SCALE = "#b98a5a";
const SCALE_D = "#8f6840";
const SCALE_L = "#d8b383";
const BELLY = "#f3dfc2";
const scaleDots = (cx: number, y0: number, rows: number, w: number): Json[] => {
  const out: Json[] = [];
  for (let r = 0; r < rows; r++) {
    const n = 3 - (r % 2);
    for (let i = 0; i < n; i++) {
      const x = cx + (i - (n - 1) / 2) * w;
      out.push(ellipse(x, y0 + r * 0.1, w * 0.52, 0.07, r % 2 ? SCALE_L : SCALE, SCALE_D, 0.025));
    }
  }
  return out;
};
const TANSY_TINT = "#e8564a";
const twig = (x: number, y: number, rot: number): Json[] => {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const p = (dx: number, dy: number): [number, number] => [
    x + dx * c - dy * s,
    y + dx * s + dy * c,
  ];
  const [a, b] = p(0, 0);
  const [c1, d1] = p(0, -0.34);
  const [e, f] = p(0.07, -0.26);
  return [
    line([a, b, c1, d1], "#7a4a2a", 0.06),
    line([a, b, c1, d1], "#a8703e", 0.03),
    circle(e, f, 0.04, "#6fbf5f", null),
  ];
};
const HERO_HEAD: Anim = {
  idle: { y: [0.012, 3] },
  run: { y: [0.05, 16], rot: [0.07, 8] },
  hurt: { rot: [0.25, 30] },
  sleep: { rot: [0.1, 2], hold: 0.3 },
  happy: { y: [0.1, 12] },
  special: { y: [0.1, 8] },
};

add(
  "tansy",
  [0.4, 0.9],
  [
    part([ellipse(0, -0.1, 0.15, 0.09, SCALE), ellipse(0, -0.1, 0.08, 0.04, SCALE_L, null)], {
      z: -2,
      pivot: [0, -0.15],
      anim: anim({ idle: { x: [0.05, 2.5] }, run: { x: [0.1, 14] }, happy: { x: [0.12, 12] } }),
    }),
    body([
      ellipse(0, -0.34, 0.33, 0.3, SCALE),
      ellipse(0, -0.28, 0.2, 0.2, BELLY, null),
      ...scaleDots(-0.2, -0.5, 1, 0.13).slice(0, 1),
      ...scaleDots(0.2, -0.5, 1, 0.13).slice(0, 1),
      ellipse(-0.22, -0.28, 0.07, 0.12, SCALE_D, null),
      ellipse(0.22, -0.28, 0.07, 0.12, SCALE_D, null),
    ]),
    part([ellipse(-0.3, -0.3, 0.07, 0.11, SCALE_L), ellipse(0.3, -0.3, 0.07, 0.11, SCALE_L)], {
      z: 1,
      pivot: [0, -0.4],
      anim: anim({
        run: { rot: [0.35, 16] },
        happy: { y: [-0.18, 12], rot: [0.3, 12] },
        attack: { rot: [0.5, 18] },
        idle: { rot: [0.04, 3] },
      }),
    }),
    part(twig(0.34, -0.26, 0.5), {
      z: 3,
      pivot: [0.34, -0.26],
      anim: anim({
        idle: { rot: [0.05, 3] },
        attack: { rot: [1.3, 20] },
        run: { rot: [0.2, 16] },
        happy: { rot: [0.4, 12] },
      }),
    }),
    part(
      [
        ellipse(0, -0.66, 0.26, 0.22, SCALE),
        ellipse(-0.18, -0.77, 0.09, 0.05, SCALE_L, null),
        poly([-0.14, -0.78, -0.08, -0.9, -0.02, -0.8], SCALE_D, OUT, true, 0.03),
        poly([0.14, -0.78, 0.08, -0.9, 0.02, -0.8], SCALE_D, OUT, true, 0.03),
        ellipse(0, -0.58, 0.14, 0.1, BELLY),
        ellipse(0, -0.62, 0.04, 0.03, "#5a3a2a", null),
      ],
      { z: 1, pivot: [0, -0.5], anim: anim(HERO_HEAD) },
    ),
    rider(
      [
        eye(-0.1, -0.7, 0.085),
        eye(0.1, -0.7, 0.085),
        ellipse(-0.19, -0.6, 0.04, 0.025, "#ff9ec2", null),
        ellipse(0.19, -0.6, 0.04, 0.025, "#ff9ec2", null),
        line([-0.04, -0.56, 0, -0.53, 0.04, -0.56], "#7a3b2e", 0.025),
      ],
      -0.5,
      HERO_HEAD,
      2,
    ),
    part(
      [
        ellipse(0, -0.48, 0.2, 0.06, "$tint"),
        poly([0.08, -0.46, 0.2, -0.34, 0.12, -0.32, 0.04, -0.42], "$tint", OUT, true, 0.03),
      ],
      {
        z: 2,
        pivot: [0.1, -0.46],
        anim: anim({
          idle: { rot: [0.06, 3] },
          run: { rot: [0.3, 14] },
          happy: { rot: [0.3, 12] },
        }),
      },
    ),
    feet(-0.04, 0.14, 0.1, 0.06, SCALE_D, 0.06),
  ],
  { tint: TANSY_TINT, shadow: true },
);

add(
  "tansy-up",
  [0.4, 0.9],
  [
    part([ellipse(0, -0.2, 0.12, 0.12, SCALE), ellipse(0, -0.22, 0.06, 0.07, SCALE_L, null)], {
      z: 3,
      pivot: [0, -0.1],
      anim: anim({ idle: { x: [0.09, 2.5] }, run: { x: [0.16, 14] }, happy: { x: [0.16, 12] } }),
    }),
    body([
      ellipse(0, -0.34, 0.33, 0.3, SCALE),
      ...scaleDots(0, -0.52, 4, 0.15),
      ellipse(0, -0.2, 0.2, 0.1, SCALE_L, null),
    ]),
    part(
      [
        ellipse(0, -0.66, 0.26, 0.22, SCALE),
        ...scaleDots(0, -0.74, 2, 0.12),
        poly([-0.14, -0.78, -0.08, -0.9, -0.02, -0.8], SCALE_D, OUT, true, 0.03),
        poly([0.14, -0.78, 0.08, -0.9, 0.02, -0.8], SCALE_D, OUT, true, 0.03),
      ],
      { z: 1, pivot: [0, -0.5], anim: anim(HERO_HEAD) },
    ),
    part(
      [
        ellipse(0, -0.48, 0.2, 0.06, "$tint"),
        poly([-0.1, -0.48, -0.16, -0.34, -0.06, -0.36], "$tint", OUT, true, 0.03),
      ],
      {
        z: 2,
        pivot: [-0.1, -0.46],
        anim: anim({ idle: { rot: [0.06, 3] }, run: { rot: [0.3, 14] } }),
      },
    ),
    part([ellipse(-0.3, -0.3, 0.07, 0.11, SCALE_L), ellipse(0.3, -0.3, 0.07, 0.11, SCALE_L)], {
      z: 1,
      pivot: [0, -0.4],
      anim: anim({
        run: { rot: [0.35, 16] },
        happy: { y: [-0.18, 12] },
        attack: { rot: [0.5, 18] },
      }),
    }),
    part(twig(0.2, -0.5, -0.2), {
      z: -1,
      pivot: [0.2, -0.5],
      anim: anim({ attack: { rot: [1.3, 20] }, run: { rot: [0.2, 16] } }),
    }),
    feet(-0.04, 0.14, 0.1, 0.06, SCALE_D, 0.06),
  ],
  { tint: TANSY_TINT, shadow: true },
);

add(
  "tansy-side",
  [0.45, 0.9],
  [
    part(
      [
        poly([-0.2, -0.14, -0.46, -0.1, -0.44, -0.04, -0.2, -0.06], SCALE, OUT, true, 0.04),
        ellipse(-0.42, -0.08, 0.04, 0.03, SCALE_L, null),
      ],
      {
        z: -2,
        pivot: [-0.2, -0.1],
        anim: anim({
          idle: { rot: [0.1, 2.5] },
          run: { rot: [0.25, 14] },
          happy: { rot: [0.3, 12] },
        }),
      },
    ),
    body([
      ellipse(-0.02, -0.34, 0.34, 0.28, SCALE),
      ellipse(0.04, -0.26, 0.2, 0.17, BELLY, null),
      ...scaleDots(-0.1, -0.52, 2, 0.14),
      ellipse(-0.14, -0.38, 0.1, 0.1, SCALE_D, null),
    ]),
    part(
      [
        ellipse(0.2, -0.62, 0.24, 0.2, SCALE),
        poly([0.34, -0.58, 0.55, -0.52, 0.46, -0.44, 0.3, -0.46], SCALE_L, OUT, true, 0.04),
        circle(0.54, -0.52, 0.03, "#5a3a2a", null),
        poly([0.06, -0.74, 0.1, -0.88, 0.18, -0.78], SCALE_D, OUT, true, 0.03),
      ],
      { z: 1, pivot: [0.1, -0.5], anim: anim(HERO_HEAD) },
    ),
    rider(
      [eye(0.3, -0.68, 0.085), ellipse(0.34, -0.55, 0.04, 0.025, "#ff9ec2", null)],
      -0.5,
      HERO_HEAD,
      2,
    ),
    part(
      [
        ellipse(0.04, -0.48, 0.14, 0.06, "$tint"),
        poly([-0.04, -0.46, -0.2, -0.38, -0.12, -0.34, 0, -0.42], "$tint", OUT, true, 0.03),
      ],
      {
        z: 2,
        pivot: [0, -0.46],
        anim: anim({
          idle: { rot: [0.06, 3] },
          run: { rot: [0.3, 14] },
          happy: { rot: [0.3, 12] },
        }),
      },
    ),
    part([ellipse(0.12, -0.3, 0.07, 0.1, SCALE_L)], {
      z: 3,
      pivot: [0.12, -0.4],
      anim: anim({
        run: { rot: [0.5, 16] },
        happy: { y: [-0.18, 12] },
        attack: { rot: [0.4, 18] },
      }),
    }),
    part(twig(0.4, -0.3, 1.2), {
      z: 3,
      pivot: [0.2, -0.3],
      anim: anim({
        idle: { rot: [0.05, 3] },
        attack: { rot: [0.9, 20] },
        run: { rot: [0.15, 16] },
      }),
    }),
    part([ellipse(-0.12, -0.04, 0.1, 0.06, SCALE_D), ellipse(0.16, -0.04, 0.1, 0.06, SCALE_D)], {
      z: 2,
      anim: anim({ run: { x: [0.12, 16], y: [0.04, 16] }, happy: { y: [0.1, 12] } }),
    }),
  ],
  { tint: TANSY_TINT, shadow: true },
);

// ---- NPCs --------------------------------------------------------------------------------------
add(
  "hollis",
  [0.45, 0.9],
  [
    body(
      [
        ellipse(0, -0.34, 0.36, 0.33, "#c9a36b"),
        ellipse(0, -0.3, 0.2, 0.24, "#fff1d6", null),
        ...[-0.08, 0.08].flatMap((x) =>
          [0.4, 0.32, 0.24].map((y) => circle(x, -y, 0.03, "#c9a36b", null)),
        ),
        poly(
          [-0.38, -0.2, 0, -0.36, 0.38, -0.2, 0.3, -0.06, -0.3, -0.06],
          "#9a8ad8",
          OUT,
          true,
          0.04,
        ),
        line([-0.3, -0.12, 0.3, -0.12], "#ffd24a", 0.03),
      ],
      { idle: { sy: [0.02, 2.5], y: [0.008, 2.5] } },
    ),
    part(
      [
        poly([-0.34, -0.56, -0.44, -0.74, -0.34, -0.74, -0.22, -0.66], "#c9a36b", OUT, true, 0.03),
        poly([0.34, -0.56, 0.44, -0.74, 0.34, -0.74, 0.22, -0.66], "#c9a36b", OUT, true, 0.03),
        ellipse(0, -0.62, 0.34, 0.3, "#fff1d6"),
        ellipse(-0.2, -0.78, 0.1, 0.06, "#c9a36b", null),
        ellipse(0.2, -0.78, 0.1, 0.06, "#c9a36b", null),
        ellipse(0, -0.84, 0.14, 0.05, "#c9a36b", null),
        poly([-0.04, -0.6, 0.04, -0.6, 0, -0.5], "#f0a830", OUT, true, 0.03),
      ],
      {
        z: 1,
        pivot: [0, -0.5],
        anim: anim({
          idle: { rot: [0.03, 1.8] },
          happy: { y: [0.08, 12] },
          hurt: { rot: [0.2, 30] },
        }),
      },
    ),
    rider(
      [
        circle(-0.14, -0.66, 0.13, "#fff8c0", "#8a5a2a", 0.035),
        circle(0.14, -0.66, 0.13, "#fff8c0", "#8a5a2a", 0.035),
        eye(-0.14, -0.66, 0.085),
        eye(0.14, -0.66, 0.085),
        line([-0.01, -0.66, 0.01, -0.66], "#8a5a2a", 0.035),
      ],
      -0.5,
      {},
      2,
    ),
    part(
      [ellipse(-0.36, -0.3, 0.08, 0.16, "#c9a36b"), ellipse(0.36, -0.3, 0.08, 0.16, "#c9a36b")],
      {
        z: 1,
        pivot: [0, -0.4],
        anim: anim({ idle: { rot: [0.03, 2] }, happy: { y: [-0.15, 12], rot: [0.25, 12] } }),
      },
    ),
    feet(-0.04, 0.12, 0.09, 0.05, "#f0a830"),
  ],
  { shadow: true },
);

add(
  "burdock",
  [0.6, 1.0],
  [
    part(
      [
        rect(-0.5, -0.86, 0.5, 0.56, "#8a5a3a", 0.08),
        rect(-0.45, -0.8, 0.4, 0.12, "#a8703e", 0.04, null),
        circle(-0.34, -0.96, 0.13, "#c97a4a"),
        ellipse(-0.1, -1.0, 0.12, 0.1, "#5fa8c9"),
        rect(-0.46, -1.1, 0.22, 0.14, "#d8b060", 0.03),
        circle(-0.2, -0.92, 0.04, "#ffd24a", null),
        line([-0.42, -0.5, 0, -0.5], "#5a3a22", 0.05),
      ],
      {
        z: -1,
        pivot: [-0.2, -0.3],
        anim: anim({
          idle: { rot: [0.02, 2.5] },
          run: { rot: [0.05, 12], y: [0.03, 16] },
          happy: { rot: [0.06, 12] },
        }),
      },
    ),
    body([
      ellipse(0.06, -0.34, 0.34, 0.3, "#8a6a5a"),
      ellipse(0.12, -0.28, 0.2, 0.18, "#f0d8b8", null),
      ...[-0.12, 0, 0.12, 0.22].map((x, i) =>
        poly(
          [x - 0.04, -0.54, x + 0.02, -0.72 + i * 0.02, x + 0.08, -0.54],
          "#5a4a6a",
          OUT,
          true,
          0.025,
        ),
      ),
    ]),
    part(
      [
        ellipse(0.12, -0.6, 0.24, 0.2, "#c9a88a"),
        ellipse(0.28, -0.56, 0.12, 0.09, "#f0d8b8"),
        circle(0.38, -0.58, 0.04, OUT, null),
        poly([0.0, -0.72, 0.04, -0.9, 0.12, -0.76], "#5a4a6a", OUT, true, 0.025),
        poly([0.1, -0.78, 0.18, -0.92, 0.22, -0.78], "#5a4a6a", OUT, true, 0.025),
      ],
      {
        z: 1,
        pivot: [0.1, -0.45],
        anim: anim({
          idle: { y: [0.01, 3] },
          happy: { y: [0.1, 12] },
          run: { y: [0.05, 16] },
          hurt: { rot: [0.2, 30] },
        }),
      },
    ),
    rider([eye(0.18, -0.64, 0.07), eye(0.3, -0.64, 0.06)], -0.45, {}, 2),
    feet(-0.04, 0.1, 0.1, 0.06, "#5a4a3a"),
  ],
  { shadow: true },
);

const otter = (id: string, coat: string, coatD: string, fur: string, furD: string, ph: number) =>
  add(
    id,
    [0.35, 0.75],
    [
      part([ellipse(-0.3, -0.12, 0.16, 0.07, furD)], {
        z: -1,
        pivot: [-0.2, -0.12],
        anim: anim({
          idle: { rot: [0.12, 2.5 + ph] },
          run: { rot: [0.3, 14] },
          happy: { rot: [0.4, 12] },
        }),
      }),
      body([
        ellipse(0, -0.28, 0.3, 0.27, coat),
        rect(-0.1, -0.4, 0.2, 0.2, "#fff0c2", 0.05, null),
        line([0, -0.52, 0, -0.1], coatD, 0.04),
        circle(0, -0.34, 0.025, coatD, null),
        circle(0, -0.24, 0.025, coatD, null),
        ellipse(0, -0.5, 0.28, 0.06, coatD),
      ]),
      part(
        [
          ellipse(0, -0.6, 0.23, 0.2, fur),
          ellipse(0, -0.55, 0.13, 0.09, "#f0e0c8"),
          circle(-0.18, -0.74, 0.06, furD),
          circle(0.18, -0.74, 0.06, furD),
          ellipse(0, -0.6, 0.04, 0.03, "#3a2a2a", null),
          line([-0.2, -0.56, -0.3, -0.58], OUT, 0.02),
          line([0.2, -0.56, 0.3, -0.58], OUT, 0.02),
          poly(
            [-0.26, -0.72, 0, -0.9, 0.26, -0.72, 0.2, -0.66, -0.2, -0.66],
            coat,
            OUT,
            true,
            0.04,
          ),
        ],
        {
          z: 1,
          pivot: [0, -0.45],
          anim: anim({
            idle: { y: [0.012, 3 + ph] },
            happy: { y: [0.1, 12] },
            run: { y: [0.05, 16] },
            hurt: { rot: [0.2, 30] },
          }),
        },
      ),
      rider([eye(-0.09, -0.64, 0.06), eye(0.09, -0.64, 0.06)], -0.45, {}, 2),
      part([ellipse(-0.28, -0.26, 0.06, 0.1, fur), ellipse(0.28, -0.26, 0.06, 0.1, fur)], {
        z: 1,
        pivot: [0, -0.4],
        anim: anim({
          happy: { y: [-0.15, 12], rot: [0.3, 12] },
          idle: { rot: [0.04, 3 + ph] },
        }),
      }),
      feet(-0.04, 0.1, 0.09, 0.05, furD),
    ],
    { shadow: true },
  );
otter("pim", "#ffd84a", "#d8a820", "#9a6a42", "#6a4426", 0);
otter("posy", "#58b85a", "#378a3c", "#a07048", "#6a4426", 1.3);

add(
  "mother-quack",
  [0.45, 0.8],
  [
    part([poly([-0.34, -0.3, -0.5, -0.4, -0.4, -0.2], "#fff4c0", OUT, true, 0.04)], {
      z: -1,
      pivot: [-0.3, -0.3],
      anim: anim({ idle: { rot: [0.1, 3] }, run: { rot: [0.2, 14] } }),
    }),
    body([
      ellipse(0, -0.3, 0.36, 0.28, "#fff4c0"),
      ellipse(-0.1, -0.4, 0.15, 0.1, "#ffffff", null),
      ellipse(0.0, -0.28, 0.22, 0.12, "#f0d890", null),
    ]),
    part(
      [
        ellipse(0.1, -0.64, 0.2, 0.18, "#fff4c0"),
        ellipse(0.3, -0.58, 0.14, 0.07, "#f0a830"),
        ellipse(0.28, -0.8, 0.12, 0.08, "#58b85a"),
      ],
      {
        z: 1,
        pivot: [0.05, -0.5],
        anim: anim({
          idle: { y: [0.012, 3] },
          happy: { y: [0.1, 12] },
          run: { y: [0.05, 16], rot: [0.06, 8] },
          hurt: { rot: [0.2, 30] },
        }),
      },
    ),
    rider([eye(0.12, -0.68, 0.06)], -0.5, {}, 2),
    part(
      [
        rect(0.18, -0.34, 0.3, 0.2, "#c98a4a", 0.04),
        line([0.2, -0.28, 0.46, -0.28], "#8a5a2a", 0.03),
        line([0.2, -0.22, 0.46, -0.22], "#8a5a2a", 0.03),
        line([0.2, -0.34, 0.26, -0.5, 0.42, -0.5, 0.46, -0.34], "#8a5a2a", 0.04),
        circle(0.28, -0.38, 0.05, "#ffd84a", null),
        circle(0.38, -0.37, 0.05, "#ffd84a", null),
      ],
      {
        z: 2,
        pivot: [0.3, -0.3],
        anim: anim({
          idle: { rot: [0.03, 3] },
          run: { rot: [0.08, 14] },
          happy: { rot: [0.1, 12] },
        }),
      },
    ),
    feet(-0.04, 0.12, 0.09, 0.05, "#f0a830"),
  ],
  { shadow: true },
);

add(
  "duckling",
  [0.2, 0.4],
  [
    body([
      ellipse(0, -0.15, 0.17, 0.14, "#ffe860"),
      ellipse(-0.04, -0.2, 0.06, 0.04, "#fff6b0", null),
    ]),
    part(
      [
        circle(0.04, -0.33, 0.11, "#ffe860"),
        ellipse(0.14, -0.3, 0.06, 0.03, "#f0a830"),
        circle(0.0, -0.4, 0.03, "#ffe860", null),
      ],
      {
        z: 1,
        pivot: [0, -0.25],
        anim: anim({ idle: { y: [0.01, 3] }, happy: { y: [0.06, 12] }, run: { y: [0.03, 18] } }),
      },
    ),
    rider([eye(0.06, -0.35, 0.04)], -0.25, {}, 2),
    feet(-0.02, 0.07, 0.05, 0.03, "#f0a830", 0.04),
  ],
  { shadow: true },
);

add(
  "ottoline",
  [0.4, 1.3],
  [
    part(
      [
        line([0.34, 0, 0.34, -1.35], "#8a5a3a", 0.07),
        line([0.34, 0, 0.34, -1.35], "#b98a5a", 0.03),
        ellipse(0.34, -1.38, 0.05, 0.05, "#58b8c9"),
      ],
      {
        z: 3,
        pivot: [0.34, -0.5],
        anim: anim({
          idle: { rot: [0.02, 2] },
          run: { rot: [0.05, 10] },
          happy: { rot: [0.1, 8] },
        }),
      },
    ),
    part([
      line([-0.1, -0.1, -0.1, -0.5], "#e0a830", 0.05),
      line([0.1, -0.1, 0.1, -0.5], "#e0a830", 0.05),
    ]),
    body(
      [
        ellipse(0, -0.64, 0.24, 0.32, "#9ab8c8"),
        ellipse(0.02, -0.6, 0.14, 0.22, "#e8f0f4", null),
        poly(
          [-0.26, -0.66, 0, -0.5, 0.26, -0.66, 0.2, -0.28, -0.2, -0.28],
          "#e8864a",
          OUT,
          true,
          0.04,
        ),
        line([-0.18, -0.4, 0.18, -0.4], "#ffd84a", 0.03),
      ],
      { idle: { sy: [0.015, 2.5], y: [0.008, 2.5] } },
    ),
    part(
      [
        line([0, -0.9, 0.02, -1.14], "#9ab8c8", 0.12),
        line([0, -0.9, 0.02, -1.14], "#c8dce6", 0.04),
        ellipse(0.04, -1.2, 0.14, 0.12, "#e8f0f4"),
        poly([0.14, -1.22, 0.46, -1.16, 0.14, -1.14], "#f0b830", OUT, true, 0.035),
        poly([-0.06, -1.3, -0.2, -1.46, -0.04, -1.34], "#2b2140", OUT, true, 0.02),
      ],
      {
        z: 1,
        pivot: [0, -0.9],
        anim: anim({
          idle: { rot: [0.04, 2] },
          happy: { y: [0.08, 12] },
          run: { rot: [0.05, 12] },
          hurt: { rot: [0.2, 30] },
        }),
      },
    ),
    rider([eye(0.06, -1.22, 0.05)], -0.9, {}, 2),
  ],
  { shadow: true },
);

add(
  "whirl",
  [0.5, 1.0],
  [
    part(
      [
        line(spiral(0, -0.55, 0.46, 2.2, 0), "#c8ecf6", 0.09),
        line(spiral(0, -0.55, 0.4, 2.2, 3.1), "#9ad8ee", 0.06),
        line(spiral(0, -0.55, 0.34, 1.8, 1.5), "#e8f8ff", 0.04),
      ],
      {
        z: -1,
        pivot: [0, -0.55],
        anim: anim({
          idle: { rot: [0.5, 1.2] },
          run: { rot: [1.2, 5] },
          attack: { rot: [1.5, 8] },
          special: { rot: [2.0, 10] },
          happy: { rot: [0.9, 4] },
        }),
      },
    ),
    body(
      [
        ellipse(0, -0.55, 0.3, 0.3, "#e8f8ff", "#8ac8e0", 0.045),
        ellipse(-0.1, -0.68, 0.1, 0.06, "#ffffff", null),
        ...smile(-0.46, 0.17, 0.05),
      ],
      { idle: { sy: [0.03, 2], sx: [0.02, 2] } },
    ),
    rider([eye(-0.1, -0.58, 0.075), eye(0.1, -0.58, 0.075)], -0.5, {}, 2),
    part(
      [
        line([-0.1, 0.0, -0.2, -0.1], "#c8ecf6", 0.05),
        line([0.1, 0.0, 0.2, -0.1], "#c8ecf6", 0.05),
      ],
      { anim: anim({ idle: { x: [0.05, 3] }, run: { x: [0.1, 12] } }) },
    ),
  ],
  { float: 0.12, shadow: true },
);

// ---- enemies -----------------------------------------------------------------------------------
add(
  "mudbug",
  [0.4, 0.7],
  [
    part(
      [
        line([-0.3, -0.1, -0.4, -0.02], "#4a3220", 0.05),
        line([0.3, -0.1, 0.4, -0.02], "#4a3220", 0.05),
        line([-0.3, -0.24, -0.42, -0.2], "#4a3220", 0.05),
        line([0.3, -0.24, 0.42, -0.2], "#4a3220", 0.05),
      ],
      { z: -1, anim: anim({ run: { y: [0.04, 18] }, idle: { y: [0.01, 3] } }) },
    ),
    body(
      [
        ellipse(0, -0.34, 0.4, 0.32, "#8a5a38"),
        line([0, -0.62, 0, -0.1], "#5a3a22", 0.04),
        ellipse(-0.18, -0.5, 0.12, 0.07, "#c08a5a", null),
        circle(0.2, -0.28, 0.07, "#a8703e", "#5a3a22", 0.025),
        circle(-0.2, -0.24, 0.05, "#a8703e", "#5a3a22", 0.025),
      ],
      { special: { sy: [-0.14, 12], sx: [0.1, 12] } },
    ),
    part([ellipse(0, -0.22, 0.2, 0.15, "#6a4428")], {
      z: 1,
      anim: anim({ run: { x: [0.04, 14] } }),
    }),
    rider([eye(-0.1, -0.28, 0.07), eye(0.1, -0.28, 0.07), ...angryBrows(-0.28, 0.1)], -0.2, {}, 2),
  ],
  { shadow: true },
);

add(
  "thistle",
  [0.4, 0.8],
  [
    body(
      [
        ...Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          const cy = -0.4;
          return poly(
            [
              Math.cos(a - 0.2) * 0.3,
              cy + Math.sin(a - 0.2) * 0.28,
              Math.cos(a) * 0.5,
              cy + Math.sin(a) * 0.46,
              Math.cos(a + 0.2) * 0.3,
              cy + Math.sin(a + 0.2) * 0.28,
            ],
            "#a86ad0",
            OUT,
            true,
            0.03,
          );
        }),
        circle(0, -0.4, 0.3, "#8a4fb8"),
        ellipse(-0.1, -0.52, 0.1, 0.06, "#c898e8", null),
      ],
      {
        run: { y: [0.06, 14], rot: [0.3, 10] },
        idle: { sy: [0.04, 4], sx: [0.03, 4] },
        special: { sx: [0.12, 14], sy: [0.12, 14] },
      },
    ),
    part(
      [
        ellipse(0, -0.64, 0.12, 0.07, "#58b85a"),
        poly([-0.1, -0.66, -0.02, -0.82, 0.02, -0.66], "#e8508a", OUT, true, 0.025),
        poly([0.0, -0.66, 0.06, -0.84, 0.12, -0.66], "#e8508a", OUT, true, 0.025),
      ],
      {
        z: 1,
        pivot: [0, -0.6],
        anim: anim({ idle: { rot: [0.06, 3] }, run: { rot: [0.15, 14] } }),
      },
    ),
    rider([eye(-0.1, -0.4, 0.07), eye(0.1, -0.4, 0.07), ...angryBrows(-0.4, 0.1)], -0.4, {}, 2),
  ],
  { shadow: true },
);

add(
  "hopper",
  [0.4, 0.7],
  [
    part(
      [ellipse(-0.26, -0.08, 0.14, 0.07, "#4a9a3a"), ellipse(0.26, -0.08, 0.14, 0.07, "#4a9a3a")],
      {
        z: 1,
        anim: anim({ run: { y: [-0.08, 8] }, special: { y: [0.04, 14] } }),
      },
    ),
    body(
      [
        ellipse(0, -0.3, 0.36, 0.26, "#6cc45a"),
        ellipse(0, -0.22, 0.22, 0.14, "#d8f0a0", null),
        ellipse(-0.14, -0.42, 0.1, 0.05, "#a0e888", null),
        circle(-0.1, -0.2, 0.025, "#4a9a3a", null),
        circle(0.1, -0.34, 0.025, "#4a9a3a", null),
      ],
      { run: { y: [0.1, 8], sy: [0.1, 8] }, special: { sy: [-0.2, 14], sx: [0.12, 14] } },
    ),
    part(
      [
        circle(-0.18, -0.52, 0.12, "#6cc45a"),
        circle(0.18, -0.52, 0.12, "#6cc45a"),
        line([-0.16, -0.34, 0, -0.3, 0.16, -0.34], "#3a6a2a", 0.03),
      ],
      {
        z: 1,
        pivot: [0, -0.4],
        anim: anim({ idle: { y: [0.01, 3] }, run: { y: [0.1, 8] }, hurt: { rot: [0.2, 30] } }),
      },
    ),
    rider([eye(-0.18, -0.54, 0.075), eye(0.18, -0.54, 0.075)], -0.4, { run: { y: [0.1, 8] } }, 2),
  ],
  { shadow: true },
);

add(
  "burrower",
  [0.5, 0.75],
  [
    part(
      [
        ellipse(0, -0.12, 0.5, 0.2, "#7a5434"),
        ellipse(-0.1, -0.2, 0.2, 0.08, "#9a7048", null),
        circle(0.3, -0.12, 0.05, "#5a3a22", null),
        circle(-0.34, -0.1, 0.04, "#5a3a22", null),
      ],
      { z: 2 },
    ),
    body(
      [
        ellipse(0, -0.4, 0.26, 0.3, "#6a5a6a"),
        ellipse(0, -0.5, 0.18, 0.12, "#8a7a8a", null),
        ellipse(0, -0.28, 0.1, 0.07, "#ffb8c0"),
        ellipse(0, -0.34, 0.04, 0.03, "#c05a6a", null),
      ],
      {
        idle: { y: [0.03, 3] },
        run: { y: [0.06, 14] },
        special: { y: [-0.12, 10] },
        sleep: { sy: [0.04, 2], hold: 0.25 },
      },
      { z: 1 },
    ),
    part([ellipse(-0.3, -0.18, 0.1, 0.06, "#ffb8c0"), ellipse(0.3, -0.18, 0.1, 0.06, "#ffb8c0")], {
      z: 3,
      anim: anim({
        run: { x: [0.05, 14] },
        special: { y: [-0.06, 10] },
        attack: { rot: [0.3, 16] },
      }),
    }),
    rider(
      [eye(-0.1, -0.46, 0.06), eye(0.1, -0.46, 0.06)],
      -0.4,
      { idle: { y: [0.03, 3] }, special: { y: [-0.12, 10] } },
      1.5,
    ),
  ],
  { shadow: true },
);

add(
  "snapper",
  [0.45, 0.7],
  [
    part([ellipse(-0.3, -0.14, 0.1, 0.07, "#c83a3a"), ellipse(0.3, -0.14, 0.1, 0.07, "#c83a3a")], {
      z: -1,
      anim: anim({ run: { x: [0.06, 14] } }),
    }),
    body(
      [
        ellipse(0, -0.34, 0.4, 0.3, "#e0523c"),
        ellipse(0, -0.44, 0.3, 0.16, "#f07a5a", null),
        ellipse(-0.12, -0.5, 0.1, 0.05, "#ffb090", null),
        line([-0.28, -0.3, -0.1, -0.2], "#a02a2a", 0.03),
        line([0.28, -0.3, 0.1, -0.2], "#a02a2a", 0.03),
      ],
      { run: { y: [0.04, 18], rot: [0.04, 10] }, special: { sy: [0.08, 14] } },
    ),
    part(
      [
        poly([-0.4, -0.3, -0.54, -0.6, -0.36, -0.52, -0.24, -0.44], "#c83a3a", OUT, true, 0.04),
        poly([0.4, -0.3, 0.54, -0.6, 0.36, -0.52, 0.24, -0.44], "#c83a3a", OUT, true, 0.04),
      ],
      {
        z: 2,
        pivot: [0, -0.3],
        anim: anim({
          idle: { rot: [0.06, 3] },
          run: { rot: [0.15, 14] },
          attack: { rot: [0.3, 16] },
          special: { rot: [0.35, 20] },
        }),
      },
    ),
    part(
      [
        line([-0.1, -0.62, -0.1, -0.74], "#a02a2a", 0.04),
        line([0.1, -0.62, 0.1, -0.74], "#a02a2a", 0.04),
      ],
      {
        z: 1,
      },
    ),
    rider([eye(-0.1, -0.76, 0.06), eye(0.1, -0.76, 0.06)], -0.4, {}, 2),
  ],
  { shadow: true },
);

add(
  "gull",
  [0.5, 0.7],
  [
    part(
      [
        poly([-0.1, -0.4, -0.7, -0.64, -0.5, -0.36, -0.1, -0.3], "#ffffff", OUT, true, 0.04),
        line([-0.4, -0.5, -0.66, -0.62], "#8a96a8", 0.03),
      ],
      {
        z: -1,
        pivot: [-0.1, -0.38],
        anim: anim({
          idle: { rot: [0.35, 8] },
          run: { rot: [0.5, 12] },
          attack: { rot: [0.6, 18] },
          hurt: { rot: [0.3, 30] },
        }),
      },
    ),
    part(
      [
        poly([0.1, -0.4, 0.7, -0.64, 0.5, -0.36, 0.1, -0.3], "#ffffff", OUT, true, 0.04),
        line([0.4, -0.5, 0.66, -0.62], "#8a96a8", 0.03),
      ],
      {
        z: 2,
        pivot: [0.1, -0.38],
        anim: anim({
          idle: { rot: [-0.35, 8] },
          run: { rot: [-0.5, 12] },
          attack: { rot: [-0.6, 18] },
          hurt: { rot: [-0.3, 30] },
        }),
      },
    ),
    body([
      ellipse(0, -0.34, 0.26, 0.22, "#ffffff"),
      ellipse(0.02, -0.28, 0.16, 0.1, "#e6ecf2", null),
      poly([-0.14, -0.26, -0.26, -0.14, -0.1, -0.2], "#c8d0dc", OUT, true, 0.03),
    ]),
    part(
      [
        circle(0.16, -0.54, 0.14, "#ffffff"),
        poly([0.26, -0.56, 0.46, -0.5, 0.26, -0.48], "#f0a830", OUT, true, 0.03),
      ],
      {
        z: 1,
        pivot: [0.1, -0.44],
        anim: anim({
          idle: { y: [0.01, 3] },
          attack: { rot: [0.2, 16] },
          hurt: { rot: [0.2, 30] },
        }),
      },
    ),
    rider([eye(0.18, -0.58, 0.05), line([0.1, -0.68, 0.26, -0.64], OUT, 0.04)], -0.44, {}, 2),
  ],
  { float: 0.3, shadow: true },
);

add(
  "spitter",
  [0.4, 0.9],
  [
    body(
      [
        poly([-0.28, -0.4, -0.24, -0.04, 0.24, -0.04, 0.28, -0.4], "#c8693a", OUT, true, 0.05),
        rect(-0.32, -0.46, 0.64, 0.12, "#e0845a", 0.04),
        line([-0.16, -0.36, -0.14, -0.1], "#a8502a", 0.03),
      ],
      {
        idle: {},
        run: {},
        jump: {},
        fall: {},
        attack: {},
        special: {},
        hurt: { rot: [0.1, 30] },
        sleep: { hold: 0.05 },
        happy: { y: [0.05, 12] },
      },
    ),
    part(
      [
        poly([-0.04, -0.46, -0.1, -0.7, 0.1, -0.7, 0.04, -0.46], "#58b85a", OUT, true, 0.04),
        poly([-0.1, -0.56, -0.4, -0.66, -0.3, -0.5], "#6cc45a", OUT, true, 0.035),
        poly([0.1, -0.56, 0.4, -0.66, 0.3, -0.5], "#6cc45a", OUT, true, 0.035),
      ],
      {
        z: 1,
        pivot: [0, -0.46],
        anim: anim({
          idle: { rot: [0.05, 2.5] },
          run: { rot: [0.12, 10] },
          hurt: { rot: [0.3, 30] },
        }),
      },
    ),
    part(
      [
        circle(0, -0.84, 0.24, "#6cc45a"),
        ellipse(-0.08, -0.94, 0.1, 0.05, "#a0e888", null),
        ellipse(0.02, -0.76, 0.14, 0.1, "#c0283a"),
        ellipse(0.02, -0.74, 0.08, 0.05, "#7a1220", null),
      ],
      {
        z: 2,
        pivot: [0, -0.7],
        anim: anim({
          idle: { sy: [0.03, 3], rot: [0.04, 2.5] },
          run: { rot: [0.1, 12] },
          special: { sy: [0.14, 16], sx: [0.1, 16] },
          attack: { sx: [0.12, 18] },
          hurt: { rot: [0.3, 30] },
          sleep: { hold: 0.3 },
          happy: { y: [0.06, 12] },
        }),
      },
    ),
    rider([eye(-0.1, -0.9, 0.06), eye(0.12, -0.9, 0.06)], -0.7, {}, 3),
  ],
  { shadow: true },
);

add(
  "snowrunt",
  [0.4, 0.75],
  [
    body(
      [
        ellipse(0, -0.34, 0.38, 0.32, "#f4faff", "#6a9ac8", 0.05),
        ellipse(-0.14, -0.46, 0.12, 0.07, "#ffffff", null),
        ellipse(0.1, -0.2, 0.2, 0.1, "#d8ecfa", null),
        poly([-0.18, -0.64, -0.14, -0.76, -0.06, -0.64], "#f4faff", "#6a9ac8", true, 0.03),
        poly([0.18, -0.64, 0.14, -0.76, 0.06, -0.64], "#f4faff", "#6a9ac8", true, 0.03),
      ],
      { run: { y: [0.06, 18], rot: [0.12, 9] }, special: { sy: [-0.12, 14], sx: [0.1, 14] } },
    ),
    part(
      [
        circle(-0.36, -0.42, 0.11, "#e8564a"),
        circle(0.36, -0.42, 0.11, "#e8564a"),
        line([-0.3, -0.5, 0, -0.64, 0.3, -0.5], "#4a3a5a", 0.05),
        circle(-0.36, -0.46, 0.04, "#ff9a8a", null),
        circle(0.36, -0.46, 0.04, "#ff9a8a", null),
      ],
      {
        z: 2,
        pivot: [0, -0.4],
        anim: anim({
          run: { y: [0.05, 18], rot: [0.06, 9] },
          idle: { y: [0.01, 3] },
          hurt: { rot: [0.25, 30] },
          sleep: { hold: 0.25 },
          special: { y: [0.1, 14] },
        }),
      },
    ),
    rider(
      [
        eye(-0.1, -0.38, 0.07),
        eye(0.1, -0.38, 0.07),
        ellipse(0, -0.3, 0.04, 0.03, "#e8864a", null),
        ...angryBrows(-0.38, 0.1),
      ],
      -0.3,
      {},
      2,
    ),
    feet(-0.04, 0.14, 0.08, 0.05, "#6a9ac8", 0.06),
  ],
  { shadow: true },
);

add(
  "wisp",
  [0.3, 0.7],
  [
    part(
      [
        poly(
          [0, -0.78, -0.2, -0.46, -0.24, -0.24, 0, -0.1, 0.24, -0.24, 0.2, -0.46],
          "#4a8aff",
          OUT,
          true,
          0.045,
        ),
        poly(
          [0, -0.6, -0.1, -0.4, -0.12, -0.26, 0, -0.18, 0.12, -0.26, 0.1, -0.4],
          "#8ac8ff",
          null,
        ),
        circle(0, -0.3, 0.07, "#e0f4ff", null),
      ],
      {
        pivot: [0, -0.1],
        anim: anim({
          idle: { sx: [0.1, 5], sy: [0.08, 7], rot: [0.04, 4] },
          run: { sx: [0.12, 10], sy: [0.1, 12], rot: [0.1, 8] },
          hurt: { rot: [0.3, 30] },
          special: { sx: [0.2, 16], sy: [0.2, 16] },
          sleep: { sy: [0.05, 2], hold: 0.2 },
          happy: { y: [0.1, 12] },
        }),
      },
    ),
    part(
      [
        poly([-0.1, -0.74, -0.14, -0.9, -0.04, -0.78], "#8ac8ff", OUT, true, 0.03),
        poly([0.1, -0.7, 0.18, -0.84, 0.06, -0.74], "#8ac8ff", OUT, true, 0.03),
      ],
      {
        z: -1,
        pivot: [0, -0.7],
        anim: anim({ idle: { rot: [0.2, 6] }, run: { rot: [0.3, 10] } }),
      },
    ),
    rider(
      [
        eye(-0.08, -0.4, 0.06),
        eye(0.08, -0.4, 0.06),
        line([-0.04, -0.28, 0.04, -0.28], "#2a3a8a", 0.025),
      ],
      -0.3,
      {},
      2,
    ),
  ],
  { float: 0.2, shadow: true },
);

// ---- bosses ------------------------------------------------------------------------------------
add(
  "grumblebud",
  [1.1, 2.1],
  [
    part(
      [
        poly([-0.1, 0, -0.2, -0.9, 0.2, -0.9, 0.1, 0], "#3f8a3a", OUT, true, 0.06),
        poly([-0.1, -0.5, -0.8, -0.62, -0.6, -0.38, -0.12, -0.34], "#58b85a", OUT, true, 0.05),
        poly([0.1, -0.4, 0.8, -0.5, 0.6, -0.26, 0.12, -0.24], "#58b85a", OUT, true, 0.05),
      ],
      { z: -1, anim: anim({ idle: { x: [0.02, 2] }, hurt: { rot: [0.05, 30] } }) },
    ),
    body(
      [
        circle(0, -1.4, 0.62, "#f6d9a0"),
        ellipse(-0.3, -1.12, 0.12, 0.07, "#ff9ec2", null),
        ellipse(0.3, -1.12, 0.12, 0.07, "#ff9ec2", null),
        line([-0.14, -1.04, 0, -0.96, 0.14, -1.04], "#7a3b2e", 0.04),
      ],
      {
        idle: { sy: [0.015, 2] },
        special: { sy: [0.03, 5] },
        hurt: { rot: [0.08, 30] },
        happy: { y: [0.08, 10] },
      },
    ),
    rider([eye(-0.24, -1.4, 0.13), eye(0.24, -1.4, 0.13)], -0.8, {}, 1),
    part(
      [
        poly([0, -0.8, -0.5, -1.4, -0.22, -2.0, 0, -2.1, 0.0, -1.2], "#a83a8a", OUT, true, 0.06),
        poly([-0.1, -1.0, -0.36, -1.4, -0.2, -1.8, -0.1, -1.4], "#d868b8", null),
      ],
      {
        z: 3,
        pivot: [-0.1, -0.8],
        anim: anim({
          idle: { rot: [0.02, 2] },
          attack: { rot: [0.08, 20] },
          special: { hold: -0.95 },
          happy: { hold: -1.0, rot: [0.05, 6] },
          hurt: { rot: [0.1, 30] },
        }),
      },
    ),
    part(
      [
        poly([0, -0.8, 0.5, -1.4, 0.22, -2.0, 0, -2.1, 0, -1.2], "#a83a8a", OUT, true, 0.06),
        poly([0.1, -1.0, 0.36, -1.4, 0.2, -1.8, 0.1, -1.4], "#d868b8", null),
      ],
      {
        z: 3,
        pivot: [0.1, -0.8],
        anim: anim({
          idle: { rot: [-0.02, 2] },
          attack: { rot: [-0.08, 20] },
          special: { hold: 0.95 },
          happy: { hold: 1.0, rot: [-0.05, 6] },
          hurt: { rot: [-0.1, 30] },
        }),
      },
    ),
    // a grumpy frown that shows only while the petals are closed
    part(
      [
        line([-0.3, -1.6, -0.1, -1.5], OUT, 0.06),
        line([0.3, -1.6, 0.1, -1.5], OUT, 0.06),
        poly([-0.25, -1.2, 0, -1.28, 0.25, -1.2, 0, -1.1], "#8a2a4a", OUT, true, 0.04),
      ],
      {
        z: 4,
        pivot: [0, -1.4],
        anim: anim({
          idle: { y: [0.01, 2] },
          attack: { y: [0.04, 20] },
          special: { y: [-0.2, 20] },
          happy: { y: [-0.2, 20] },
        }),
      },
    ),
  ],
  { shadow: true },
);

const TEETH = [-0.4, -0.2, 0, 0.2, 0.4];
add(
  "chalkjaw",
  [1.1, 1.7],
  [
    part(
      [
        poly([-0.9, -0.3, -1.1, -0.1, -0.7, -0.1], "#e0d8c0", OUT, true, 0.05),
        poly([0.9, -0.3, 1.1, -0.1, 0.7, -0.1], "#e0d8c0", OUT, true, 0.05),
      ],
      { z: -1, anim: anim({ run: { y: [0.03, 14] }, idle: { y: [0.01, 3] } }) },
    ),
    body([
      ellipse(0, -0.5, 0.9, 0.5, "#c8c0a8"),
      ellipse(0, -0.62, 0.62, 0.32, "#3a1a2a", null),
      ...TEETH.map((x) =>
        poly([x - 0.08, -0.4, x, -0.28, x + 0.08, -0.4], "#fffaea", OUT, true, 0.025),
      ),
    ]),
    part([ellipse(0, -0.7, 0.2, 0.12, "#ff7a8a", null)], {
      z: 0.5,
      anim: anim({ special: { y: [0.02, 10] } }),
    }),
    part(
      [
        ellipse(0, -1.1, 1.0, 0.6, "#e8e0c8"),
        ellipse(-0.4, -1.4, 0.3, 0.12, "#fffaea", null),
        line([0.3, -1.6, 0.5, -1.3, 0.4, -1.1], "#b0a888", 0.04),
        line([-0.6, -1.0, -0.4, -0.9], "#b0a888", 0.04),
        ...TEETH.map((x) =>
          poly([x - 0.08, -0.74, x, -0.88, x + 0.08, -0.74], "#fffaea", OUT, true, 0.025),
        ),
        eye(-0.32, -1.1, 0.16),
        eye(0.32, -1.1, 0.16),
        line([-0.5, -1.32, -0.14, -1.24], OUT, 0.07),
        line([0.5, -1.32, 0.14, -1.24], OUT, 0.07),
      ],
      {
        z: 2,
        pivot: [-0.9, -0.8],
        anim: anim({
          idle: { rot: [0.01, 2] },
          attack: { rot: [-0.08, 18], x: [0.03, 18] },
          special: { hold: -0.5, rot: [0.02, 6] },
          hurt: { rot: [0.05, 30] },
          happy: { hold: -0.1, y: [0.04, 10] },
          sleep: { hold: 0.05 },
        }),
      },
    ),
  ],
  { shadow: true },
);

add(
  "brinewhisker",
  [1.2, 1.8],
  [
    part(
      [
        ellipse(0, -0.1, 1.1, 0.26, "#58a8c8"),
        ellipse(0, -0.1, 0.8, 0.16, "#8ad0e8", "#e8fcff", 0.03),
      ],
      { z: 5, anim: anim({ idle: { sx: [0.03, 2] }, special: { sx: [0.06, 6] } }) },
    ),
    part(
      [
        ellipse(-0.9, -0.1, 0.14, 0.05, "#e8fcff", null),
        ellipse(0.9, -0.1, 0.14, 0.05, "#e8fcff", null),
      ],
      {
        z: 6,
        anim: anim({ idle: { x: [0.06, 3] } }),
      },
    ),
    body(
      [
        ellipse(0, -0.9, 0.82, 0.78, "#5a7a98"),
        ellipse(0, -0.7, 0.62, 0.5, "#a8c0d0", null),
        ellipse(-0.3, -1.3, 0.24, 0.1, "#8aa8c0", null),
        circle(-0.5, -0.7, 0.04, "#3a5068", null),
        circle(0.55, -0.6, 0.04, "#3a5068", null),
      ],
      {
        idle: { y: [0.04, 1.8] },
        attack: { y: [-0.1, 14] },
        special: { y: [-0.12, 3] },
        hurt: { rot: [0.08, 30] },
        sleep: { hold: 0.1 },
        happy: { y: [0.08, 10] },
      },
      { z: 1 },
    ),
    part([ellipse(0, -0.5, 0.5, 0.12, "#2a1a30", null), ellipse(0, -0.42, 0.52, 0.16, "#5a7a98")], {
      z: 2,
      pivot: [0, -0.5],
      anim: anim({
        idle: { y: [0.02, 2], sy: [0.1, 2] },
        special: { y: [0.14, 4], sy: [0.8, 0] },
        attack: { y: [0.05, 14] },
        hurt: { rot: [0.06, 30] },
      }),
    }),
    part(
      [
        line([-0.6, -0.6, -1.0, -0.5, -1.2, -0.7], "#2b2140", 0.06),
        line([-0.5, -0.5, -0.95, -0.34, -1.1, -0.2], "#2b2140", 0.05),
        line([0.6, -0.6, 1.0, -0.5, 1.2, -0.7], "#2b2140", 0.06),
        line([0.5, -0.5, 0.95, -0.34, 1.1, -0.2], "#2b2140", 0.05),
      ],
      {
        z: 3,
        pivot: [0, -0.55],
        anim: anim({
          idle: { rot: [0.04, 2.5] },
          attack: { rot: [0.1, 14] },
          special: { rot: [0.12, 8] },
        }),
      },
    ),
    rider(
      [
        circle(-0.34, -1.1, 0.19, "#fff6c0"),
        circle(0.34, -1.1, 0.19, "#fff6c0"),
        eye(-0.34, -1.1, 0.15),
        eye(0.34, -1.1, 0.15),
        ...angryBrows(-1.12, 0.34),
      ],
      -0.9,
      {
        idle: { y: [0.04, 1.8] },
        attack: { y: [-0.1, 14] },
        special: { y: [-0.12, 3] },
        happy: { y: [0.08, 10] },
      },
      3,
    ),
    part(
      [
        ellipse(-0.7, -0.14, 0.2, 0.06, "#c8f0ff", null),
        ellipse(0.7, -0.12, 0.2, 0.06, "#c8f0ff", null),
      ],
      {
        z: 7,
        anim: anim({ idle: { x: [0.08, 2] }, attack: { sx: [0.3, 12] } }),
      },
    ),
  ],
  { shadow: false },
);

add(
  "vanecrow",
  [0.9, 2.4],
  [
    part(
      [
        rect(-0.12, -1.9, 0.24, 1.9, "#4a4a5a", 0.04),
        rect(-0.5, -0.16, 1.0, 0.16, "#5a5a6a", 0.05),
        rect(-0.05, -1.8, 0.04, 1.6, "#8a8a9a", 0, null),
      ],
      { z: -1, anim: anim({ hurt: { rot: [0.02, 30] } }) },
    ),
    part(
      [
        line([-0.7, -1.4, 0.7, -1.4], "#4a4a5a", 0.07),
        circle(-0.7, -1.4, 0.07, "#e0b030"),
        circle(0.7, -1.4, 0.07, "#e0b030"),
        circle(0, -1.4, 0.1, "#e0b030"),
      ],
      {
        z: 1,
        pivot: [0, -1.4],
        anim: anim({
          idle: { sx: [0.9, 1.1] },
          attack: { sx: [1, 6] },
          special: { sx: [0.4, 2] },
          hurt: { rot: [0.05, 30] },
        }),
      },
    ),
    part(
      [
        poly([-1.0, -1.9, -0.2, -2.0, -0.2, -1.8], "#c83a3a", OUT, true, 0.05),
        line([-0.2, -1.9, 0.9, -1.9], "#3a3a4a", 0.08),
        poly([0.9, -1.9, 0.6, -2.1, 0.6, -1.7], "#3a3a4a", OUT, true, 0.04),
      ],
      {
        z: 1,
        pivot: [0, -1.9],
        anim: anim({
          idle: { sx: [0.9, 1.2] },
          attack: { sx: [1, 14] },
          special: { sx: [0.3, 3] },
          hurt: { sx: [1, 20] },
          happy: { sx: [0.3, 2] },
        }),
      },
    ),
    part(
      [
        ellipse(0, -2.12, 0.34, 0.26, "#3a3050"),
        ellipse(-0.1, -2.2, 0.14, 0.07, "#5a4e78", null),
        poly([-0.3, -2.1, -0.62, -2.0, -0.5, -2.16], "#2a2040", OUT, true, 0.04),
        circle(0.22, -2.3, 0.16, "#3a3050"),
        poly([0.3, -2.32, 0.52, -2.26, 0.3, -2.22], "#f0a830", OUT, true, 0.03),
        line([-0.08, -1.88, -0.08, -1.82], "#f0a830", 0.04),
        line([0.1, -1.88, 0.1, -1.82], "#f0a830", 0.04),
      ],
      {
        z: 2,
        pivot: [0, -1.9],
        anim: anim({
          idle: { y: [0.01, 3], rot: [0.03, 2.5] },
          attack: { rot: [0.1, 16] },
          special: { y: [0.1, 10], sy: [0.08, 10] },
          hurt: { rot: [0.25, 30] },
          happy: { y: [0.1, 10] },
        }),
      },
    ),
    rider(
      [eye(0.24, -2.33, 0.06)],
      -1.9,
      { attack: { rot: [0.1, 16] }, special: { y: [0.1, 10] } },
      3,
    ),
  ],
  { shadow: true },
);

add(
  "whirl-boss",
  [1.2, 2.2],
  [
    part(
      [
        line(spiral(0, -1.1, 1.1, 2.8, 0), "#6a7a9a", 0.18),
        line(spiral(0, -1.1, 1.0, 2.8, 2.1), "#9aaac8", 0.12),
        line(spiral(0, -1.1, 1.1, 2.4, 4.2), "#4a5a7a", 0.1),
        line(spiral(0, -1.1, 0.9, 2.0, 1.0), "#c8d8f0", 0.06),
      ],
      {
        z: -2,
        pivot: [0, -1.1],
        anim: anim({
          idle: { rot: [0.7, 1.5] },
          attack: { rot: [1.5, 6] },
          special: { rot: [0.4, 3] },
          hurt: { rot: [0.5, 24] },
          happy: { rot: [0.6, 2] },
        }),
      },
    ),
    part(
      [
        line(spiral(0, -1.1, 0.8, 2.4, 3.0), "#e8f0ff", 0.07),
        ...rays(0, -1.1, 0.8, 1.15, 8, "#e8f0ff"),
      ],
      {
        z: -1,
        pivot: [0, -1.1],
        anim: anim({
          idle: { rot: [-0.8, 1.3] },
          attack: { rot: [-2, 7] },
          special: { rot: [-0.5, 3] },
          happy: { rot: [-0.8, 2] },
        }),
      },
    ),
    body(
      [
        ellipse(0, -1.1, 0.62, 0.62, "#c8d4ec", "#4a5a7a", 0.06),
        ellipse(-0.22, -1.38, 0.2, 0.1, "#eaf0ff", null),
        ...smile(-0.92, 0.36, 0.1).slice(0, 2),
      ],
      {
        idle: { sx: [0.03, 2], sy: [0.03, 2.3] },
        attack: { sx: [0.06, 14], sy: [0.06, 14] },
        special: { sx: [-0.08, 4] },
        happy: { y: [0.08, 8] },
      },
    ),
    rider(
      [
        eye(-0.22, -1.16, 0.15),
        eye(0.22, -1.16, 0.15),
        line([-0.42, -1.4, -0.1, -1.3], OUT, 0.07),
        line([0.42, -1.4, 0.1, -1.3], OUT, 0.07),
      ],
      -1.1,
      {},
      2,
    ),
    part([poly([-0.2, -0.84, 0, -0.74, 0.2, -0.84, 0, -0.94], "#2b2140", null)], {
      z: 1,
      anim: anim({ attack: { sy: [0.6, 12] }, special: { sy: [-0.3, 4] } }),
    }),
  ],
  { float: 0.14, shadow: true },
);

// ---- items -------------------------------------------------------------------------------------
const icon = (id: string, shapes: Json[]) =>
  add(
    id,
    [0.4, 0.8],
    [
      part(shapes, {
        pivot: [0, -0.4],
        anim: anim({ idle: { y: [0.02, 3], rot: [0.03, 2] }, happy: { y: [0.05, 8] } }),
      }),
    ],
    { shadow: true },
  );

icon("roll-boots", [
  poly(
    [-0.34, -0.7, -0.08, -0.7, -0.08, -0.34, 0.2, -0.28, 0.2, -0.1, -0.34, -0.1],
    "#e8864a",
    OUT,
    true,
    0.045,
  ),
  rect(-0.36, -0.1, 0.6, 0.1, "#fff0d6", 0.04),
  rect(-0.36, -0.78, 0.3, 0.1, "#fff0d6", 0.04),
  ellipse(-0.24, -0.5, 0.05, 0.1, "#ffd0a0", null),
  circle(-0.2, 0.0, 0.1, "#58a8c8"),
  circle(0.1, 0.0, 0.1, "#58a8c8"),
  ...rays(0.34, -0.24, 0.1, 0.18, 3, "#ffd24a"),
]);
icon("watering-can", [
  rect(-0.3, -0.6, 0.5, 0.46, "#5aa8d0", 0.08),
  rect(-0.3, -0.5, 0.5, 0.08, "#8ad0e8", 0.02, null),
  poly([0.2, -0.46, 0.5, -0.74, 0.54, -0.68, 0.22, -0.32], "#5aa8d0", OUT, true, 0.045),
  ellipse(0.52, -0.72, 0.1, 0.06, "#8ad0e8"),
  line([-0.3, -0.5, -0.5, -0.46, -0.44, -0.26, -0.3, -0.26], "#3a78a0", 0.07),
  line([-0.22, -0.6, -0.1, -0.84, 0.1, -0.84, 0.16, -0.6], "#3a78a0", 0.06),
  circle(0.64, -0.5, 0.03, "#8ad0e8", null),
  circle(0.6, -0.4, 0.03, "#8ad0e8", null),
]);
const podShapes = (x: number, y: number, r: number): Json[] => [
  poly(
    [
      x - r * 0.4,
      y - r,
      x + r * 0.4,
      y - r,
      x + r * 0.7,
      y,
      x + r * 0.4,
      y + r,
      x - r * 0.4,
      y + r,
      x - r * 0.7,
      y,
    ],
    "#6cc45a",
    OUT,
    true,
    0.04,
  ),
  line([x, y - r * 0.7, x, y + r * 0.7], "#4a9a3a", 0.03),
  ellipse(x - r * 0.2, y - r * 0.3, r * 0.15, r * 0.3, "#a0e888", null),
];
icon("pop-pods", [
  line([0, -0.84, 0, -0.6], "#4a9a3a", 0.06),
  line([0, -0.6, -0.26, -0.42], "#4a9a3a", 0.05),
  line([0, -0.6, 0.26, -0.42], "#4a9a3a", 0.05),
  ...podShapes(0, -0.28, 0.2),
  ...podShapes(-0.3, -0.3, 0.17),
  ...podShapes(0.3, -0.3, 0.17),
  ellipse(0, -0.9, 0.1, 0.05, "#58b85a"),
]);
icon("burr-line", [
  line([-0.5, -0.1, -0.3, -0.5, 0.0, -0.3, 0.1, -0.6], "#c9a05a", 0.05),
  ...Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return poly(
      [
        0.2 + Math.cos(a - 0.25) * 0.14,
        -0.5 + Math.sin(a - 0.25) * 0.14,
        0.2 + Math.cos(a) * 0.3,
        -0.5 + Math.sin(a) * 0.3,
        0.2 + Math.cos(a + 0.25) * 0.14,
        -0.5 + Math.sin(a + 0.25) * 0.14,
      ],
      "#b87a3a",
      OUT,
      true,
      0.025,
    );
  }),
  circle(0.2, -0.5, 0.15, "#d8a05a"),
]);
icon("leaf-fan", [
  poly(
    [-0.04, -0.1, -0.5, -0.5, -0.3, -0.84, 0.0, -0.9, 0.3, -0.84, 0.5, -0.5, 0.04, -0.1],
    "#6cc45a",
    OUT,
    true,
    0.05,
  ),
  line([0, -0.14, 0, -0.84], "#3a8a3a", 0.04),
  line([0, -0.3, -0.3, -0.66], "#3a8a3a", 0.03),
  line([0, -0.3, 0.3, -0.66], "#3a8a3a", 0.03),
  ellipse(-0.2, -0.72, 0.1, 0.05, "#a0e888", null),
  rect(-0.05, -0.16, 0.1, 0.2, "#a8703e", 0.03),
]);
icon("scarf-gold", [
  ellipse(0, -0.6, 0.4, 0.16, "#f0c830"),
  poly([0.1, -0.56, 0.36, -0.1, 0.18, -0.06, 0.0, -0.46], "#f0c830", OUT, true, 0.045),
  poly([-0.1, -0.56, -0.2, -0.16, -0.02, -0.12, 0.04, -0.5], "#e0a820", OUT, true, 0.045),
  line([-0.3, -0.6, 0.3, -0.6], "#fff2a0", 0.04),
  line([0.2, -0.1, 0.2, 0.0], "#e0a820", 0.03),
  line([0.27, -0.09, 0.28, 0.0], "#e0a820", 0.03),
  poly(starPts(0, -0.9, 0.04, 0.1), "#fff2a0", null),
]);
icon("map-corner", [
  poly(
    [-0.4, -0.8, 0.3, -0.84, 0.44, -0.5, 0.2, -0.46, 0.32, -0.2, -0.1, -0.1, -0.4, -0.2],
    "#f0dca8",
    OUT,
    true,
    0.045,
  ),
  line([-0.3, -0.7, -0.1, -0.5, 0.1, -0.6, 0.2, -0.3], "#c83a3a", 0.035),
  circle(0.2, -0.3, 0.03, "#c83a3a", null),
  poly([0.3, -0.84, 0.44, -0.5, 0.3, -0.62], "#d8b878", OUT, true, 0.03),
]);
icon("big-key", [
  circle(-0.2, -0.64, 0.24, "#f0c830"),
  circle(-0.2, -0.64, 0.1, "#2b2140", null),
  rect(-0.1, -0.7, 0.62, 0.12, "#f0c830", 0.04),
  rect(0.3, -0.58, 0.1, 0.2, "#f0c830", 0.02),
  rect(0.44, -0.58, 0.08, 0.26, "#f0c830", 0.02),
  ellipse(-0.28, -0.74, 0.08, 0.04, "#fff2a0", null),
]);

// ---- parts and props ---------------------------------------------------------------------------
const chestShapes = (open: boolean): Json[] => [
  rect(-0.45, -0.46, 0.9, 0.46, "#a8703e", 0.05),
  rect(-0.45, -0.46, 0.9, 0.08, "#c8924e", 0.02, null),
  rect(-0.45, -0.3, 0.9, 0.06, "#e0b030", 0, null),
  rect(-0.3, -0.46, 0.1, 0.46, "#e0b030", 0.01),
  rect(0.2, -0.46, 0.1, 0.46, "#e0b030", 0.01),
  ...(open
    ? [
        rect(-0.4, -0.94, 0.8, 0.14, "#8a5a2a", 0.04),
        ellipse(0, -0.48, 0.38, 0.06, "#3a1a2a", null),
        ...rays(0, -0.7, 0.1, 0.3, 6, "#fff2a0"),
        circle(0, -0.6, 0.06, "#fff2a0", null),
      ]
    : [
        ellipse(0, -0.5, 0.45, 0.2, "#b8803e"),
        rect(-0.3, -0.7, 0.1, 0.26, "#e0b030", 0.01),
        rect(0.2, -0.7, 0.1, 0.26, "#e0b030", 0.01),
        circle(0, -0.46, 0.07, "#f0c830"),
        circle(0, -0.46, 0.025, OUT, null),
      ]),
];
add(
  "chest",
  [0.5, 0.75],
  [
    part(chestShapes(false), {
      pivot: [0, 0],
      anim: anim({ idle: { sy: [0.005, 2] }, happy: { y: [0.05, 8] } }),
    }),
  ],
  { shadow: true },
);
add(
  "chest-open",
  [0.5, 1.0],
  [part(chestShapes(true), { pivot: [0, 0], anim: anim({ idle: { sy: [0.005, 2] } }) })],
  { shadow: true },
);

add(
  "key",
  [0.3, 0.7],
  [
    part(
      [
        circle(-0.16, -0.5, 0.15, "#f0c830"),
        circle(-0.16, -0.5, 0.06, OUT, null),
        rect(-0.04, -0.54, 0.4, 0.08, "#f0c830", 0.03),
        rect(0.2, -0.46, 0.06, 0.14, "#f0c830", 0.01),
        rect(0.3, -0.46, 0.06, 0.18, "#f0c830", 0.01),
        ellipse(-0.22, -0.56, 0.05, 0.025, "#fff2a0", null),
      ],
      { pivot: [0, -0.5], anim: anim({ idle: { rot: [0.1, 2.5], y: [0.03, 2.5] } }) },
    ),
  ],
  { float: 0.15, shadow: true },
);

add(
  "petal",
  [0.3, 0.6],
  [
    part(rays(0, -0.4, 0.28, 0.4, 8, "#fff0f6"), {
      z: -1,
      pivot: [0, -0.4],
      anim: anim({ idle: { rot: [0.4, 1.4], sx: [0.1, 3] } }),
    }),
    part(
      [
        poly(heartPts(0, -0.4, 0.46), "#ff8ab8", OUT, true, 0.04),
        ellipse(-0.1, -0.5, 0.07, 0.04, "#ffd0e4", null),
        line([0, -0.3, 0, -0.16], "#ffd0e4", 0.03),
      ],
      { pivot: [0, -0.4], anim: anim({ idle: { rot: [0.15, 2], sx: [0.05, 3] } }) },
    ),
  ],
  { float: 0.2 },
);
add(
  "corner",
  [0.35, 0.5],
  [
    part(
      [
        ...rays(0, -0.3, 0.38, 0.5, 6, "#fff2a0"),
        poly(
          [-0.34, -0.5, 0.2, -0.56, 0.34, -0.3, 0.14, -0.28, 0.2, -0.1, -0.1, -0.06, -0.34, -0.12],
          "#f0dca8",
          OUT,
          true,
          0.045,
        ),
        line([-0.24, -0.4, -0.06, -0.28, 0.1, -0.4], "#c83a3a", 0.03),
        circle(0.1, -0.4, 0.025, "#c83a3a", null),
      ],
      { pivot: [0, -0.3], anim: anim({ idle: { rot: [0.1, 2], y: [0.02, 3] } }) },
    ),
  ],
  { float: 0.15 },
);
add(
  "berry",
  [0.25, 0.5],
  [
    part(
      [
        line([0, -0.38, 0.04, -0.46], "#4a9a3a", 0.04),
        ellipse(0.1, -0.46, 0.08, 0.04, "#58b85a"),
        circle(0, -0.2, 0.2, "#d8283a"),
        ellipse(-0.08, -0.28, 0.06, 0.035, "#ff9aa8", null),
        circle(0.07, -0.12, 0.02, "#a01a2a", null),
        circle(-0.06, -0.12, 0.02, "#a01a2a", null),
      ],
      {
        pivot: [0, -0.2],
        anim: anim({ idle: { y: [0.01, 3], rot: [0.03, 2] }, happy: { y: [0.05, 8] } }),
      },
    ),
  ],
  { shadow: true },
);
add(
  "heart-pickup",
  [0.25, 0.45],
  [
    part(
      [
        poly(heartPts(0, -0.24, 0.4), "#ff4a6a", OUT, true, 0.04),
        ellipse(-0.1, -0.32, 0.05, 0.035, "#ffb0c0", null),
      ],
      { pivot: [0, -0.2], anim: anim({ idle: { sx: [0.08, 5], sy: [0.08, 5] } }) },
    ),
  ],
  { float: 0.1, shadow: true },
);

const plateShapes = (down: boolean): Json[] => [
  ...(down ? [] : [rect(-0.45, -0.18, 0.9, 0.14, "#6a6a78", 0.05)]),
  rect(-0.45, down ? -0.1 : -0.22, 0.9, down ? 0.1 : 0.16, down ? "#8a8a98" : "#b8b8c8", 0.06),
  ellipse(0, down ? -0.05 : -0.14, 0.2, down ? 0.03 : 0.05, down ? "#58b8ff" : "#8a8a98", null),
  circle(0, down ? -0.05 : -0.14, 0.05, down ? "#ffffff" : "#6a6a78", null),
  ...(down ? rays(0, -0.05, 0.28, 0.4, 6, "#bfe6ff") : []),
];
add("plate", [0.45, 0.25], [part(plateShapes(false))], { shadow: false });
add(
  "plate-down",
  [0.45, 0.15],
  [part(plateShapes(true), { anim: anim({ idle: { sx: [0.01, 4] } }) })],
  { shadow: false },
);

const switchShapes = (on: boolean): Json[] => [
  rect(-0.2, -0.16, 0.4, 0.16, "#8a8a98", 0.05),
  rect(-0.08, -0.5, 0.16, 0.4, "#a8703e", 0.03),
  line(on ? [0, -0.5, 0.22, -0.74] : [0, -0.5, -0.22, -0.74], on ? "#8aff8a" : "#c8c8d8", 0.08),
  circle(on ? 0.24 : -0.24, -0.78, 0.1, on ? "#58d858" : "#e8564a"),
  circle(on ? 0.22 : -0.26, -0.82, 0.03, "#ffffff", null),
  ...(on ? rays(0.24, -0.78, 0.14, 0.24, 6, "#bfffbf") : []),
];
add(
  "switch",
  [0.3, 0.9],
  [
    part(switchShapes(false), {
      pivot: [0, 0],
      anim: anim({ idle: { rot: [0.01, 2] }, hurt: { rot: [0.1, 30] } }),
    }),
  ],
  { shadow: true },
);
add(
  "switch-on",
  [0.3, 0.9],
  [part(switchShapes(true), { pivot: [0, 0], anim: anim({ idle: { rot: [0.01, 2] } }) })],
  { shadow: true },
);

const crystal = (main: string, dark: string, lite: string, glow: string): Json[] => [
  rect(-0.38, -0.2, 0.76, 0.2, "#8a8a98", 0.06),
  rect(-0.3, -0.2, 0.6, 0.06, "#b8b8c8", 0.02, null),
  ...rays(0, -0.62, 0.42, 0.56, 8, glow),
  poly([-0.24, -0.2, -0.3, -0.5, -0.08, -0.74, 0.1, -0.5, 0.06, -0.2], dark, OUT, true, 0.045),
  poly([0.02, -0.2, 0.1, -0.5, 0.26, -0.62, 0.34, -0.4, 0.28, -0.2], main, OUT, true, 0.045),
  poly([-0.08, -0.74, 0.1, -0.5, -0.1, -0.5], lite, null),
  poly([-0.2, -0.46, -0.1, -0.6, -0.12, -0.3], lite, null),
];
const crystalAnim = anim({
  idle: { sx: [0.015, 3], sy: [0.015, 3] },
  hurt: { rot: [0.1, 30] },
});
add(
  "crystal-a",
  [0.4, 0.85],
  [
    part(crystal("#ff9a3a", "#e0702a", "#ffe0a0", "#ffd890"), {
      pivot: [0, -0.5],
      anim: crystalAnim,
    }),
  ],
  { shadow: true },
);
add(
  "crystal-b",
  [0.4, 0.85],
  [
    part(crystal("#4a9aff", "#2a6ad8", "#c0e0ff", "#a8d0ff"), {
      pivot: [0, -0.5],
      anim: crystalAnim,
    }),
  ],
  { shadow: true },
);

add(
  "bell",
  [0.3, 0.9],
  [
    part([
      rect(-0.06, -0.9, 0.12, 0.9, "#a8703e", 0.03),
      rect(-0.28, -0.12, 0.56, 0.12, "#8a8a98", 0.04),
      rect(-0.32, -0.92, 0.64, 0.1, "#a8703e", 0.03),
    ]),
    part(
      [
        poly(
          [-0.2, -0.46, -0.14, -0.7, 0.14, -0.7, 0.2, -0.46, 0.26, -0.4, -0.26, -0.4],
          "#f0c830",
          OUT,
          true,
          0.045,
        ),
        ellipse(-0.08, -0.6, 0.04, 0.07, "#fff2a0", null),
        circle(0, -0.36, 0.06, "#8a6a1a"),
        line([0, -0.82, 0, -0.7], "#8a6a1a", 0.04),
      ],
      {
        z: 1,
        pivot: [0, -0.82],
        anim: anim({
          idle: { rot: [0.01, 2] },
          hit: { rot: [0.55, 22] },
          happy: { rot: [0.2, 12] },
        }),
      },
    ),
  ],
  { shadow: true },
);

const pinwheelBlades = (): Json[] =>
  [0, 1, 2, 3].map((i) => {
    const a = (i * Math.PI) / 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const p = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c - 0.76];
    const [ax, ay] = p(0.34, -0.04);
    const [bx, by] = p(0.34, 0.3);
    return poly(
      [0, -0.76, ax, ay, bx, by].map((v) => +v.toFixed(3)),
      i % 2 ? "#ffffff" : "#e8403a",
      OUT,
      true,
      0.035,
    );
  });
const pinwheelLook = (id: string, fast: boolean) =>
  add(
    id,
    [0.4, 1.0],
    [
      part([line([0, 0, 0, -0.76], "#a8703e", 0.07), line([0, 0, 0, -0.76], "#c8924e", 0.03)]),
      part(
        fast ? rays(0, -0.76, 0.3, 0.42, 8, "#fff2a0") : [circle(0, -0.76, 0.02, "#ffffff", null)],
        {
          pivot: [0, -0.76],
          anim: anim({ idle: { rot: [0.5, 2] } }),
        },
      ),
      part(pinwheelBlades(), {
        z: 1,
        pivot: [0, -0.76],
        anim: anim({
          idle: { rot: [fast ? 3.2 : 1.2, fast ? 18 : 3] },
          happy: { rot: [3.2, 20] },
        }),
      }),
      part([circle(0, -0.76, 0.05, "#ffd24a")], { z: 2 }),
    ],
    { shadow: true },
  );
pinwheelLook("pinwheel", false);
pinwheelLook("pinwheel-on", true);

add(
  "sprout",
  [0.45, 0.3],
  [
    part([
      ellipse(0, -0.1, 0.44, 0.16, "#5a3a22"),
      ellipse(-0.12, -0.14, 0.18, 0.06, "#7a5232", null),
      circle(0.22, -0.1, 0.03, "#3a2412", null),
      circle(-0.26, -0.08, 0.03, "#3a2412", null),
    ]),
    part([ellipse(0, -0.2, 0.06, 0.04, "#e0c070"), circle(0.0, -0.22, 0.015, "#fff0b0", null)], {
      anim: anim({ idle: { y: [0.005, 2] } }),
    }),
  ],
  { shadow: false },
);
add(
  "post",
  [0.25, 0.9],
  [
    part([
      ellipse(0, -0.04, 0.22, 0.08, "#6a6a78"),
      rect(-0.12, -0.8, 0.24, 0.78, "#a8703e", 0.04),
      rect(-0.12, -0.8, 0.06, 0.78, "#c8924e", 0.01, null),
      line([-0.12, -0.5, 0.12, -0.44], "#8a5a2a", 0.03),
      ellipse(0, -0.8, 0.12, 0.05, "#c8924e"),
    ]),
    part(
      [
        ellipse(0, -0.78, 0.22, 0.1, "#d8c090", "#8a6a3a", 0.05),
        ellipse(0, -0.78, 0.13, 0.05, "#3a2a1a", null),
      ],
      {
        z: 1,
        pivot: [0, -0.78],
        anim: anim({ idle: { rot: [0.02, 3] }, hit: { rot: [0.2, 20] } }),
      },
    ),
  ],
  { shadow: true },
);

add(
  "torch",
  [0.35, 1.0],
  [
    part([
      poly([-0.28, -0.46, -0.16, -0.04, 0.16, -0.04, 0.28, -0.46], "#6a6a78", OUT, true, 0.05),
      rect(-0.32, -0.54, 0.64, 0.1, "#8a8a98", 0.04),
      rect(-0.2, -0.3, 0.4, 0.04, "#4a4a58", 0, null),
    ]),
    part(
      [
        poly(
          [0, -1.0, -0.2, -0.72, -0.18, -0.56, 0, -0.5, 0.18, -0.56, 0.2, -0.72],
          "#ff7a2a",
          OUT,
          true,
          0.04,
        ),
      ],
      {
        z: 1,
        pivot: [0, -0.5],
        anim: anim({ idle: { sx: [0.12, 9], sy: [0.1, 7], rot: [0.04, 5] } }),
      },
    ),
    part(
      [
        poly(
          [0, -0.86, -0.1, -0.68, -0.08, -0.56, 0, -0.54, 0.08, -0.56, 0.1, -0.68],
          "#ffd24a",
          null,
        ),
        circle(0, -0.6, 0.04, "#fffbe0", null),
      ],
      { z: 2, pivot: [0, -0.52], anim: anim({ idle: { sx: [0.16, 11], sy: [0.14, 8] } }) },
    ),
  ],
  { shadow: true },
);

const stoneShapes = (lit: boolean): Json[] => [
  ...(lit ? rays(0, -0.6, 0.52, 0.8, 10, "#9affd8") : []),
  poly(
    [-0.34, 0, -0.38, -0.7, -0.12, -1.02, 0.18, -1.0, 0.38, -0.66, 0.34, 0],
    "#9a9aa8",
    OUT,
    true,
    0.05,
  ),
  poly([-0.34, 0, -0.38, -0.7, -0.12, -1.02, -0.1, -0.5], "#b8b8c8", null),
  ellipse(0, -0.12, 0.42, 0.1, "#58a85a", null),
  circle(-0.3, -0.12, 0.1, "#58a85a", null),
  circle(0.28, -0.1, 0.08, "#58a85a", null),
  circle(0, -0.56, 0.17, lit ? "#9affd8" : "#6a6a78", lit ? "#e0fff4" : OUT, 0.04),
  line([-0.08, -0.56, 0.08, -0.56], lit ? "#ffffff" : "#4a4a58", 0.04),
  line([0, -0.66, 0, -0.46], lit ? "#ffffff" : "#4a4a58", 0.04),
];
add(
  "waystone",
  [0.45, 1.05],
  [part(stoneShapes(false), { pivot: [0, 0], anim: anim({ idle: { sy: [0.003, 2] } }) })],
  { shadow: true },
);
add(
  "waystone-lit",
  [0.6, 1.05],
  [
    part(stoneShapes(true), {
      pivot: [0, -0.6],
      anim: anim({ idle: { sx: [0.02, 3], sy: [0.02, 3] } }),
    }),
  ],
  { shadow: false },
);

add(
  "sign",
  [0.4, 0.9],
  [
    part([rect(-0.06, -0.6, 0.12, 0.6, "#8a5a2a", 0.03)]),
    part(
      [
        rect(-0.4, -0.9, 0.8, 0.4, "#c8924e", 0.06),
        rect(-0.34, -0.84, 0.68, 0.06, "#e0b070", 0.02, null),
        line([-0.26, -0.7, 0.26, -0.7], "#8a5a2a", 0.05),
        line([-0.26, -0.6, 0.12, -0.6], "#8a5a2a", 0.05),
        circle(-0.34, -0.5, 0.025, "#4a4a58", null),
        circle(0.34, -0.5, 0.025, "#4a4a58", null),
      ],
      {
        z: 1,
        pivot: [0, -0.6],
        anim: anim({ idle: { rot: [0.01, 2] }, happy: { rot: [0.05, 8] } }),
      },
    ),
  ],
  { shadow: true },
);

add(
  "block",
  [0.5, 0.8],
  [
    part(
      [
        rect(-0.48, -0.78, 0.96, 0.78, "#8a8a98", 0.08),
        rect(-0.48, -0.78, 0.96, 0.22, "#b8b8c8", 0.08),
        line([-0.4, -0.5, 0.4, -0.5], "#6a6a78", 0.03),
        ellipse(-0.24, -0.68, 0.14, 0.04, "#d8d8e8", null),
        ellipse(0.2, -0.62, 0.16, 0.06, "#58a85a", null),
        ellipse(-0.3, -0.1, 0.12, 0.05, "#58a85a", null),
        circle(0.3, -0.3, 0.05, "#6a6a78", null),
      ],
      { anim: anim({ idle: { sy: [0.002, 2] }, hurt: { rot: [0.03, 30] } }) },
    ),
  ],
  { shadow: true },
);

add(
  "scrap",
  [0.2, 0.4],
  [
    part(
      [
        poly([-0.16, -0.3, 0.1, -0.36, 0.18, -0.16, -0.04, -0.1], "#f0dca8", OUT, true, 0.035),
        line([-0.1, -0.24, 0.1, -0.26], "#c8a878", 0.025),
        line([-0.08, -0.17, 0.06, -0.19], "#c8a878", 0.025),
      ],
      {
        pivot: [0, -0.2],
        anim: anim({ idle: { rot: [0.5, 4], sx: [0.3, 6], x: [0.04, 3] }, run: { rot: [0.8, 8] } }),
      },
    ),
  ],
  { float: 0.25 },
);

add(
  "roller",
  [0.45, 0.9],
  [
    part(
      [
        circle(0, -0.45, 0.43, "#8a7a6a"),
        ellipse(-0.14, -0.62, 0.16, 0.09, "#b8a898", null),
        circle(0.16, -0.3, 0.1, "#6a5a4a", null),
        line([-0.3, -0.4, -0.1, -0.28, 0, -0.4], "#5a4a3a", 0.035),
        line([0.1, -0.7, 0.26, -0.58], "#5a4a3a", 0.035),
        circle(-0.18, -0.2, 0.05, "#6a5a4a", null),
      ],
      { pivot: [0, -0.45] },
    ),
  ],
  { shadow: true },
);

add(
  "talk-mark",
  [0.25, 0.4],
  [
    part(
      [
        ellipse(0, -0.28, 0.24, 0.17, "#ffffff"),
        poly([-0.08, -0.14, -0.04, -0.02, 0.06, -0.14], "#ffffff", OUT, true, 0.04),
        ellipse(0, -0.14, 0.05, 0.02, "#ffffff", null),
        circle(-0.12, -0.28, 0.035, "#6a5a8a", null),
        circle(0, -0.28, 0.035, "#6a5a8a", null),
        circle(0.12, -0.28, 0.035, "#6a5a8a", null),
      ],
      {
        pivot: [0, -0.1],
        anim: anim({ idle: { y: [0.03, 4], rot: [0.04, 3], sx: [0.03, 5] } }),
      },
    ),
  ],
  { float: 0.1 },
);

add(
  "shot-seed",
  [0.12, 0.25],
  [
    part(
      [
        ellipse(0, -0.12, 0.1, 0.07, "#58b85a"),
        ellipse(-0.03, -0.14, 0.04, 0.02, "#a0e888", null),
        poly([0.08, -0.12, 0.2, -0.16, 0.2, -0.08], "#3a8a3a", null),
      ],
      { pivot: [0, -0.12], anim: anim({ idle: { rot: [0.3, 14] } }) },
    ),
  ],
);
add(
  "shot-puff",
  [0.2, 0.35],
  [
    part(
      [
        circle(0, -0.2, 0.14, "#a86ad0"),
        circle(-0.12, -0.14, 0.1, "#8a4fb8"),
        circle(0.12, -0.14, 0.1, "#8a4fb8"),
        circle(0, -0.3, 0.09, "#c898e8", null),
        circle(-0.04, -0.24, 0.03, "#e8c8f8", null),
      ],
      { pivot: [0, -0.2], anim: anim({ idle: { sx: [0.12, 10], sy: [0.12, 8], rot: [0.2, 6] } }) },
    ),
  ],
);
add(
  "shot-gust",
  [0.3, 0.5],
  [
    part(
      [
        line(spiral(0, -0.25, 0.26, 1.8, 0), "#ffffff", 0.07),
        line(spiral(0, -0.25, 0.24, 1.6, 3.0), "#bfe6f4", 0.05),
      ],
      { pivot: [0, -0.25], anim: anim({ idle: { rot: [1.5, 12] } }) },
    ),
  ],
);

add(
  "pod",
  [0.25, 0.5],
  [
    part(
      [
        circle(0, -0.22, 0.22, "#6cc45a"),
        ellipse(-0.08, -0.3, 0.07, 0.05, "#a0e888", null),
        line([0, -0.44, 0.06, -0.54, 0.14, -0.54], "#8a5a2a", 0.04),
        circle(0.16, -0.56, 0.05, "#ffd24a"),
        ...rays(0.16, -0.56, 0.07, 0.12, 5, "#ff8a2a"),
        line([-0.1, -0.12, 0.1, -0.12], "#3a8a3a", 0.03),
      ],
      {
        pivot: [0, -0.2],
        anim: anim({
          idle: { sx: [0.02, 4], sy: [0.02, 4] },
          special: { sx: [0.2, 20], sy: [0.2, 20], rot: [0.1, 25] },
        }),
      },
    ),
  ],
  { shadow: true },
);

add(
  "swing",
  [0.5, 0.8],
  [
    part(
      [
        poly(
          [
            -0.5, -0.1, -0.44, -0.4, -0.22, -0.7, 0.0, -0.8, 0.22, -0.7, 0.44, -0.4, 0.5, -0.1,
            0.36, -0.36, 0.2, -0.56, 0, -0.62, -0.2, -0.56, -0.36, -0.36,
          ],
          "#fffbd0",
          null,
        ),
        poly(
          [
            -0.36, -0.2, -0.26, -0.44, -0.1, -0.58, 0, -0.6, 0.1, -0.58, 0.26, -0.44, 0.36, -0.2,
            0.22, -0.42, 0, -0.5, -0.22, -0.42,
          ],
          "#ffe060",
          null,
        ),
      ],
      { pivot: [0, 0], anim: anim({ idle: { sx: [0.06, 16] }, attack: { sx: [0.1, 20] } }) },
    ),
  ],
);
add(
  "hint-star",
  [0.25, 0.5],
  [
    part(
      [
        poly(starPts(0, -0.25, 0.08, 0.22), "#fff2a0", "#e0b030", true, 0.03),
        circle(0, -0.25, 0.04, "#ffffff", null),
      ],
      {
        pivot: [0, -0.25],
        anim: anim({ idle: { sx: [0.25, 5], sy: [0.25, 5], rot: [0.15, 3] } }),
      },
    ),
  ],
  { float: 0.1 },
);
add(
  "helper-icon",
  [0.25, 0.5],
  [
    part(
      [
        circle(0, -0.25, 0.23, "#58b8e8", "#e8fcff", 0.04),
        poly(heartPts(0, -0.25, 0.26), "#ffffff", null),
        ellipse(-0.08, -0.36, 0.06, 0.03, "#e8fcff", null),
      ],
      {
        pivot: [0, -0.25],
        anim: anim({ idle: { sx: [0.03, 4], sy: [0.03, 4] }, happy: { y: [0.06, 10] } }),
      },
    ),
  ],
);

add(
  "heart",
  [0.25, 0.45],
  [
    part(
      [
        poly(heartPts(0, -0.22, 0.42), "#ff4a5a", OUT, true, 0.04),
        ellipse(-0.1, -0.3, 0.06, 0.04, "#ffc0c8", null),
      ],
      {
        pivot: [0, -0.2],
        anim: anim({ hurt: { rot: [0.2, 30] }, idle: { sx: [0.02, 4], sy: [0.02, 4] } }),
      },
    ),
  ],
);
add(
  "heart-half",
  [0.25, 0.45],
  [
    part([poly(heartPts(0, -0.22, 0.42), "#5a4a6a", OUT, true, 0.04)]),
    part(
      [
        poly(
          [0, -0.4, -0.06, -0.44, -0.16, -0.42, -0.21, -0.32, -0.16, -0.18, 0, 0.0],
          "#ff4a5a",
          null,
        ),
        ellipse(-0.1, -0.3, 0.05, 0.035, "#ffc0c8", null),
      ],
      { z: 1 },
    ),
  ],
);
add(
  "heart-empty",
  [0.25, 0.45],
  [part([poly(heartPts(0, -0.22, 0.42), "#3a2a4a", "#8a7aaa", true, 0.04)])],
);
add(
  "boss-heart",
  [0.25, 0.45],
  [
    part(
      [
        poly(heartPts(0, -0.22, 0.44), "#a85ad8", OUT, true, 0.04),
        ellipse(-0.1, -0.3, 0.06, 0.04, "#e0b8ff", null),
      ],
      {
        pivot: [0, -0.2],
        anim: anim({ idle: { sx: [0.03, 5], sy: [0.03, 5] } }),
      },
    ),
  ],
);

looks["panel"] = {
  size: [0.5, 0.5],
  parts: [
    {
      shapes: [
        {
          t: "rect",
          x: -0.5,
          y: -1,
          w: 1,
          h: 1,
          r: 0.12,
          fill: "#1d1a38",
          stroke: { color: "#8f86d9", width: 0.03 },
        },
      ],
    },
  ],
};
// one room on the map screen: the runtime tints it (seen, or known from a map page)
looks["map-room"] = {
  size: [0.5, 0.5],
  tint: "#cfe8a8",
  parts: [
    {
      shapes: [
        {
          t: "rect",
          x: -0.5,
          y: -1,
          w: 1,
          h: 1,
          r: 0.08,
          fill: "$tint",
          stroke: { color: "#3a2f22", width: 0.05 },
        },
      ],
    },
  ],
};
looks["panel-hi"] = {
  size: [0.5, 0.5],
  parts: [
    {
      shapes: [
        {
          t: "rect",
          x: -0.5,
          y: -1,
          w: 1,
          h: 1,
          r: 0.2,
          fill: "#4a3f8f",
          stroke: { color: "#ffd24a", width: 0.04 },
        },
      ],
    },
  ],
};
add(
  "swatch",
  [0.2, 0.4],
  [part([circle(0, -0.2, 0.17, "$tint"), ellipse(-0.06, -0.27, 0.05, 0.03, "#ffffff", null)])],
  {
    tint: "#e8564a",
  },
);

// ---- cosmetics (origin = the hero's head) ------------------------------------------------------
add(
  "hat-leaf",
  [0.45, 0.5],
  [
    part(
      [
        poly(
          [
            -0.44, -0.04, -0.3, -0.34, 0, -0.5, 0.3, -0.34, 0.44, -0.04, 0.2, -0.1, 0, -0.12, -0.2,
            -0.1,
          ],
          "#58b85a",
          OUT,
          true,
          0.045,
        ),
        line([0, -0.1, 0, -0.46], "#3a8a3a", 0.04),
        line([0, -0.2, -0.24, -0.32], "#3a8a3a", 0.03),
        line([0, -0.2, 0.24, -0.32], "#3a8a3a", 0.03),
        ellipse(-0.2, -0.28, 0.1, 0.04, "#a0e888", null),
      ],
      {
        pivot: [0, -0.04],
        anim: anim({
          idle: { rot: [0.03, 2.5] },
          run: { rot: [0.06, 14] },
          happy: { rot: [0.08, 12] },
        }),
      },
    ),
  ],
);
add(
  "hat-crown",
  [0.25, 0.35],
  [
    part(
      [
        poly(
          [-0.22, 0, -0.24, -0.26, -0.12, -0.14, 0, -0.32, 0.12, -0.14, 0.24, -0.26, 0.22, 0],
          "#f0c830",
          OUT,
          true,
          0.045,
        ),
        rect(-0.22, -0.06, 0.44, 0.08, "#e0a820", 0.02),
        circle(0, -0.04, 0.035, "#e8403a", null),
        circle(-0.24, -0.28, 0.035, "#fff2a0"),
        circle(0, -0.34, 0.035, "#fff2a0"),
        circle(0.24, -0.28, 0.035, "#fff2a0"),
        ellipse(-0.14, -0.12, 0.04, 0.02, "#fff2a0", null),
      ],
      { pivot: [0, 0], anim: anim({ idle: { rot: [0.02, 3] }, happy: { rot: [0.06, 12] } }) },
    ),
  ],
);
add(
  "hat-bow",
  [0.3, 0.3],
  [
    part(
      [
        poly([0, -0.1, -0.26, -0.26, -0.28, 0.0], "#ff8ab8", OUT, true, 0.045),
        poly([0, -0.1, 0.26, -0.26, 0.28, 0.0], "#ff8ab8", OUT, true, 0.045),
        ellipse(-0.16, -0.14, 0.06, 0.03, "#ffd0e4", null),
        circle(0, -0.1, 0.07, "#e8508a"),
      ],
      { pivot: [0, -0.1], anim: anim({ idle: { rot: [0.04, 3] }, happy: { rot: [0.1, 12] } }) },
    ),
  ],
);

export const LOOKS: Record<string, Record<string, unknown>> = looks;
export const LOOK_IDS: string[] = Object.keys(looks);
