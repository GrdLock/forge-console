/**
 * The 3D models of Whizzwood Rally as data (`data/models.json`): karts, wheels, racers, flags,
 * track things and scenery, each a few primitives with flat colours. Model space: Y up, +Z
 * forward, X right, metres. A kart is about 2.4 m long and 1.7 m wide.
 */
type Json = Record<string, unknown>;
type V = [number, number, number];

const part = (s: string, p: V, size: number[], c: string, extra: Json = {}): Json => ({
  s,
  p,
  size,
  c,
  ...extra,
});
const box = (p: V, size: V, c: string, e: Json = {}) => part("box", p, size, c, e);
const rbox = (p: V, size: V, c: string, e: Json = {}) => part("rbox", p, size, c, e);
const ball = (p: V, size: V, c: string, e: Json = {}) => part("sphere", p, size, c, e);
const cyl = (p: V, size: V, c: string, e: Json = {}) => part("cylinder", p, size, c, e);
const cone = (p: V, size: [number, number], c: string, e: Json = {}) => part("cone", p, size, c, e);
const wedge = (p: V, size: V, c: string, e: Json = {}) => part("wedge", p, size, c, e);
const torus = (p: V, size: [number, number], c: string, e: Json = {}) =>
  part("torus", p, size, c, e);

const models: Record<string, Json> = {};
const add = (id: string, size: V, parts: Json[], extra: Json = {}) => {
  if (parts.length > 48) throw new Error(`${id} has ${parts.length} parts`);
  models[id] = { size, parts, ...extra };
};

const MOUNTS = {
  wheelFL: [-0.86, 0.36, 0.82],
  wheelFR: [0.86, 0.36, 0.82],
  wheelRL: [-0.9, 0.4, -0.8],
  wheelRR: [0.9, 0.4, -0.8],
  seat: [0, 0.62, -0.15],
  flag: [0, 0.95, -1.1],
};
const DARK = "#2a2438";
const STEEL = "#8d96a6";

// ---- kart bodies (colour from the paint: `$tint`) -------------------------------------------------
const kartBase = (extra: Json[], tuning: { w?: number; len?: number } = {}): Json[] => {
  const w = tuning.w ?? 1.5;
  const l = tuning.len ?? 2.3;
  return [
    rbox([0, 0.5, 0], [w, 0.42, l], "$tint"),
    rbox([0, 0.45, 0.95], [w * 0.8, 0.34, 0.7], "$tint"),
    box([0, 0.3, 0], [w * 0.7, 0.15, l * 0.9], DARK),
    rbox([0, 0.95, -0.62], [w * 0.7, 0.55, 0.25], "#2f2a48"),
    ball([-w * 0.35, 0.58, 1.3], [0.28, 0.22, 0.22], "#fff4b0", { glow: true }),
    ball([w * 0.35, 0.58, 1.3], [0.28, 0.22, 0.22], "#fff4b0", { glow: true }),
    cyl([0.25, 0.6, -1.2], [0.22, 0.5, 0.2], STEEL, { r: [70, 0, 0] }),
    ...extra,
  ];
};

add(
  "kart-sprout",
  [0.9, 1.3, 1.3],
  kartBase([
    // a little leaf on the nose
    wedge([0, 0.78, 1.15], [0.5, 0.14, 0.5], "#6cd05a", { r: [0, 0, 0] }),
    ball([0, 0.72, 1.12], [0.22, 0.2, 0.22], "#3a9a3a"),
  ]),
  { shadow: 1.6, mounts: MOUNTS },
);

add(
  "kart-acorn",
  [0.9, 1.3, 1.2],
  kartBase(
    [
      // a cap over the nose like an acorn's
      ball([0, 0.78, 0.9], [1.0, 0.5, 0.9], "#8a5a34"),
      cyl([0, 1.05, 0.9], [0.08, 0.28, 0.12], "#5a3a22"),
    ],
    { w: 1.4, len: 2.1 },
  ),
  { shadow: 1.5, mounts: MOUNTS },
);

add(
  "kart-berry",
  [0.95, 1.3, 1.3],
  kartBase([
    ball([0, 0.8, 0.95], [1.0, 0.7, 0.9], "#ff4f6d"),
    ball([-0.2, 0.95, 1.2], [0.14, 0.14, 0.14], "#ffe0e6"),
    ball([0.25, 0.9, 1.15], [0.14, 0.14, 0.14], "#ffe0e6"),
    cone([0, 1.2, 0.9], [0.4, 0.25], "#4cc24c"),
  ]),
  { shadow: 1.6, mounts: MOUNTS },
);

add(
  "kart-teapot",
  [1.0, 1.4, 1.4],
  kartBase(
    [
      ball([0, 0.95, 0.1], [1.15, 0.8, 1.2], "#f2ecd6"),
      cyl([0, 1.4, 0.1], [0.3, 0.2, 0.2], "#c9a24a"),
      wedge([0, 0.95, 0.9], [0.18, 0.2, 0.6], "#f2ecd6", { r: [-10, 0, 0] }),
      torus([0.7, 0.95, -0.1], [0.5, 0.1], "#c9a24a", { r: [0, 90, 0] }),
    ],
    { w: 1.6 },
  ),
  { shadow: 1.7, mounts: { ...MOUNTS, seat: [0, 0.9, -0.3] } },
);

