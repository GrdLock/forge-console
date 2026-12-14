/**
 * The nine tracks of Whizzwood Rally, written with the turtle in `course.ts`: bends and straights,
 * a height profile, then what is on the road (pads, ramps, hazards, surfaces) by distance.
 */
import { type Course, L, S, T, course } from "./course.ts";

type Json = Record<string, unknown>;
type Pt = [number, number, number];

const sign = (s: number, side: "left" | "right", model = "sign-bend"): Json => ({
  kind: "sign",
  s: Math.round(s),
  side,
  model,
});
const pad = (s: number, lat = 0): Json => ({ kind: "boost", s: Math.round(s), lat });
const items = (s: number, count = 3): Json => ({ kind: "items", s: Math.round(s), count });
const acorns = (from: number, to: number, lat = 0, step = 7): Json => ({
  kind: "coins",
  from: Math.round(from),
  to: Math.round(to),
  lat,
  step,
});
const ramp = (s: number, lift = 9, w = 10, lat = 0): Json => ({
  kind: "ramp",
  s: Math.round(s),
  lift,
  w,
  lat,
});
const sect = (from: number, to: number, over: Json): Json => ({
  from: Math.round(from),
  to: Math.round(to),
  ...over,
});
const scatter = (set: string, density: number, seed: number, over: Json = {}): Json => ({
  set,
  density,
  seed,
  near: [7, 70],
  ...over,
});
/** One kind of scenery in layers: close to the road, in the middle and far off, so land is never bare. */
const fill = (
  set: string,
  seed: number,
  layers: [near: number, far: number, density: number][],
  over: Json = {},
): Json[] =>
  layers.map(([a, z, d], i) => scatter(set, d, seed + i, { near: [a, z], clear: 9, ...over }));
const placed = (c: Course, model: string, s: number, lat: number, yaw = 0, scale = 1): Json => {
  const p = c.at(s, lat);
  return { model, at: [p[0], p[1]], y: p[2], yaw, scale };
};

/** A lamp every `gap` metres on both sides of the road, standing at the road's own height, so its light lies on the road. */
const lamps = (c: Course, model: string, gap: number, lat: number, scale = 1): Json[] => {
  const out: Json[] = [];
  for (let s = gap / 2, i = 0; s < c.length - gap / 2; s += gap, i++) {
    out.push(placed(c, model, s, i % 2 ? lat : -lat, 0, scale));
  }
  return out;
};

const base = (c: Course, over: Json): Json => ({
  points: c.points,
  banks: c.banks,
  ...over,
});

// ---- 1. Meadow Loop: boost pads, a first easy lap --------------------------------------------------------
const meadow = course({
  segs: [
    S(110, true),
    T(90, 55),
    S(70, true),
    T(-40, 60),
    S(50),
    T(130, 50),
    S(90),
    T(90, 55),
    S(60),
    T(90, 50),
  ],
  heights: [
    [0.0, 0],
    [0.27, 3],
    [0.566, -2],
    [0.809, 2],
  ],
});
const m = meadow.starts;

// ---- 2. Mudpuddle Farm: drifting ---------------------------------------------------------------------------------
const farm = course({
  // switchbacks: two hairpin pairs, an S of hairpins back, then a long drag home
  segs: [
    S(110, true),
    T(90, 40),
    S(40, true),
    T(90, 40),
    S(110),
    T(-90, 34),
    S(40),
    T(-90, 34),
    S(110),
    T(90, 40),
    S(40),
    T(90, 40),
    S(150),
    T(90, 40),
    S(70),
    T(90, 40),
  ],
  heights: [
    [0.0, 0],
    [0.3, 2],
    [0.6, -1],
  ],
});
const f = farm.starts;