add(
  "kart-log",
  [1.0, 1.3, 1.5],
  [
    cyl([0, 0.55, 0], [0.9, 2.6, 0.9], "#9b6a3e", { r: [90, 0, 0] }),
    cyl([0, 0.55, 1.31], [0.8, 0.05, 0.8], "#e6c49a", { r: [90, 0, 0] }),
    box([0, 0.3, 0], [1.1, 0.15, 2.2], DARK),
    rbox([0, 1.0, -0.65], [0.9, 0.55, 0.25], "$tint"),
    ball([-0.5, 0.65, 1.3], [0.26, 0.22, 0.22], "#fff4b0", { glow: true }),
    ball([0.5, 0.65, 1.3], [0.26, 0.22, 0.22], "#fff4b0", { glow: true }),
    cyl([0.25, 0.6, -1.3], [0.22, 0.5, 0.2], STEEL, { r: [70, 0, 0] }),
    ball([0, 0.95, 0.7], [0.45, 0.25, 0.3], "$tint"),
  ],
  { shadow: 1.7, mounts: { ...MOUNTS, seat: [0, 0.82, -0.1] } },
);

add(
  "kart-comet",
  [0.95, 1.3, 1.4],
  kartBase(
    [
      wedge([0, 0.9, -1.05], [1.2, 0.3, 0.5], "#ffd84a"),
      box([-0.65, 0.62, 0.2], [0.1, 0.1, 1.2], "#ffd84a"),
      box([0.65, 0.62, 0.2], [0.1, 0.1, 1.2], "#ffd84a"),
      cone([0, 0.62, 1.55], [0.5, 0.9], "#ff7a3c", { r: [90, 0, 0] }),
    ],
    { w: 1.4, len: 2.5 },
  ),
  { shadow: 1.6, mounts: MOUNTS },
);

// ---- wheels (one wheel; the kart's mounts place four) ------------------------------------------
const wheel = (r: number, w: number, tyre: string, hub: string, extra: Json[] = []): Json[] => [
  cyl([0, 0, 0], [r * 2, w, r * 2], tyre, { r: [0, 0, 90], role: "wheel", rate: 1 }),
  cyl([0, 0, 0], [r * 1.1, w + 0.04, r * 1.1], hub, { r: [0, 0, 90], role: "wheel", rate: 1 }),
  ...extra,
];
add("wheels-std", [0.4, 0.7, 0.4], wheel(0.36, 0.3, DARK, "#d8d8e4"), { mount: "wheel" });
add(
  "wheels-chunky",
  [0.5, 0.9, 0.5],
  wheel(0.46, 0.42, "#3a3340", "#ffb13c", [
    box([0, 0.46, 0], [0.12, 0.1, 0.1], "#4a4350", { role: "wheel", rate: 1 }),
  ]),
  { mount: "wheel" },
);
add("wheels-slim", [0.3, 0.7, 0.3], wheel(0.34, 0.16, DARK, "#7ad0ff"), { mount: "wheel" });
add(
  "wheels-spiky",
  [0.45, 0.8, 0.45],
  [
    ...wheel(0.4, 0.3, "#2b2b46", "#ff5a7a"),
    ...[0, 60, 120].map((a) =>
      box([0, 0, 0], [0.14, 0.18, 0.95], "#c8c8e0", { r: [a, 0, 0], role: "wheel", rate: 1 }),
    ),
  ],
  { mount: "wheel" },
);
add(
  "wheels-glow",
  [0.4, 0.7, 0.4],
  [
    ...wheel(0.38, 0.3, "#27304a", "#7dffe0"),
    torus([0, 0, 0], [0.8, 0.07], "#7dffe0", { r: [0, 0, 90], glow: true, role: "wheel", rate: 1 }),
  ],
  { mount: "wheel" },
);

// ---- racers (they sit on the seat mount: big head, bright back) --------------------------------
interface Critter {
  fur: string;
  belly: string;
  accent: string;
  /** The scarf (white by default). */
  scarf?: string;
  /** Head shape and what is on it. */
  extras: Json[];
  tail?: Json[];
  head?: [number, number, number];
}
/** A racer is drawn 1.4 times the size of the model's units: the chase camera sees it from behind. */
const RACER_SCALE = 1.4;
const scaled = (parts: Json[], k: number): Json[] =>
  parts.map((q) => ({
    ...q,
    p: (q.p as number[]).map((v) => +(v * k).toFixed(3)),
    size: (q.size as number[]).map((v) => +(v * k).toFixed(3)),
  }));
const critter = (id: string, c: Critter) => {
  const [hx, hy, hz] = c.head ?? [0.95, 0.85, 0.9];
  add(
    id,
    [0.7, 2.4, 0.7],
    scaled(
      [
        // the jersey (bright, so the back reads as a colour), a white back patch with the fur
        // colour in it, and a scarf that flutters
        rbox([0, 0.42, 0], [0.8, 0.8, 0.6], c.accent),
        ball([0, 0.5, -0.5], [0.46, 0.46, 0.1], "#ffffff"),
        ball([0, 0.5, -0.56], [0.24, 0.24, 0.08], c.fur),
        box([0, 0.78, 0.02], [0.9, 0.18, 0.66], c.scarf ?? "#ffffff", {
          role: "sway",
          rate: 2,
          amp: 0.05,
        }),
        box([0, 0.55, -0.42], [0.3, 0.6, 0.1], c.scarf ?? "#ffffff", {
          role: "sway",
          rate: 6,
          amp: 0.25,
        }),
        // head
        ball([0, 1.2, 0.05], [hx, hy, hz], c.fur, { role: "bob", rate: 3, amp: 0.03 }),
        ball([0, 1.12, 0.38], [0.55, 0.42, 0.4], c.belly),
        ball([-0.24, 1.3, 0.42], [0.2, 0.24, 0.12], "#ffffff"),
        ball([0.24, 1.3, 0.42], [0.2, 0.24, 0.12], "#ffffff"),
        ball([-0.24, 1.29, 0.5], [0.1, 0.12, 0.06], "#1f1a2e"),
        ball([0.24, 1.29, 0.5], [0.1, 0.12, 0.06], "#1f1a2e"),
        ball([0, 1.12, 0.58], [0.16, 0.12, 0.12], "#2a2030"),
        // arms on the wheel
        cyl([-0.45, 0.55, 0.3], [0.16, 0.5, 0.16], c.fur, { r: [70, 0, 15] }),
        cyl([0.45, 0.55, 0.3], [0.16, 0.5, 0.16], c.fur, { r: [70, 0, -15] }),
        ...c.extras,
        ...(c.tail ?? []),
      ],
      RACER_SCALE,
    ),
    { shadow: 0, mount: "seat" },
  );
};