// ---- 3. Pinecone Hills: hills and jumps -------------------------------------------------------------------------
const hills = course({
  segs: [
    S(120, true),
    T(60, 70),
    S(80),
    T(-30, 80),
    S(100),
    T(120, 60),
    S(110, true),
    T(90, 60),
    S(60),
    T(60, 60),
    S(50),
    T(60, 50),
  ],
  heights: [
    [0.0, 0],
    [0.159, 2],
    [0.295, 16],
    [0.386, 27],
    [0.511, 27],
    [0.602, 14],
    [0.726, 3],
    [0.84, -1],
  ],
});
const h = hills.starts;

// ---- 4. Shell Beach: surfaces ---------------------------------------------------------------------------------------
const beach = course({
  // a long coast road with a lazy S, a short run down the cove and a boardwalk home
  segs: [
    S(110, true),
    T(70, 70),
    S(40, true),
    T(-140, 70),
    S(40),
    T(70, 70),
    S(60),
    T(90, 45),
    S(60),
    T(90, 45),
    S(220),
    T(90, 45),
    S(60),
    T(90, 45),
  ],
  heights: [
    [0.0, 0],
    [0.323, 4],
    [0.646, -2],
  ],
});
const b = beach.starts;

// ---- 5. Coral Caves: splits ----------------------------------------------------------------------------------------------
const caves = course({
  segs: [
    S(120, true),
    T(90, 60),
    S(70, true),
    T(90, 55),
    S(130),
    T(-90, 50),
    S(80),
    T(90, 45),
    S(70),
    T(90, 50),
    S(70),
    T(90, 50),
    S(50),
    T(25, 70),
    T(-25, 70),
    S(50),
  ],
  heights: [
    [0.0, 0],
    [0.22, -3],
    [0.496, 2],
    [0.771, 0],
  ],
});
const v = caves.starts;

// ---- 6. Lighthouse Cliffs: banked bends and wind ------------------------------------------------------------------
const cliffs = course({
  // a snail: round the headland, in to the lighthouse with a curl, and out again
  segs: [
    S(150, true),
    T(90, 70, 16),
    S(100, true),
    T(90, 70, 16),
    S(100, true),
    T(90, 55, 16),
    S(50, true),
    T(90, 40, 16),
    S(40, true),
    T(-90, 28, 12),
    S(30, true),
    T(-90, 28, 12),
    S(40, true),
    T(90, 50, 16),
    S(60, true),
    T(90, 50, 16),
    S(150, true),
  ],
  heights: [
    [0.0, 0],
    [0.21, 8],
    [0.45, 18],
    [0.65, 10],
    [0.841, 3],
  ],
});
const k = cliffs.starts;

// ---- 7. Snowdrift Pass: ice -------------------------------------------------------------------------------------------------
const snow = course({
  segs: [
    S(110, true),
    T(80, 55, 16),
    S(80, true),
    T(70, 50, 16),
    S(90),
    T(-40, 60),
    S(30),
    T(40, 60),
    S(40),
    T(80, 50, 16),
    S(80),
    T(70, 55, 16),
    S(60),
    T(60, 55),
    S(50),
    T(25, 70),
    T(-25, 70),
    S(50),
  ],
  heights: [
    [0, 22],
    [0.26, 6],
    [0.52, -8],
    [0.72, -6],
    [0.92, 14],
  ],
});
const n = snow.starts;

// ---- 8. Clocktower Town: timed hazards ----------------------------------------------------------------------------
const town = course({
  // a figure-8: the second pass over the middle crosses on a bridge
  segs: [
    S(130, true),
    T(90, 32, 12),
    S(150, true),
    T(-90, 32),
    S(60),
    T(-90, 32),
    S(80, true),
    T(-90, 32),
    S(170, true),
    T(90, 32, 12),
    S(60),
    T(90, 32),
    S(40, true),
    T(25, 70),
    T(-25, 70),
    S(40, true),
  ],
  heights: [
    [0, 0],
    [0.28, 0],
    [0.5, 9],
    [0.65, 9],
    [0.85, 0],
  ],
});
const w = town.starts;