critter("racer-dog", {
  fur: "#d89a58",
  belly: "#fff0d6",
  accent: "#e5484d",
  extras: [
    rbox([-0.62, 1.2, 0], [0.3, 0.85, 0.34], "#6b3d1c", {
      r: [0, 0, 18],
      role: "wiggle",
      rate: 5,
      amp: 0.15,
    }),
    rbox([0.62, 1.2, 0], [0.3, 0.85, 0.34], "#6b3d1c", {
      r: [0, 0, -18],
      role: "wiggle",
      rate: 5,
      amp: 0.15,
    }),
  ],
  tail: [
    cyl([0, 0.7, -0.62], [0.2, 0.8, 0.12], "#fff0d6", {
      r: [-50, 0, 0],
      role: "wiggle",
      rate: 9,
      amp: 0.5,
    }),
  ],
});
critter("racer-rabbit", {
  fur: "#f4efe9",
  belly: "#ffffff",
  accent: "#3fa7ff",
  extras: [
    rbox([-0.2, 1.95, -0.05], [0.18, 0.95, 0.2], "#f4efe9", {
      r: [0, 0, 6],
      role: "wiggle",
      rate: 6,
      amp: 0.2,
    }),
    rbox([0.2, 1.95, -0.05], [0.18, 0.95, 0.2], "#f4efe9", {
      r: [0, 0, -6],
      role: "wiggle",
      rate: 6,
      amp: 0.2,
    }),
    rbox([-0.2, 1.95, 0.02], [0.08, 0.7, 0.1], "#ffb3c8", { r: [0, 0, 6] }),
    rbox([0.2, 1.95, 0.02], [0.08, 0.7, 0.1], "#ffb3c8", { r: [0, 0, -6] }),
  ],
  tail: [
    ball([0, 0.55, -0.6], [0.35, 0.35, 0.35], "#ffffff", { role: "wiggle", rate: 10, amp: 0.2 }),
  ],
});
critter("racer-tortoise", {
  fur: "#7fbf6a",
  belly: "#d8f0b8",
  accent: "#f2a93b",
  head: [0.8, 0.7, 0.8],
  extras: [
    ball([0, 0.78, -0.35], [1.15, 0.8, 0.95], "#58934a"),
    ball([0, 0.98, -0.35], [0.7, 0.35, 0.6], "#7fbf6a"),
    ball([-0.3, 0.85, -0.7], [0.3, 0.25, 0.3], "#d6e29a"),
    ball([0.3, 0.85, -0.7], [0.3, 0.25, 0.3], "#d6e29a"),
  ],
});
critter("racer-frog", {
  fur: "#59c96a",
  belly: "#e6ffd0",
  accent: "#ffcf3a",
  head: [1.05, 0.7, 0.85],
  extras: [
    ball([-0.3, 1.62, 0.2], [0.34, 0.34, 0.34], "#59c96a"),
    ball([0.3, 1.62, 0.2], [0.34, 0.34, 0.34], "#59c96a"),
    ball([-0.3, 1.64, 0.34], [0.2, 0.22, 0.12], "#ffffff"),
    ball([0.3, 1.64, 0.34], [0.2, 0.22, 0.12], "#ffffff"),
    ball([-0.3, 1.64, 0.4], [0.1, 0.12, 0.06], "#1f1a2e"),
    ball([0.3, 1.64, 0.4], [0.1, 0.12, 0.06], "#1f1a2e"),
  ],
});
critter("racer-fox", {
  fur: "#f07a2c",
  belly: "#ffffff",
  accent: "#2d3b7a",
  extras: [
    cone([-0.32, 1.85, 0], [0.3, 0.55], "#f07a2c", {
      r: [0, 0, 8],
      role: "wiggle",
      rate: 7,
      amp: 0.15,
    }),
    cone([0.32, 1.85, 0], [0.3, 0.55], "#f07a2c", {
      r: [0, 0, -8],
      role: "wiggle",
      rate: 7,
      amp: 0.15,
    }),
  ],
  tail: [
    ball([0, 0.7, -0.8], [0.5, 0.45, 1.0], "#f07a2c", { role: "wiggle", rate: 8, amp: 0.3 }),
    ball([0, 0.7, -1.25], [0.34, 0.3, 0.4], "#ffffff", { role: "wiggle", rate: 8, amp: 0.3 }),
  ],
});
critter("racer-squirrel", {
  fur: "#b8743a",
  belly: "#f6dfb4",
  accent: "#44b36a",
  extras: [
    cone([-0.28, 1.8, 0], [0.26, 0.4], "#b8743a", { r: [0, 0, 6] }),
    cone([0.28, 1.8, 0], [0.26, 0.4], "#b8743a", { r: [0, 0, -6] }),
  ],
  tail: [
    ball([0, 1.0, -0.75], [0.55, 1.2, 0.6], "#c98644", { role: "wiggle", rate: 6, amp: 0.2 }),
    ball([0, 1.45, -0.8], [0.4, 0.5, 0.45], "#e8b57a", { role: "wiggle", rate: 6, amp: 0.2 }),
  ],
});
critter("racer-badger", {
  fur: "#6f7480",
  belly: "#f0f0f4",
  accent: "#ff8a3c",
  head: [1.0, 0.85, 0.95],
  extras: [
    box([0, 1.25, 0.3], [0.2, 0.82, 0.65], "#23222c"),
    ball([-0.38, 1.7, 0], [0.26, 0.26, 0.22], "#6f7480"),
    ball([0.38, 1.7, 0], [0.26, 0.26, 0.22], "#6f7480"),
  ],
});
critter("racer-lamb", {
  fur: "#fbf6ec",
  belly: "#f6d9c0",
  accent: "#ff8fb8",
  extras: [
    ball([0, 1.7, 0], [0.9, 0.5, 0.8], "#fffaf0"),
    ball([-0.3, 1.6, 0.1], [0.4, 0.4, 0.4], "#fffaf0"),
    ball([0.3, 1.6, 0.1], [0.4, 0.4, 0.4], "#fffaf0"),
    rbox([-0.55, 1.2, 0], [0.4, 0.2, 0.25], "#e8d2c0", {
      r: [0, 0, -12],
      role: "wiggle",
      rate: 4,
      amp: 0.1,
    }),
    rbox([0.55, 1.2, 0], [0.4, 0.2, 0.25], "#e8d2c0", {
      r: [0, 0, 12],
      role: "wiggle",
      rate: 4,
      amp: 0.1,
    }),
  ],
  tail: [ball([0, 0.6, -0.55], [0.4, 0.4, 0.4], "#fffaf0", { role: "wiggle", rate: 9, amp: 0.2 })],
});
critter("racer-comet", {
  fur: "#ffcf5a",
  belly: "#fff4d0",
  accent: "#2a2a44",
  extras: [
    ball([-0.18, 1.1, 0.5], [0.08, 0.3, 0.06], "#3a2a1a", { r: [0, 0, 8] }),
    ball([0.18, 1.1, 0.5], [0.08, 0.3, 0.06], "#3a2a1a", { r: [0, 0, -8] }),
    ball([-0.3, 1.95, 0], [0.22, 0.22, 0.2], "#ffcf5a"),
    ball([0.3, 1.95, 0], [0.22, 0.22, 0.2], "#ffcf5a"),
  ],
  tail: [
    cyl([0, 0.7, -0.9], [0.18, 1.0, 0.08], "#ffcf5a", {
      r: [-70, 0, 0],
      role: "wiggle",
      rate: 11,
      amp: 0.4,
    }),
    ball([0, 0.9, -1.3], [0.28, 0.24, 0.3], "#2a2a44", { role: "wiggle", rate: 11, amp: 0.4 }),
  ],
});