// ---- 9. Starlight Summit: everything ---------------------------------------------------------------------------------
const summit = course({
  segs: [
    S(100, true),
    T(80, 60, 16),
    S(80, true),
    L(22, 20),
    S(60),
    T(70, 55, 16),
    S(110),
    T(70, 55, 16),
    S(110),
    T(70, 55, 16),
    S(70),
    T(70, 60, 16),
    S(50),
    T(25, 70),
    T(-25, 70),
    S(50),
    T(-25, 70),
    T(25, 70),
    S(50),
  ],
  heights: [
    [0, 0],
    [0.3, 10],
    [0.6, 22],
    [0.85, 12],
    [0.95, 2],
  ],
});
const u = summit.starts;

export const TRACKS: Record<string, Json> = {
  meadow: base(meadow, {
    title: "track.meadow",
    challenge: 1,
    signature: "boost-pads",
    laps: 3,
    environment: "meadow",
    music: "happy-tune",
    parts: [
      pad(m[0]! + 60),
      pad(m[2]! + 35),
      pad(m[6]! + 40),
      pad(m[8]! + 22),
      items(m[0]! + 90),
      items(m[4]! + 12),
      items(m[6]! + 8),
      acorns(m[2]! + 10, m[2]! + 60),
      acorns(m[8]! + 4, m[8]! + 54),
      sign(m[1]! - 12, "right"),
      sign(m[5]! - 12, "right"),
      sign(m[7]! - 12, "right"),
    ],
    sections: [sect(m[3]!, m[3]! + 40, { edge: "kerb" })],
    scatter: [
      ...fill("trees", 100, [
        [9, 28, 14],
        [28, 110, 34],
        [110, 280, 30],
      ]),
      ...fill(
        "flowers",
        110,
        [
          [5, 22, 30],
          [22, 80, 34],
        ],
        { clear: 0 },
      ),
      ...fill("rocks", 120, [[12, 200, 7.5]]),
    ],
    scenery: [
      placed(meadow, "windmill", m[5]! + 40, 90, 0, 2.2),
      placed(meadow, "house-small", m[2]! + 30, 60, 90, 1.6),
    ],
  }),

  farm: base(farm, {
    title: "track.farm",
    challenge: 2,
    signature: "drifting",
    laps: 3,
    rivalPace: 0.025,
    environment: "farm",
    music: "happy-tune",
    parts: [
      items(f[0]! + 70),
      items(f[8]! + 40),
      pad(f[4]! + 25),
      pad(f[12]! + 25),
      acorns(f[4]! + 10, f[4]! + 50),
      acorns(f[12]! + 90, f[12]! + 135),
      sign(f[1]! - 14, "right"),
      sign(f[3]! - 14, "right"),
      sign(f[5]! - 14, "left"),
      sign(f[7]! - 14, "left"),
      sign(f[9]! - 14, "right"),
      sign(f[13]! - 14, "right"),
    ],
    sections: [
      sect(0, farm.length - 1, { surface: "dirt", edge: "fence" }),
      sect(f[8]! + 30, f[8]! + 70, { surface: "mud" }),
      sect(f[12]! + 40, f[12]! + 80, { surface: "mud" }),
    ],
    scatter: [
      ...fill("trees", 100, [
        [10, 30, 10],
        [30, 120, 26],
        [120, 280, 24],
      ]),
      ...fill("hay", 110, [
        [7, 30, 14],
        [30, 100, 14],
      ]),
      ...fill("flowers", 120, [[5, 40, 27]], { clear: 0 }),
      ...fill("rocks", 130, [[12, 200, 6]]),
    ],
    scenery: [
      placed(farm, "barn", f[4]! + 55, 70, 90, 2),
      placed(farm, "barn", f[12]! + 75, -60, 270, 2),
    ],
  }),

  hills: base(hills, {
    title: "track.hills",
    challenge: 2,
    signature: "jumps",
    laps: 3,
    rivalPace: 0.03,
    environment: "hills",
    music: "forest-walk",
    parts: [
      items(h[0]! + 60),
      items(h[6]! + 30),
      pad(h[0]! + 90),
      pad(h[8]! + 20),
      ramp(h[4]! + 64, 14, 11),
      ramp(h[10]! + 30, 7, 10),
      acorns(h[4]! + 62, h[4]! + 98, 0, 6),
      acorns(h[2]! + 12, h[2]! + 70),
      sign(h[1]! - 14, "right"),
      sign(h[5]! - 14, "right"),
    ],
    sections: [sect(h[4]! + 66, h[4]! + 76, { gap: true, edge: "none" })],
    scatter: [
      ...fill("trees", 100, [
        [9, 28, 16],
        [28, 120, 36],
        [120, 300, 30],
      ]),
      ...fill("flowers", 110, [[5, 30, 36]], { clear: 0 }),
      ...fill("rocks", 120, [
        [8, 40, 6],
        [40, 200, 6],
      ]),
    ],
  }),

  beach: base(beach, {
    title: "track.beach",
    challenge: 3,
    signature: "surfaces",
    laps: 3,
    rivalPace: 0.02,
    environment: "beach",
    music: "surf-rock",
    parts: [
      items(b[0]! + 70),
      items(b[10]! + 100),
      pad(b[10]! + 30),
      pad(b[6]! + 25),
      pad(b[0]! + 100),
      acorns(b[10]! + 40, b[10]! + 100),
      acorns(b[10]! + 130, b[10]! + 195, -3),
      sign(b[1]! - 14, "right"),
      sign(b[3]! - 14, "left"),
      sign(b[5]! - 14, "right"),
      sign(b[7]! - 14, "right"),
      sign(b[11]! - 14, "right"),
    ],
    sections: [
      sect(b[10]! + 5, b[10]! + 95, { surface: "boardwalk", edge: "rail" }),
      sect(b[10]! + 110, b[10]! + 200, {
        surface: "sand",
        edge: "none",
        verge: 10,
        vergeSurface: "sand",
      }),
      sect(b[12]! + 4, b[12]! + 56, {
        surface: "sand",
        edge: "none",
        verge: 10,
        vergeSurface: "sand",
      }),
      sect(b[6]! + 5, b[6]! + 55, { surface: "shallow-water", edge: "none" }),
    ],
    changes: [
      {
        lap: 2,
        surface: {
          from: Math.round(b[0]! + 20),
          to: Math.round(b[0]! + 105),
          surface: "shallow-water",
        },
        note: "note.tide",
      },
    ],
    scatter: [
      ...fill("palms", 100, [
        [9, 30, 9],
        [30, 120, 22],
        [120, 300, 20],
      ]),
      ...fill(
        "shells",
        110,
        [
          [5, 26, 26],
          [26, 90, 22],
        ],
        { clear: 0 },
      ),
      ...fill("rocks", 120, [[12, 220, 7.5]]),
    ],
  }),

  caves: base(caves, {
    title: "track.caves",
    challenge: 3,
    signature: "splits",
    laps: 3,
    rivalPace: 0.02,
    scenery: lamps(caves, "crystal", 36, 8, 1),
    environment: "caves",
    music: "forest-walk",
    parts: [
      items(v[0]! + 70),
      items(v[4]! + 10),
      pad(v[2]! + 30),
      pad(v[8]! + 28),
      pad(v[10]! + 30),
      acorns(v[2]! + 10, v[2]! + 60),
      acorns(v[4]! + 20, v[4]! + 110, 0, 8),
      acorns(v[6]! + 8, v[6]! + 70),
      sign(v[1]! - 14, "right"),
      sign(v[5]! - 14, "left"),
    ],
    branches: [
      {
        id: "pool",
        kind: "split",
        from: Math.round(v[4]! + 8),
        to: Math.round(v[4]! + 124),
        entry: "left",
        risk: "narrow",
        width: 10,
        points: [
          caves.at(v[4]! + 40, -15, -3),
          caves.at(v[4]! + 72, -22, -3),
          caves.at(v[4]! + 102, -15, -2),
        ] as Pt[],
        sections: [{ from: 10, to: 100, surface: "glow", edge: "wall" }],
      },
    ],
    sections: [
      sect(v[0]! + 40, v[0]! + 120, { tunnel: true, edge: "wall" }),
      sect(v[3]!, v[3]! + 70, { tunnel: true, edge: "wall" }),
      sect(v[6]!, v[6]! + 90, { tunnel: true, edge: "wall" }),
      sect(v[2]! + 10, v[2]! + 55, { surface: "glow" }),
      sect(v[10]! + 8, v[10]! + 56, { surface: "shallow-water" }),
    ],
    scatter: [
      ...fill("crystals", 100, [
        [7, 30, 14],
        [30, 110, 30],
        [110, 260, 26],
      ]),
      ...fill("coral", 110, [
        [6, 40, 12],
        [40, 120, 14],
      ]),
    ],
  }),

  cliffs: base(cliffs, {
    title: "track.cliffs",
    challenge: 4,
    signature: "wind",
    laps: 3,
    rivalPace: 0.025,
    environment: "cliffs",
    music: "surf-rock",
    parts: [
      items(k[0]! + 80),
      items(k[4]! + 40),
      pad(k[2]! + 28),
      pad(k[4]! + 35),
      pad(k[16]! + 25),
      acorns(k[2]! + 8, k[2]! + 70),
      acorns(k[4]! + 10, k[4]! + 90, 3),
      sign(k[1]! - 14, "right"),
      sign(k[3]! - 14, "right"),
      sign(k[5]! - 14, "right"),
      sign(k[7]! - 14, "right"),
      sign(k[9]! - 14, "left"),
      sign(k[13]! - 14, "right"),
    ],
    sections: [
      sect(0, cliffs.length - 1, { edge: "rail" }),
      sect(k[1]!, k[1]! + 110, { edgeR: "cliff", edgeL: "rail" }),
      sect(k[3]!, k[3]! + 110, { edgeR: "cliff", edgeL: "rail" }),
      sect(k[5]!, k[5]! + 86, { edgeR: "cliff", edgeL: "rail" }),
    ],
    wind: [
      { from: Math.round(k[2]! + 10), to: Math.round(k[2]! + 90), force: 7 },
      { from: Math.round(k[4]! + 5), to: Math.round(k[4]! + 90), force: -8 },
    ],
    scatter: [
      ...fill("trees", 100, [
        [10, 30, 10],
        [30, 120, 22],
        [120, 280, 20],
      ]),
      ...fill("rocks", 110, [
        [8, 40, 10],
        [40, 220, 12],
      ]),
    ],
    scenery: [placed(cliffs, "lighthouse", k[8]! + 20, 45, 0, 2.2)],
  }),

  snow: base(snow, {
    title: "track.snow",
    challenge: 4,
    signature: "ice",
    laps: 3,
    environment: "snow",
    music: "forest-walk",
    parts: [
      items(n[0]! + 70),
      items(n[6]! + 40),
      pad(n[2]! + 25),
      pad(n[4]! + 35),
      pad(n[8]! + 30),
      acorns(n[2]! + 8, n[2]! + 52),
      acorns(n[4]! + 10, n[4]! + 72, 3),
      sign(n[1]! - 14, "right"),
      sign(n[3]! - 14, "left"),
      sign(n[5]! - 14, "right"),
      sign(n[7]! - 14, "right"),
    ],
    sections: [
      sect(n[0]! + 20, n[0]! + 120, { surface: "ice", edge: "none" }),
      sect(n[4]! + 6, n[4]! + 76, { surface: "ice", edge: "none" }),
      sect(n[6]! + 6, n[6]! + 86, {
        surface: "snow",
        edge: "none",
        verge: 9,
        vergeSurface: "snow",
      }),
      sect(n[8]! + 8, n[8]! + 72, { surface: "ice", edge: "none" }),
    ],
    scatter: [
      ...fill("trees", 100, [
        [9, 28, 14],
        [28, 110, 32],
        [110, 280, 28],
      ]),
      ...fill("folk", 110, [[10, 60, 3.3]]),
      ...fill("rocks", 120, [[10, 220, 9]]),
    ],
  }),

  town: base(town, {
    title: "track.town",
    challenge: 4,
    signature: "timed-hazards",
    laps: 3,
    environment: "town",
    music: "happy-tune",
    parts: [
      items(w[0]! + 50),
      items(w[8]! + 120),
      pad(w[2]! + 100),
      pad(w[6]! + 20),
      pad(w[8]! + 130),
      acorns(w[2]! + 20, w[2]! + 70),
      acorns(w[8]! + 90, w[8]! + 125),
      acorns(w[10]! + 4, w[10]! + 28),
      sign(w[1]! - 14, "right"),
      sign(w[3]! - 14, "left"),
      sign(w[5]! - 14, "left"),
      sign(w[7]! - 14, "left"),
      sign(w[9]! - 14, "right"),
      sign(w[11]! - 14, "right"),
    ],
    hazards: [
      {
        kind: "gate",
        s: Math.round(w[0]! + 70),
        period: 6,
        phase: 0,
        active: 2.5,
        model: "gate-bar",
      },
      {
        kind: "roller",
        s: Math.round(w[2]! + 105),
        to: Math.round(w[2]! + 105),
        lat: -6,
        period: 5,
        phase: 0.3,
        active: 3,
        model: "barrel",
      },
      {
        kind: "drawbridge",
        s: Math.round(w[8]! + 70),
        to: Math.round(w[8]! + 86),
        period: 10,
        phase: 0,
        active: 4,
        model: "drawbridge",
      },
    ],
    sections: [
      sect(0, town.length - 1, { edge: "wall" }),
      sect(w[8]! + 18, w[8]! + 62, { bridge: true, edge: "rail" }),
    ],
    scatter: [
      ...fill("houses", 100, [
        [8, 30, 10],
        [30, 100, 16],
        [100, 220, 14],
      ]),
      ...fill("trees", 110, [
        [6, 24, 14],
        [24, 120, 22],
      ]),
    ],
    scenery: [
      placed(town, "clock-tower", w[4]! + 10, 40, 0, 1.6),
      ...lamps(town, "lamp-post", 36, 7.5),
    ],
  }),

  summit: base(summit, {
    title: "track.summit",
    challenge: 5,
    signature: "remix",
    laps: 3,
    environment: "summit",
    music: "surf-rock",
    parts: [
      items(u[0]! + 70),
      items(u[6]! + 30),
      pad(u[2]! + 30),
      pad(u[4]! + 20),
      pad(u[8]! + 40),
      pad(u[10]! + 30),
      ramp(u[6]! + 58, 14, 11),
      acorns(u[4]! + 12, u[4]! + 52),
      acorns(u[8]! + 10, u[8]! + 60, 3),
      sign(u[1]! - 14, "right"),
      sign(u[5]! - 14, "left"),
      sign(u[7]! - 14, "right"),
      sign(u[9]! - 14, "right"),
    ],
    sections: [
      sect(u[3]! - 6, u[3]! + 22 * Math.PI * 2 + 6, {
        sticky: true,
        edge: "wall",
        surface: "glow",
      }),
      sect(u[6]!, u[6]! + 90, { surface: "ice", edge: "none" }),
      sect(u[8]! + 10, u[8]! + 70, { surface: "snow", edge: "none" }),
      sect(u[6]! + 62, u[6]! + 70, { gap: true, edge: "none" }),
    ],
    wind: [{ from: Math.round(u[10]! + 8), to: Math.round(u[10]! + 64), force: 7 }],
    scatter: [
      ...fill("pillars", 100, [
        [8, 30, 6],
        [30, 140, 12],
      ]),
      ...fill("trees", 110, [
        [9, 30, 12],
        [30, 130, 26],
        [130, 280, 22],
      ]),
      ...fill("rocks", 120, [[12, 220, 7.5]]),
    ],
  }),
};