// ---- flags (on the flag mount) ---------------------------------------------------------------------
const flagPole = (): Json => cyl([0, 0.55, 0], [0.06, 1.1, 0.06], "#e8e8f0");
const flagOf = (id: string, shapes: Json[]): void =>
  add(id, [0.4, 1.3, 0.3], [flagPole(), ...shapes], { mount: "flag" });
flagOf("flag-none", [ball([0, 1.1, 0], [0.14, 0.14, 0.14], "#ffd84a")]);
flagOf("flag-red", [
  box([0.3, 0.9, 0], [0.6, 0.4, 0.04], "#ff4f4f", { role: "sway", rate: 8, amp: 0.3 }),
]);
flagOf("flag-leaf", [
  wedge([0.28, 0.92, 0], [0.55, 0.12, 0.35], "#5ccf5a", { role: "sway", rate: 7, amp: 0.3 }),
]);
flagOf("flag-star", [
  box([0.3, 0.9, 0], [0.6, 0.4, 0.04], "#3a56d8", { role: "sway", rate: 8, amp: 0.3 }),
  ball([0.3, 0.9, 0.03], [0.2, 0.2, 0.06], "#ffe14a", { role: "sway", rate: 8, amp: 0.3 }),
]);
flagOf("flag-wave", [
  box([0.3, 0.95, 0], [0.6, 0.18, 0.04], "#3fa7ff", { role: "sway", rate: 8, amp: 0.3 }),
  box([0.3, 0.77, 0], [0.6, 0.18, 0.04], "#7ad8ff", { role: "sway", rate: 8, amp: 0.3 }),
]);
flagOf("flag-acorn", [
  ball([0.28, 0.9, 0], [0.34, 0.3, 0.1], "#9a6a3a", { role: "sway", rate: 8, amp: 0.3 }),
  ball([0.28, 1.02, 0], [0.38, 0.16, 0.1], "#6a4426", { role: "sway", rate: 8, amp: 0.3 }),
]);
flagOf("flag-flame", [
  cone([0.2, 0.95, 0], [0.4, 0.7], "#ff7a2a", { role: "sway", rate: 12, amp: 0.2 }),
  cone([0.2, 0.9, 0.02], [0.24, 0.45], "#ffd84a", { role: "sway", rate: 12, amp: 0.2 }),
]);
flagOf("flag-snow", [
  ball([0.28, 0.92, 0], [0.4, 0.4, 0.06], "#ffffff", { role: "sway", rate: 6, amp: 0.3 }),
  ball([0.28, 0.92, 0.03], [0.2, 0.2, 0.06], "#9be0ff", { role: "sway", rate: 6, amp: 0.3 }),
]);

// ---- items and pickups ---------------------------------------------------------------------------
add(
  "item-box",
  [0.7, 1.4, 0.7],
  [
    rbox([0, 0, 0], [1.1, 1.1, 1.1], "#ffd84a", { role: "spin", rate: 1.4 }),
    rbox([0, 0, 0], [0.7, 0.7, 1.2], "#ff7a3c", { role: "spin", rate: 1.4 }),
    rbox([0, 0, 0], [1.2, 0.7, 0.7], "#ff7a3c", { role: "spin", rate: 1.4 }),
    ball([0, 0, 0], [0.5, 0.5, 0.5], "#ffffff", { glow: true, role: "pulse", rate: 3, amp: 0.2 }),
  ],
  { shadow: 0.9 },
);
add(
  "acorn",
  [0.22, 0.42, 0.22],
  [
    ball([0, -0.035, 0], [0.3, 0.35, 0.3], "#b8743a", { role: "spin", rate: 2 }),
    ball([0, 0.1, 0], [0.35, 0.18, 0.35], "#7a4a24", { role: "spin", rate: 2 }),
    cyl([0, 0.21, 0], [0.04, 0.1, 0.04], "#5a3a22", { role: "spin", rate: 2 }),
  ],
  { shadow: 0.35 },
);
add(
  "puddle",
  [1, 0.2, 1],
  [
    cyl([0, 0.04, 0], [2.2, 0.08, 2.2], "#6b5a2a"),
    cyl([0, 0.09, 0], [1.4, 0.06, 1.4], "#8a7436"),
    ball([0.4, 0.15, 0.2], [0.35, 0.2, 0.35], "#a28a40", { role: "bob", rate: 3, amp: 0.1 }),
  ],
);
add(
  "puff",
  [0.6, 1, 0.6],
  [
    ball([0, 0.5, 0], [0.9, 0.8, 0.9], "#ffffff", { role: "wiggle", rate: 10, amp: 0.1 }),
    ball([-0.28, 0.5, 0.2], [0.5, 0.5, 0.5], "#ffffff"),
    ball([0.28, 0.5, 0.2], [0.5, 0.5, 0.5], "#ffffff"),
    ball([-0.15, 0.55, 0.42], [0.14, 0.18, 0.08], "#1f1a2e"),
    ball([0.15, 0.55, 0.42], [0.14, 0.18, 0.08], "#1f1a2e"),
  ],
  { shadow: 0.6 },
);
add(
  "boost-pad",
  [3, 0.2, 3],
  [
    box([0, 0.03, 0], [6, 0.06, 6], "#ff9a2a"),
    wedge([0, 0.07, 1.2], [3.4, 0.06, 1.8], "#fff2a0", { glow: true }),
    wedge([0, 0.07, -0.6], [3.4, 0.06, 1.8], "#fff2a0", { glow: true }),
  ],
);

// ---- hazards and track things -----------------------------------------------------------------------
add(
  "barrel",
  [1.2, 2.4, 1.2],
  [
    cyl([0, 1, 0], [2.0, 2.0, 2.0], "#a8683a", { r: [0, 0, 90], role: "spin", rate: 4 }),
    cyl([0, 1, 0.7], [2.06, 0.18, 2.06], "#5a3a22", { r: [0, 0, 90], role: "spin", rate: 4 }),
    cyl([0, 1, -0.7], [2.06, 0.18, 2.06], "#5a3a22", { r: [0, 0, 90], role: "spin", rate: 4 }),
  ],
  { shadow: 1.3 },
);
add(
  "gate-bar",
  [8, 2.8, 0.5],
  [
    box([-7.4, 1.3, 0], [0.5, 2.6, 0.5], "#c8c8d8"),
    box([7.4, 1.3, 0], [0.5, 2.6, 0.5], "#c8c8d8"),
    box([0, 1.0, 0], [14.2, 0.5, 0.4], "#ff4f4f"),
    box([-4.5, 1.0, 0], [2.4, 0.52, 0.42], "#ffffff"),
    box([0, 1.0, 0], [2.4, 0.52, 0.42], "#ffffff"),
    box([4.5, 1.0, 0], [2.4, 0.52, 0.42], "#ffffff"),
    ball([-7.4, 2.8, 0], [0.5, 0.5, 0.5], "#ffd84a", {
      glow: true,
      role: "pulse",
      rate: 4,
      amp: 0.2,
    }),
    ball([7.4, 2.8, 0], [0.5, 0.5, 0.5], "#ffd84a", {
      glow: true,
      role: "pulse",
      rate: 4,
      amp: 0.2,
    }),
  ],
);
add(
  "drawbridge",
  [7.5, 0.6, 7.5],
  [
    box([0, -0.1, 0], [14, 0.5, 14], "#9b6a3e"),
    ...[-5, -2.5, 0, 2.5, 5].map((z) => box([0, 0.17, z], [13.6, 0.06, 0.18], "#7a4f2c")),
    box([-6.9, 0.45, 0], [0.3, 0.7, 14], "#e8e8f0"),
    box([6.9, 0.45, 0], [0.3, 0.7, 14], "#e8e8f0"),
  ],
);
add(
  "geyser",
  [2, 6, 2],
  [
    torus([0, 0.1, 0], [3.2, 0.5], "#d8f0ff"),
    cyl([0, 2.5, 0], [1.5, 5, 0.8], "#bfe8ff", { role: "pulse", rate: 6, amp: 0.15 }),
    ball([0, 5.2, 0], [1.4, 1.0, 1.4], "#ffffff", { role: "bob", rate: 4, amp: 0.2 }),
  ],
);
add(
  "arch-start",
  [8, 6, 1],
  [
    box([-8, 2.5, 0], [0.8, 5, 0.8], "#e8e8f0"),
    box([8, 2.5, 0], [0.8, 5, 0.8], "#e8e8f0"),
    box([0, 5.2, 0], [17, 1.2, 0.8], "#ffd84a"),
    ...[-6, -2, 2, 6].flatMap((x, i) => [
      box([x, 5.2, 0.45], [2, 0.6, 0.1], i % 2 ? "#ffffff" : "#2a2438"),
    ]),
  ],
);
add(
  "sign-arrow",
  [1.2, 3, 0.4],
  [
    cyl([0, 1.0, 0], [0.18, 2, 0.18], "#8a8aa0"),
    rbox([0, 2.2, 0], [1.8, 1.1, 0.2], "#ffd84a"),
    wedge([0, 2.2, 0.12], [1.1, 0.7, 0.06], "#2a2438", { r: [0, 0, -90] }),
  ],
);
add(
  "sign-bend",
  [1.2, 3, 0.4],
  [
    cyl([0, 1.0, 0], [0.18, 2, 0.18], "#8a8aa0"),
    rbox([0, 2.2, 0], [1.5, 1.5, 0.2], "#ff9a2a"),
    wedge([0, 2.2, 0.12], [0.8, 0.8, 0.06], "#ffffff", { r: [0, 0, -45] }),
  ],
);

// ---- scenery ---------------------------------------------------------------------------------------------
const treeRound = (id: string, leaf: string, leaf2: string, trunk = "#7a5232", h = 1) =>
  add(
    id,
    [2, 5.5 * h, 2],
    [
      cyl([0, 1.2 * h, 0], [0.55, 2.4 * h, 0.4], trunk),
      ball([0, 3.4 * h, 0], [3.4, 2.8 * h, 3.4], leaf, { role: "sway", rate: 1.2, amp: 0.02 }),
      ball([0.9, 3.0 * h, 0.3], [2.2, 1.8 * h, 2.2], leaf2),
      ball([-0.8, 3.9 * h, -0.4], [2.0, 1.7 * h, 2.0], leaf2),
    ],
    { shadow: 2.2 },
  );
treeRound("tree-round", "#4fbf5a", "#6bd06a");
treeRound("tree-autumn", "#f08a2c", "#ffb13c");
treeRound("tree-blossom", "#ff9ec8", "#ffc4dd");
treeRound("tree-tall", "#3fa860", "#58c27a", "#6a4a30", 1.5);
const pine = (id: string, a: string, b: string, snow = false) =>
  add(
    id,
    [1.8, 7, 1.8],
    [
      cyl([0, 0.9, 0], [0.5, 1.8, 0.4], "#6a4a30"),
      cone([0, 2.6, 0], [3.2, 2.6], a),
      cone([0, 4.0, 0], [2.6, 2.4], b),
      cone([0, 5.3, 0], [1.8, 2.0], a),
      ...(snow
        ? [cone([0, 5.9, 0], [1.1, 1.0], "#ffffff"), cone([0, 4.6, 0], [1.7, 0.9], "#f4fbff")]
        : []),
    ],
    { shadow: 1.8 },
  );
pine("tree-pine", "#2f8f55", "#3fa862");
pine("tree-snowpine", "#2f7a6a", "#3f9a80", true);
add(
  "bush",
  [1.2, 1.4, 1.2],
  [
    ball([0, 0.5, 0], [1.8, 1.2, 1.6], "#47b04f"),
    ball([0.5, 0.45, 0.3], [1.1, 0.9, 1.0], "#5cc460"),
    ball([0.3, 0.8, 0.4], [0.18, 0.18, 0.18], "#ff5a7a"),
    ball([-0.4, 0.7, -0.3], [0.18, 0.18, 0.18], "#ff5a7a"),
  ],
  { shadow: 1.2 },
);
add(
  "rock",
  [1.2, 1.5, 1.2],
  [
    ball([0, 0.6, 0], [2.0, 1.4, 1.7], "#9aa0ae"),
    ball([0.7, 0.35, 0.4], [1.0, 0.7, 0.9], "#aab0be"),
  ],
  { shadow: 1.4 },
);
add(
  "rock-big",
  [3, 4, 3],
  [
    ball([0, 2, 0], [5.5, 4, 5], "#8e94a4"),
    ball([1.6, 1.2, 1.2], [3, 2.4, 2.6], "#a0a6b6"),
    ball([-1.4, 3.0, -0.5], [2.8, 2.2, 2.4], "#9aa0ae"),
  ],
  { shadow: 3.5 },
);
add(
  "flower",
  [0.4, 0.8, 0.4],
  [
    cyl([0, 0.25, 0], [0.05, 0.5, 0.05], "#3a9a3a"),
    ball([0, 0.55, 0], [0.34, 0.2, 0.34], "#ffd84a"),
    ...[0, 72, 144, 216, 288].map((a) =>
      ball(
        [Math.sin((a * Math.PI) / 180) * 0.22, 0.55, Math.cos((a * Math.PI) / 180) * 0.22],
        [0.22, 0.14, 0.22],
        "#ff7aa8",
      ),
    ),
  ],
  { shadow: 0 },
);
add(
  "mushroom",
  [0.5, 0.9, 0.5],
  [
    cyl([0, 0.25, 0], [0.22, 0.5, 0.2], "#f6efe0"),
    ball([0, 0.6, 0], [0.9, 0.55, 0.9], "#ff4f5a"),
    ball([0.2, 0.78, 0.1], [0.16, 0.1, 0.16], "#ffffff"),
    ball([-0.2, 0.74, -0.15], [0.14, 0.1, 0.14], "#ffffff"),
  ],
  { shadow: 0.5 },
);
add(
  "haybale",
  [1.0, 1.2, 1.2],
  [
    cyl([0, 0.6, 0], [1.2, 1.4, 1.2], "#e6c24a", { r: [0, 0, 90] }),
    cyl([0, 0.6, 0], [1.22, 0.08, 1.22], "#b89430", { r: [0, 0, 90] }),
  ],
  { shadow: 1.1 },
);
add(
  "fence-post",
  [0.3, 1.4, 1.5],
  [
    box([0, 0.55, 0], [0.22, 1.1, 0.22], "#9b6a3e"),
    box([0, 0.9, 0.9], [0.1, 0.12, 1.8], "#b8864e"),
    box([0, 0.5, 0.9], [0.1, 0.12, 1.8], "#b8864e"),
  ],
  { shadow: 0 },
);
add(
  "barn",
  [4, 5, 5],
  [
    box([0, 1.6, 0], [6, 3.2, 8], "#c8453a"),
    wedge([0, 3.9, 0], [6.4, 1.6, 8], "#8a2e2a", { r: [0, 90, 0] }),
    box([0, 1.0, 4.02], [2.4, 2.0, 0.1], "#f4ece0"),
    box([0, 1.0, 4.07], [0.12, 2.0, 0.1], "#c8453a"),
    box([0, 2.7, 4.04], [1.0, 0.8, 0.1], "#f4ece0"),
  ],
  { shadow: 5 },
);
add(
  "windmill",
  [3, 9, 3],
  [
    cone([0, 3.0, 0], [4.2, 6], "#f2e4cc"),
    cone([0, 6.6, 0], [4.6, 1.6], "#a64a3a"),
    box([0, 4.4, 1.5], [0.5, 0.5, 0.8], "#5a3a22"),
    ...[0, 90, 180, -90].map((a) =>
      box([0, 0, 0], [0.5, 5.0, 0.1], "#f6f0e4", {
        p: [0, 5.2, 2.1],
        r: [0, 0, a],
        role: "spin",
        rate: 0.8,
      }),
    ),
  ],
  { shadow: 3 },
);
add(
  "lighthouse",
  [3, 14, 3],
  [
    cyl([0, 4, 0], [4, 8, 3], "#f4f4f8"),
    cyl([0, 2, 0], [4.2, 2.2, 3.7], "#e6484e"),
    cyl([0, 6, 0], [3.6, 2, 3.2], "#e6484e"),
    cyl([0, 8.5, 0], [4.2, 0.4, 4.2], "#2a2438"),
    cyl([0, 9.5, 0], [2.4, 1.8, 2.4], "#bfe8ff"),
    ball([0, 9.5, 0], [1.4, 1.4, 1.4], "#fff6a0", { glow: true, role: "pulse", rate: 2, amp: 0.2 }),
    cone([0, 11.2, 0], [3.2, 1.6], "#e6484e"),
  ],
  { shadow: 3 },
);
add(
  "house-small",
  [3, 5, 3],
  [
    box([0, 1.4, 0], [4, 2.8, 4], "#f4e4c8"),
    wedge([0, 3.4, 0], [4.6, 1.8, 4.6], "#b84a3a", { r: [0, 90, 0] }),
    box([0, 0.9, 2.02], [0.9, 1.8, 0.1], "#6a4a30"),
    box([-1.2, 1.8, 2.02], [0.7, 0.7, 0.1], "#9be0ff"),
    box([1.2, 1.8, 2.02], [0.7, 0.7, 0.1], "#9be0ff"),
  ],
  { shadow: 3 },
);
add(
  "house-tall",
  [3, 8, 3],
  [
    box([0, 2.6, 0], [3.6, 5.2, 3.6], "#e8c8d8"),
    wedge([0, 6.0, 0], [4.2, 1.8, 4.2], "#4a6ab8", { r: [0, 90, 0] }),
    ...[1.2, 3.2].flatMap((y) => [
      box([-0.9, y, 1.82], [0.7, 0.8, 0.1], "#9be0ff"),
      box([0.9, y, 1.82], [0.7, 0.8, 0.1], "#9be0ff"),
    ]),
  ],
  { shadow: 3 },
);
add(
  "clock-tower",
  [3, 16, 3],
  [
    box([0, 5, 0], [5, 10, 5], "#d8c8a8"),
    box([0, 11.5, 0], [5.6, 3, 5.6], "#c8b894"),
    cone([0, 14.6, 0], [6.2, 3.2], "#4a8a6a"),
    cyl([0, 11.5, 2.9], [2.4, 0.2, 2.4], "#fffaf0", { r: [90, 0, 0] }),
    box([0, 11.8, 3.05], [0.12, 0.9, 0.06], "#2a2438", { role: "spin", rate: 0.2 }),
    box([0, 11.5, 3.05], [0.8, 0.12, 0.06], "#2a2438", { role: "spin", rate: 0.05 }),
  ],
  { shadow: 4 },
);
add(
  "lamp-post",
  [0.4, 4, 0.4],
  [
    cyl([0, 1.6, 0], [0.18, 3.2, 0.18], "#4a4a62"),
    ball([0, 3.4, 0], [0.7, 0.7, 0.7], "#fff2a0", { glow: true }),
  ],
  { shadow: 0 },
);
add(
  "ice-spike",
  [1, 3.5, 1],
  [
    cone([0, 1.4, 0], [1.4, 3.0], "#bfe8ff"),
    cone([0.8, 0.8, 0.3], [0.9, 1.7], "#9fd8ff"),
    cone([-0.7, 0.6, -0.2], [0.7, 1.3], "#d6f2ff"),
  ],
  { shadow: 1.3 },
);
add(
  "snowman",
  [1, 3, 1],
  [
    ball([0, 0.7, 0], [1.5, 1.4, 1.5], "#ffffff"),
    ball([0, 1.75, 0], [1.1, 1.0, 1.1], "#ffffff"),
    ball([0, 2.5, 0], [0.8, 0.75, 0.8], "#ffffff"),
    cone([0, 2.5, 0.5], [0.16, 0.5], "#ff8a3c", { r: [90, 0, 0] }),
    ball([-0.15, 2.65, 0.35], [0.1, 0.1, 0.1], "#1f1a2e"),
    ball([0.15, 2.65, 0.35], [0.1, 0.1, 0.1], "#1f1a2e"),
    box([0, 2.0, 0.3], [1.2, 0.16, 0.5], "#e5484d"),
  ],
  { shadow: 1 },
);
add(
  "igloo",
  [3, 2.5, 3],
  [
    ball([0, 0.2, 0], [4.8, 3.4, 4.8], "#f4fbff"),
    box([0, 0.7, 2.2], [1.4, 1.4, 1.2], "#dfeefa"),
    box([0, 0.55, 2.82], [0.9, 1.1, 0.1], "#2a3a52"),
  ],
  { shadow: 3 },
);
add(
  "crystal",
  [1, 3, 1],
  [
    cone([0, 1.4, 0], [1.2, 2.8], "#c88aff", { glow: true, role: "pulse", rate: 1.5, amp: 0.05 }),
    cone([0.7, 0.8, 0.2], [0.8, 1.6], "#8ad0ff", { glow: true }),
    cone([-0.6, 0.6, -0.3], [0.7, 1.2], "#ff8ad8", { glow: true }),
  ],
  { shadow: 1 },
);
add(
  "stalagmite",
  [1, 3, 1],
  [cone([0, 1.6, 0], [1.5, 3.2], "#8a7a9a"), cone([0.8, 0.8, 0.2], [0.9, 1.6], "#9a8aaa")],
  { shadow: 1.2 },
);
add(
  "coral",
  [1, 2, 1],
  [
    cyl([0, 0.8, 0], [0.5, 1.6, 0.3], "#ff6a8a"),
    cyl([0.4, 1.1, 0], [0.3, 1.2, 0.2], "#ff8aa8", { r: [0, 0, -30] }),
    cyl([-0.4, 1.0, 0], [0.3, 1.0, 0.2], "#ff8aa8", { r: [0, 0, 30] }),
  ],
  { shadow: 0.8 },
);
add(
  "beach-umbrella",
  [1.5, 2.6, 1.5],
  [
    cyl([0, 1.1, 0], [0.1, 2.2, 0.1], "#f4f4f8"),
    cone([0, 2.3, 0], [3.0, 0.9], "#ff5a5a"),
    cone([0, 2.31, 0], [1.6, 0.9], "#ffffff", { r: [0, 45, 0] }),
  ],
  { shadow: 1.5 },
);
add(
  "star-pillar",
  [1.5, 8, 1.5],
  [
    cyl([0, 3, 0], [1.4, 6, 1.0], "#4a3a8a"),
    ball([0, 6.6, 0], [1.6, 1.6, 1.6], "#ffe14a", { glow: true, role: "spin", rate: 1 }),
    torus([0, 6.6, 0], [2.6, 0.12], "#ffffff", { glow: true, role: "spin", rate: 2 }),
  ],
  { shadow: 1.5 },
);
add(
  "balloon",
  [1, 3, 1],
  [
    ball([0, 2.6, 0], [1.6, 1.9, 1.6], "#ff6a8a", { role: "bob", rate: 1.2, amp: 0.2 }),
    cyl([0, 1.2, 0], [0.03, 2.4, 0.03], "#e8e8f0"),
  ],
  { shadow: 0 },
);

// ---- surfaces: what each model is made of (the renderer paints the texture; this only names it) --------
// A model's `surface` is the default for its parts; a part can name its own. Colours stay the
// model's: the texture only adds grain, so a kart is still the paint's colour.
const SURFACES: Record<string, string> = {
  "wheels-std": "metal",
  "wheels-chunky": "metal",
  "wheels-slim": "metal",
  "wheels-spiky": "metal",
  bush: "grass",
  flower: "fabric",
  mushroom: "fabric",
  rock: "rock",
  "rock-big": "rock",
  stalagmite: "rock",
  coral: "rock",
  haybale: "grass",
  "fence-post": "wood",
  barn: "wood",
  windmill: "wood",
  lighthouse: "brick",
  "house-small": "brick",
  "house-tall": "brick",
  "clock-tower": "brick",
  "lamp-post": "metal",
  "ice-spike": "snow",
  snowman: "snow",
  igloo: "snow",
  barrel: "wood",
  drawbridge: "wood",
  acorn: "wood",
  balloon: "fabric",
  "beach-umbrella": "fabric",
  "star-pillar": "rock",
  puddle: "water",
};
const isModel = (id: string, prefix: string) => id.startsWith(prefix);
for (const [id, model] of Object.entries(models)) {
  const parts = model.parts as Json[];
  if (isModel(id, "racer-"))
    model.surface = "fabric"; // fur and cloth grain on the animals
  else if (isModel(id, "kart-")) {
    model.surface = "painted";
    // the steel pipe and the dark underbody are metal; the body takes the paint's colour
    for (const p of parts) if (p.c === STEEL || p.c === DARK) p.surface = "metal";
  } else if (isModel(id, "tree-")) {
    model.surface = "grass"; // leaves
    for (const p of parts) if (p.s === "cylinder") p.surface = "wood"; // the trunk
  } else if (SURFACES[id]) model.surface = SURFACES[id];
  // roofs and spires are painted, whatever the walls are
  if (["house-small", "house-tall", "barn", "clock-tower", "windmill", "lighthouse"].includes(id))
    for (const p of parts) if (p.s === "wedge" || p.s === "cone") p.surface = "painted";
}

export const MODELS = models;
