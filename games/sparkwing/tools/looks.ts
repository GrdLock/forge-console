/**
 * The vector art for Sparkwing and the Six Sky Chimes. Play looks are centred on (0, 0) and seen
 * from above (nose up); HUD looks stand on their feet. Every machine is a wind-up toy: round
 * shaded bodies, a dark outline, a highlight up-left (the sun is top-left, as on the ground),
 * big eyes, and a wind-up key on the back. Units are tiles (40 px).
 */
import {
  type Json,
  OUT,
  anim,
  ball,
  box,
  circle,
  dark,
  ellipse,
  eye,
  flutter,
  gearPts,
  hover,
  light,
  line,
  mirror,
  ngon,
  part,
  poly,
  rect,
  rivets,
  spin,
  starPts,
} from "./art.ts";

const looks: Record<string, Json> = {};
/** Adds a look; a part with more than 24 shapes (the schema's limit) is split into several. */
const add = (id: string, size: [number, number], parts: Json[], extra: Json = {}) => {
  const out: Json[] = [];
  for (const p of parts) {
    const shapes = p.shapes as Json[];
    for (let i = 0; i < shapes.length; i += 24) out.push({ ...p, shapes: shapes.slice(i, i + 24) });
  }
  looks[id] = { size, parts: out, ...extra };
};

// ---- shared pieces ---------------------------------------------------------------------------

/** A wind-up key on a toy's back: a stem and two loops, turning slowly. */
const windKey = (x: number, y: number, s = 1, color = "#e8b64a"): Json =>
  part(
    [
      rect(x - 0.04 * s, y, 0.08 * s, 0.22 * s, dark(color, 0.2), 0.02),
      ellipse(x - 0.16 * s, y + 0.26 * s, 0.13 * s, 0.09 * s, color),
      ellipse(x + 0.16 * s, y + 0.26 * s, 0.13 * s, 0.09 * s, color),
      circle(x, y + 0.24 * s, 0.06 * s, light(color), null),
    ],
    {
      pivot: [x, y + 0.24 * s],
      z: -1,
      anim: anim({
        idle: { sx: [0.6, 4] },
        run: { sx: [0.6, 6] },
        attack: { sx: [0.6, 9] },
        hurt: { sx: [0.9, 14] },
        hit: { sx: [0.6, 12] },
      }),
    },
  );
/** Two friendly eyes. */
const eyes = (y: number, dx: number, r: number): Json[] => [eye(-dx, y, r), eye(dx, y, r)];
/** A cheeky smile. */
const grin = (y: number, w = 0.12): Json => line([-w, y, 0, y + w * 0.5, w, y], OUT, 0.04);
/** A small cannon pointing down the screen (towards the player, who flies below). */
const muzzle = (x: number, y: number, len = 0.3, w = 0.12, color = "#5a5466"): Json[] => [
  rect(x - w / 2, y, w, len, color, 0.03),
  rect(x - w / 2 - 0.02, y + len - 0.06, w + 0.04, 0.08, dark(color, 0.3), 0.02),
];

// ---- the craft ---------------------------------------------------------------------------------

const CRAFT_COLOURS: Record<string, [string, string]> = {
  "": ["#ff8a3d", "#ffd166"], // sunset orange, the Sparkwing's own
  mint: ["#3dcf9a", "#c8f7a0"],
  sky: ["#4aa8ff", "#bde3ff"],
  berry: ["#d94fa0", "#ffc2e2"],
  plum: ["#8c62e0", "#e3d0ff"],
  lemon: ["#f2c230", "#fff3a8"],
  snow: ["#e9eef7", "#9fb6d6"],
  gold: ["#e8b030", "#fff0a0"],
};

function craft(id: string, body: string, trim: string, golden = false): void {
  const wing = golden ? "#fff1b8" : "#d6f3ff";
  const vein = golden ? "#e0a830" : "#7fc4e6";
  const wingShape = (x: number, y: number, rx: number, ry: number, a: number): Json[] => {
    const pts: number[] = [];
    for (let i = 0; i < 18; i++) {
      const t = (i / 18) * Math.PI * 2;
      const ex = Math.cos(t) * rx;
      const ey = Math.sin(t) * ry;
      pts.push(x + ex * Math.cos(a) - ey * Math.sin(a), y + ex * Math.sin(a) + ey * Math.cos(a));
    }
    const tip = [x + Math.cos(a) * rx * 0.85, y + Math.sin(a) * rx * 0.85];
    return [
      poly(pts, wing, OUT, true, 0.04),
      line([x, y, tip[0]!, tip[1]!], vein, 0.035),
      line(
        [x + Math.cos(a) * rx * 0.3, y + Math.sin(a) * rx * 0.3 - 0.06, tip[0]!, tip[1]! - 0.05],
        vein,
        0.02,
      ),
    ];
  };
  add(
    id,
    [0.75, 0.8],
    [
      // the four dragonfly wings shimmer
      flutter(
        [
          ...wingShape(-0.5, 0.18, 0.5, 0.14, -0.25),
          ...wingShape(0.5, 0.18, 0.5, 0.14, 0.25 + Math.PI).map((s) => s),
        ],
        44,
        0.1,
        -2,
      ),
      flutter(
        [
          ...wingShape(-0.56, -0.18, 0.6, 0.17, 0.12),
          ...wingShape(0.56, -0.18, 0.6, 0.17, Math.PI - 0.12),
        ],
        40,
        0.12,
        -1,
      ),
      // the tail and its little fins
      part([
        poly([-0.32, 0.62, 0.32, 0.62, 0.22, 0.78, -0.22, 0.78], trim),
        rect(-0.09, 0.38, 0.18, 0.4, body, 0.06),
        rect(-0.04, 0.6, 0.08, 0.2, dark(body, 0.2), 0.03, null),
      ]),
      // the body
      hover(
        [
          ...ball(0, 0.02, 0.27, 0.62, body),
          // a stripe and rivets
          rect(-0.27, 0.22, 0.54, 0.09, trim, 0, null),
          ...rivets(-0.16, 0.42, 0.16, 0.42, 3, dark(body, 0.35)),
          // the cockpit, with Zuzu in it
          ellipse(0, -0.12, 0.2, 0.22, "#3a2a4a"),
          // ears
          poly([-0.08, -0.2, -0.27, -0.52, -0.02, -0.3], "#f2b46a"),
          poly([0.08, -0.2, 0.27, -0.52, 0.02, -0.3], "#f2b46a"),
          poly([-0.08, -0.24, -0.2, -0.44, -0.04, -0.3], "#ffd9ec", null),
          poly([0.08, -0.24, 0.2, -0.44, 0.04, -0.3], "#ffd9ec", null),
          circle(0, -0.12, 0.13, "#f7c98a"),
          ellipse(0, -0.07, 0.07, 0.05, "#fff1dc", null),
          circle(0, -0.1, 0.025, OUT, null),
          // goggles on her brow
          rect(-0.12, -0.21, 0.24, 0.05, "#5a4a6a", 0.02, null),
          circle(-0.06, -0.19, 0.035, "#9fe3ff", null),
          circle(0.06, -0.19, 0.035, "#9fe3ff", null),
          // the nose and its hub
          ellipse(0, -0.56, 0.16, 0.1, trim),
          circle(0, -0.6, 0.06, "#4a3a5a", null),
        ],
        { run: { y: [0.02, 10] }, special: { sx: [0.9, 18] } },
        { z: 0 },
      ),
      // the propeller, a blur that flickers
      part(
        [
          ellipse(0, -0.64, 0.42, 0.05, "#f4f0ff", null),
          ellipse(0, -0.64, 0.3, 0.03, "#ffffff", null),
        ],
        {
          z: 2,
          anim: anim({
            idle: { sx: [0.35, 60] },
            run: { sx: [0.35, 70] },
            attack: { sx: [0.35, 70] },
            hurt: { sx: [0.5, 30] },
            special: { sx: [0.35, 70] },
            happy: { sx: [0.35, 70] },
          }),
        },
      ),
    ],
  );
}
for (const [k, [b, t]] of Object.entries(CRAFT_COLOURS)) {
  craft(k ? `sparkwing-${k}` : "sparkwing", b, t, k === "gold");
}

/** The hitbox dot shown in focus: a white dot in a pink ring. */
add(
  "hitbox",
  [0.15, 0.15],
  [part([circle(0, 0, 0.14, "#ff4f8b", "#ffffff", 0.04), circle(0, 0, 0.07, "#ffffff", null)])],
);
/** The roll's cooldown ring (scaled by the sim as it fills). */
add("roll-ring", [0.9, 0.9], [part([line([...ngon(0, 0, 0.85, 15), 0.85, 0], "#bff3ff", 0.05)])]);
/** A wingmate: a little round bird that flies beside you. */
add(
  "wingmate",
  [0.35, 0.35],
  [
    flutter(
      [ellipse(-0.3, 0.02, 0.22, 0.09, "#ffffff"), ellipse(0.3, 0.02, 0.22, 0.09, "#ffffff")],
      30,
      0.3,
      -1,
    ),
    hover([
      ...ball(0, 0, 0.2, 0.24, "#7ad0ff"),
      poly([-0.06, -0.24, 0.06, -0.24, 0, -0.36], "#ffb02e"),
      ...eyes(-0.08, 0.08, 0.06),
      poly([-0.08, 0.2, 0.08, 0.2, 0, 0.36], "#4a9ad8"),
    ]),
  ],
);
/** The bomb's spark as it flies: a star in a ring. */
add(
  "bomb-spark",
  [0.4, 0.4],
  [
    part(
      [
        circle(0, 0, 0.36, "#fff5c0", null),
        poly(starPts(0, 0, 0.13, 0.32, 5), "#ffd23f"),
        circle(0, 0, 0.08, "#ffffff", null),
      ],
      {
        anim: anim({ idle: { rot: [3.1, 6] } }),
      },
    ),
  ],
);

// ---- bullets and shots (drawn in bulk; no animation) ------------------------------------------

/** An enemy bullet: a light halo, a dark ring and a bright core, so it reads on any ground. */
const orb = (id: string, r: number, core: string, halo: string) =>
  add(
    id,
    [r, r],
    [
      part([
        circle(0, 0, r, halo, null),
        circle(0, 0, r * 0.74, OUT, null),
        circle(0, 0, r * 0.62, core, null),
        circle(-r * 0.2, -r * 0.2, r * 0.24, "#ffffff", null),
      ]),
    ],
  );
orb("b-round", 0.22, "#ff4f8b", "#ffd6e8");
orb("b-small", 0.15, "#ff6a3d", "#ffe0c8");
orb("b-big", 0.34, "#c14fff", "#f0d6ff");
orb("b-blue", 0.2, "#3d8bff", "#d6e8ff");
add(
  "b-petal",
  [0.14, 0.3],
  [
    part([
      ellipse(0, 0, 0.17, 0.32, "#fff0c8", null),
      ellipse(0, 0, 0.12, 0.26, OUT, null),
      ellipse(0, 0, 0.09, 0.22, "#ff9f1c", null),
      ellipse(0, -0.08, 0.04, 0.08, "#ffffff", null),
    ]),
  ],
);
add(
  "b-star",
  [0.26, 0.26],
  [
    part([
      poly(starPts(0, 0, 0.14, 0.3, 5), "#fff4c0", null),
      poly(starPts(0, 0, 0.1, 0.24, 5), OUT, null),
      poly(starPts(0, 0, 0.08, 0.2, 5), "#ffd23f", null),
    ]),
  ],
);
add(
  "b-flake",
  [0.24, 0.24],
  [
    part([
      circle(0, 0, 0.24, "#e4f6ff", null),
      poly(starPts(0, 0, 0.08, 0.2, 6), OUT, null),
      poly(starPts(0, 0, 0.06, 0.16, 6), "#7fd4ff", null),
    ]),
  ],
);
add(
  "s-seed",
  [0.1, 0.22],
  [
    part([
      ellipse(0, 0, 0.12, 0.24, "#fff8c8", null),
      ellipse(0, 0.02, 0.08, 0.18, "#9be15d", null),
      ellipse(0, -0.06, 0.04, 0.07, "#ffffff", null),
    ]),
  ],
);
add(
  "s-lance",
  [0.1, 0.5],
  [
    part([
      rect(-0.12, -0.5, 0.24, 1.0, "#c8f4ff", 0.1, null),
      rect(-0.06, -0.48, 0.12, 0.96, "#ffffff", 0.05, null),
    ]),
  ],
);
add(
  "s-bee",
  [0.16, 0.16],
  [
    part([
      ellipse(-0.1, -0.05, 0.08, 0.05, "#ffffff", null),
      ellipse(0.1, -0.05, 0.08, 0.05, "#ffffff", null),
      ellipse(0, 0, 0.1, 0.13, "#ffd23f", OUT, 0.03),
      rect(-0.09, -0.01, 0.18, 0.04, OUT, 0, null),
    ]),
  ],
);
add(
  "s-mate",
  [0.08, 0.14],
  [part([ellipse(0, 0, 0.08, 0.15, "#e8f8ff", null), ellipse(0, 0, 0.05, 0.1, "#7ad0ff", null)])],
);
add(
  "glint",
  [0.3, 0.3],
  [
    part(
      [poly(starPts(0, 0, 0.05, 0.3, 4), "#ffffff", null), circle(0, 0, 0.08, "#fff6c0", null)],
      {
        anim: anim({ idle: { sx: [0.4, 20], sy: [0.4, 20] } }),
      },
    ),
  ],
);

// the lance pattern: a thin warning line, then a beam (both stretched by the sim with sy)
add("lance-warn", [0.08, 0.5], [part([rect(-0.04, -0.5, 0.08, 1, "#ffd6e8", 0, null)])]);
add(
  "lance-beam",
  [0.35, 0.5],
  [
    part([
      rect(-0.4, -0.5, 0.8, 1, "#ffd6e8", 0, null),
      rect(-0.25, -0.5, 0.5, 1, "#ff6aa8", 0, null),
      rect(-0.1, -0.5, 0.2, 1, "#ffffff", 0, null),
    ]),
  ],
);

// ---- pickups -----------------------------------------------------------------------------------

const capsule = (id: string, color: string, icon: Json[]) =>
  add(
    id,
    [0.4, 0.3],
    [
      hover(
        [
          rect(-0.42, -0.28, 0.84, 0.56, color, 0.28),
          rect(-0.36, 0.02, 0.72, 0.2, dark(color, 0.18), 0.1, null),
          rect(-0.32, -0.22, 0.4, 0.1, light(color, 0.5), 0.05, null),
          circle(0, 0, 0.21, "#fff8ee"),
          ...icon,
        ],
        { idle: { y: [0.05, 4], rot: [0.1, 3] } },
      ),
    ],
  );
capsule("cap-spread", "#ff5a5a", [
  line([0, 0.1, -0.12, -0.1], "#ff5a5a", 0.05),
  line([0, 0.1, 0, -0.13], "#ff5a5a", 0.05),
  line([0, 0.1, 0.12, -0.1], "#ff5a5a", 0.05),
]);
capsule("cap-lance", "#3d8bff", [rect(-0.04, -0.14, 0.08, 0.28, "#3d8bff", 0.03, null)]);
capsule("cap-bees", "#f2b72a", [
  ellipse(-0.07, -0.06, 0.06, 0.04, "#cfe8ff", null),
  ellipse(0.07, -0.06, 0.06, 0.04, "#cfe8ff", null),
  ellipse(0, 0.02, 0.07, 0.1, "#f2b72a", OUT, 0.03),
]);
add(
  "pchip",
  [0.25, 0.25],
  [
    hover(
      [
        poly(ngon(0, 0, 0.26, 6, Math.PI / 6), "#9a5cff"),
        poly(ngon(0.03, 0.03, 0.18, 6, Math.PI / 6), "#6a36c8", null),
        poly(ngon(-0.02, -0.02, 0.16, 6, Math.PI / 6), "#b98cff", null),
        circle(-0.08, -0.08, 0.05, "#ffffff", null),
      ],
      { idle: { rot: [0.3, 3] } },
    ),
  ],
);
add(
  "bomb-item",
  [0.32, 0.32],
  [
    hover([
      ...ball(0, 0.02, 0.3, 0.3, "#3a3550"),
      poly(starPts(0, 0.02, 0.08, 0.2, 5), "#ffd23f", null),
      rect(-0.06, -0.36, 0.12, 0.12, "#8a8494", 0.02),
      line([0, -0.36, 0.08, -0.46, 0.04, -0.52], "#c9a47a", 0.04),
      circle(0.04, -0.54, 0.06, "#ffef8a", null),
    ]),
  ],
);
const heartPts = (cx: number, cy: number, s: number): number[] => {
  const pts: number[] = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push(cx + (x / 34) * s, cy - (y / 34) * s);
  }
  return pts;
};
add(
  "pip-item",
  [0.3, 0.3],
  [
    hover([
      poly(ngon(0, 0, 0.32, 20), "#e8f8ff"),
      poly(heartPts(0, 0.02, 0.42), "#ff5a8a"),
      ellipse(-0.07, -0.06, 0.05, 0.035, "#ffffff", null),
    ]),
  ],
);
add(
  "mate-item",
  [0.32, 0.32],
  [
    hover([
      poly(ngon(0, 0, 0.32, 20), "#e8f8ff"),
      ...ball(0, 0.02, 0.14, 0.16, "#7ad0ff"),
      ellipse(-0.2, 0, 0.1, 0.05, "#ffffff"),
      ellipse(0.2, 0, 0.1, 0.05, "#ffffff"),
      poly([-0.04, -0.13, 0.04, -0.13, 0, -0.21], "#ffb02e", null),
    ]),
  ],
);
add(
  "star",
  [0.22, 0.22],
  [
    hover(
      [
        poly(starPts(0, 0, 0.12, 0.26, 5), "#ffd23f"),
        poly(starPts(-0.02, -0.02, 0.06, 0.14, 5), "#fff3a8", null),
      ],
      { idle: { rot: [0.4, 5] } },
    ),
  ],
);
add(
  "feather",
  [0.3, 0.45],
  [
    hover(
      [
        poly(ngon(0, 0, 0.5, 20), "#fff6c8", null),
        poly([0, -0.42, 0.2, -0.15, 0.16, 0.2, 0, 0.36, -0.14, 0.15, -0.18, -0.15], "#ffc93a"),
        line([0, -0.36, 0, 0.44], "#b07a1a", 0.04),
        line([0, -0.1, 0.14, -0.22], "#e0a020", 0.025),
        line([0, 0.05, -0.13, -0.06], "#e0a020", 0.025),
        line([0, 0.15, 0.12, 0.05], "#e0a020", 0.025),
      ],
      { idle: { rot: [0.15, 3], y: [0.05, 3] } },
    ),
  ],
);
add(
  "cache",
  [0.5, 0.5],
  [
    part([
      ...box(-0.5, -0.45, 1, 0.9, "#b07c48"),
      rect(-0.5, -0.08, 1, 0.14, "#e8b64a", 0, null),
      poly(starPts(0, -0.02, 0.06, 0.14, 5), "#fff3a8", null),
    ]),
  ],
);

// ---- stage 1: Harbour Isles --------------------------------------------------------------------

add(
  "glider",
  [0.5, 0.45],
  [
    hover(
      [
        // a folded paper glider with a key and two dot eyes
        poly([0, -0.5, 0.55, 0.32, 0.1, 0.16, 0, 0.4, -0.1, 0.16, -0.55, 0.32], "#fdf8ee"),
        poly([0, -0.5, 0.1, 0.16, 0, 0.4], "#e3dccd", null),
        line([0, -0.46, 0, 0.36], "#c9c0ae", 0.03),
        line([-0.4, 0.22, -0.1, 0.12], "#7ab0d8", 0.05),
        line([0.4, 0.22, 0.1, 0.12], "#7ab0d8", 0.05),
        ...eyes(-0.12, 0.09, 0.07),
      ],
      { run: { rot: [0.08, 6] } },
    ),
  ],
);
add(
  "glider-red",
  [0.5, 0.45],
  [
    hover([
      poly([0, -0.5, 0.55, 0.32, 0.1, 0.16, 0, 0.4, -0.1, 0.16, -0.55, 0.32], "#ffd6d0"),
      poly([0, -0.5, 0.1, 0.16, 0, 0.4], "#f2b0a8", null),
      line([-0.4, 0.22, -0.1, 0.12], "#ff5a5a", 0.06),
      line([0.4, 0.22, 0.1, 0.12], "#ff5a5a", 0.06),
      ...eyes(-0.12, 0.09, 0.07),
    ]),
  ],
);
add(
  "buoy",
  [0.42, 0.42],
  [
    part([ellipse(0, 0.08, 0.5, 0.42, "#bfe9f2", null)], {
      anim: anim({ idle: { sx: [0.06, 3], sy: [0.06, 3] } }),
    }),
    hover(
      [
        ...ball(0, 0, 0.38, 0.38, "#ff6b4a"),
        rect(-0.38, -0.06, 0.76, 0.12, "#fff8ee", 0, null),
        circle(0, 0, 0.17, "#4a4458"),
        ...muzzle(0, 0.05, 0.28, 0.12),
        ...eyes(-0.2, 0.12, 0.06),
      ],
      { idle: { y: [0.02, 2], rot: [0.06, 2] } },
    ),
  ],
);
add(
  "duckboat",
  [0.5, 0.65],
  [
    part([poly([-0.45, 0.6, 0, 0.9, 0.45, 0.6], "#d6f4fb", null)], {
      anim: anim({ idle: { sy: [0.2, 6] } }),
    }),
    hover(
      [
        ellipse(0, 0.1, 0.42, 0.6, "#ffd23f"),
        ellipse(0.06, 0.16, 0.34, 0.5, "#e8b020", null),
        ellipse(-0.04, 0.06, 0.32, 0.48, "#ffd23f", null),
        ellipse(-0.14, -0.1, 0.12, 0.2, "#fff0a0", null),
        // the head and beak face down the screen
        ...ball(0, 0.36, 0.24, 0.22, "#ffe066"),
        poly([-0.12, 0.5, 0.12, 0.5, 0, 0.7], "#ff8a3d"),
        ...eyes(0.32, 0.1, 0.06),
        circle(0, -0.2, 0.14, "#4a4458"),
        ...muzzle(0, -0.2, 0.26, 0.1),
      ],
      { idle: { rot: [0.05, 2.5] } },
    ),
    windKey(0, -0.62, 0.9),
  ],
);
add(
  "tugpup",
  [0.32, 0.32],
  [
    hover([
      ...ball(0, 0, 0.3, 0.28, "#ff8f6a"),
      ellipse(-0.36, 0.08, 0.14, 0.08, "#ff8f6a"),
      ellipse(0.36, 0.08, 0.14, 0.08, "#ff8f6a"),
      ...eyes(-0.04, 0.1, 0.07),
      grin(0.12, 0.08),
    ]),
    windKey(0, -0.4, 0.7),
  ],
);
// the Cog Barge: a long hull with turrets and a crane, seen from above
add(
  "barge-hull",
  [2.6, 7],
  [
    part([
      poly(mirror([0, -7, 1.4, -6.2, 2.4, -4.6, 2.6, -2, 2.6, 5.6, 2.3, 6.8]), "#8a5a3a"),
      poly(mirror([0, -6.6, 1.2, -5.9, 2.1, -4.5, 2.3, -2, 2.3, 5.4, 2.05, 6.4]), "#b07c48", null),
      // deck planks
      ...Array.from({ length: 9 }, (_, i) =>
        line([-2.1, -3.6 + i * 1.1, 2.1, -3.6 + i * 1.1], "#8a5a3a", 0.04),
      ),
      rect(-2.3, -1.2, 4.6, 0.3, "#5a6a7a", 0, null),
      rect(-2.3, 3.4, 4.6, 0.3, "#5a6a7a", 0, null),
      ...rivets(-2.1, -1.05, 2.1, -1.05, 12, "#9aa8b8"),
      ...rivets(-2.1, 3.55, 2.1, 3.55, 12, "#9aa8b8"),
      // a cabin with portholes and a chimney
      ...box(-1.1, 4.3, 2.2, 1.6, "#e8e0d0"),
      circle(-0.6, 5.1, 0.16, "#7ad0ff"),
      circle(0, 5.1, 0.16, "#7ad0ff"),
      circle(0.6, 5.1, 0.16, "#7ad0ff"),
      ...ball(0, 3.8, 0.4, 0.4, "#ff6b4a"),
      circle(0, 3.8, 0.2, "#3a3440"),
      // a big key on the stern
      rect(-0.12, 6.4, 0.24, 0.5, "#c89a3a", 0.05),
    ]),
    windKey(0, 6.6, 2.2),
  ],
);
add(
  "barge-turret",
  [0.5, 0.5],
  [
    part([
      circle(0, 0, 0.5, "#5a6a7a"),
      ...ball(0, 0, 0.4, 0.4, "#8a9aae"),
      ...muzzle(-0.12, 0.1, 0.45, 0.12),
      ...muzzle(0.12, 0.1, 0.45, 0.12),
      ...eyes(-0.1, 0.12, 0.07),
    ]),
  ],
);
add(
  "barge-crane",
  [0.8, 1.6],
  [
    part(
      [
        circle(0, 0, 0.5, "#5a6a7a"),
        rect(-0.15, -1.6, 0.3, 1.6, "#ffd23f", 0.05),
        ...Array.from({ length: 5 }, (_, i) =>
          line([-0.15, -1.5 + i * 0.3, 0.15, -1.35 + i * 0.3], "#b08a20", 0.04),
        ),
        circle(0, -1.6, 0.18, "#5a5466"),
        ...ball(0, 0, 0.35, 0.35, "#ff8a3d"),
        ...eyes(0, 0.12, 0.07),
      ],
      { pivot: [0, 0], anim: anim({ idle: { rot: [0.5, 0.6] }, attack: { rot: [0.8, 1.2] } }) },
    ),
  ],
);
// Tugtug: a clockwork tug-crab boss
add(
  "tug-hull",
  [3.2, 2.6],
  [
    part([
      ellipse(0, 0, 3.2, 2.6, "#c43c3c"),
      ellipse(0.25, 0.3, 2.9, 2.3, "#9e2e2e", null),
      ellipse(-0.1, -0.1, 2.85, 2.25, "#d94a4a", null),
      ellipse(0, 0, 2.6, 2.0, "#fff4e6"),
      ellipse(0.2, 0.25, 2.35, 1.75, "#e6d8c4", null),
      ellipse(-0.1, -0.1, 2.3, 1.7, "#fff4e6", null),
      // the lifebelt ring and bollards
      ...[-2.2, 2.2].flatMap((x) => [
        circle(x, -0.6, 0.28, "#5a5466"),
        circle(x, -0.6, 0.12, "#8a8494", null),
      ]),
      rect(-2.6, -0.1, 5.2, 0.2, "#c43c3c", 0, null),
      ...rivets(-2.4, 0, 2.4, 0, 14, "#9e2e2e"),
    ]),
    windKey(0, -2.9, 2.4),
  ],
);
add(
  "tug-plate",
  [0.8, 0.6],
  [
    part([
      ...box(-0.8, -0.55, 1.6, 1.1, "#7a8a9e", 0.2),
      ...rivets(-0.6, -0.4, 0.6, -0.4, 4, "#c9d2de"),
      ...rivets(-0.6, 0.4, 0.6, 0.4, 4, "#c9d2de"),
    ]),
  ],
);
add(
  "tug-core",
  [0.9, 0.9],
  [
    part(
      [
        circle(0, 0, 0.9, "#5a5466"),
        circle(0, 0, 0.72, "#ffd23f"),
        circle(0, 0, 0.55, "#3a3440", null),
        // a Bolt peeks out of the hatch
        ...ball(0, 0.05, 0.38, 0.34, "#b8c4d4"),
        ...eyes(-0.02, 0.13, 0.09),
        rect(-0.05, -0.5, 0.1, 0.22, "#8a9aae", 0.02),
        circle(0, -0.52, 0.07, "#ff5a5a", null),
      ],
      { anim: anim({ idle: { sy: [0.04, 4] }, hurt: { rot: [0.2, 30] } }) },
    ),
  ],
);
add(
  "tug-claw",
  [1.0, 1.0],
  [
    part(
      [
        ...ball(0, 0, 0.7, 0.6, "#e65a3a"),
        poly([-0.55, 0.3, -0.75, 1.1, -0.2, 0.6], "#e65a3a"),
        poly([0.55, 0.3, 0.75, 1.1, 0.2, 0.6], "#e65a3a"),
        circle(0, 0.05, 0.22, "#3a3440"),
        ...muzzle(0, 0.15, 0.4, 0.16),
      ],
      { pivot: [0, -0.6], anim: anim({ idle: { rot: [0.15, 2] }, attack: { rot: [0.3, 6] } }) },
    ),
  ],
);
add(
  "tug-stack",
  [0.5, 0.5],
  [
    part([
      circle(0, 0, 0.5, "#3a3440"),
      circle(0, 0, 0.4, "#c43c3c", null),
      circle(0, 0, 0.26, "#2a2430", null),
    ]),
  ],
);

// ---- stage 2: Redrock Canyon -------------------------------------------------------------------

add(
  "drillmole",
  [0.55, 0.6],
  [
    spin(
      [
        poly([-0.2, 0.3, 0.2, 0.3, 0, 0.75], "#c9ced8"),
        line([-0.12, 0.42, 0.12, 0.5], "#8a8f9a", 0.05),
        line([-0.08, 0.56, 0.08, 0.62], "#8a8f9a", 0.05),
      ],
      [0, 0.5],
      14,
      1,
    ),
    hover([
      ...ball(0, -0.05, 0.45, 0.42, "#a07858"),
      ellipse(0, 0.22, 0.3, 0.12, "#f2c4b8", null),
      ...eyes(0.02, 0.15, 0.08),
      rect(-0.22, -0.28, 0.44, 0.1, "#ffd23f", 0.03, null),
      circle(-0.15, -0.23, 0.04, "#ffffff", null),
      circle(0.15, -0.23, 0.04, "#ffffff", null),
    ]),
    windKey(0, -0.6, 0.7),
  ],
);
add(
  "tumbletop",
  [0.45, 0.45],
  [
    spin(
      [
        poly(gearPts(0, 0, 0.36, 0.46, 8), "#7a5cc8"),
        circle(0, 0, 0.34, "#a07cff"),
        ...[0, 1, 2].map((i) =>
          poly(
            [
              0,
              0,
              Math.cos(i * 2.1) * 0.34,
              Math.sin(i * 2.1) * 0.34,
              Math.cos(i * 2.1 + 0.8) * 0.34,
              Math.sin(i * 2.1 + 0.8) * 0.34,
            ],
            "#ffd23f",
            null,
          ),
        ),
      ],
      [0, 0],
      12,
      0,
    ),
    part([circle(0, 0, 0.16, "#fff8ee"), ...eyes(0, 0.06, 0.05)], { z: 1 }),
  ],
);
add(
  "hopkite",
  [0.55, 0.55],
  [
    hover(
      [
        poly([0, -0.6, 0.5, 0, 0, 0.6, -0.5, 0], "#2ec4b6"),
        poly([0, -0.6, 0.5, 0, 0, 0], "#ff6b6b", null),
        poly([0, 0.6, -0.5, 0, 0, 0], "#ff6b6b", null),
        line([0, -0.6, 0, 0.6], OUT, 0.04),
        line([-0.5, 0, 0.5, 0], OUT, 0.04),
        ...eyes(-0.1, 0.12, 0.07),
        line([0, 0.6, 0.15, 0.8, -0.1, 1.0, 0.1, 1.2], "#fff8ee", 0.04),
      ],
      { idle: { rot: [0.2, 3] }, run: { rot: [0.3, 5] } },
    ),
  ],
);
add(
  "nest-turret",
  [0.5, 0.5],
  [
    part([
      ellipse(0, 0.05, 0.55, 0.45, "#a07040"),
      ...Array.from({ length: 6 }, (_, i) =>
        line([-0.5 + i * 0.2, -0.2, -0.4 + i * 0.2, 0.35], "#7a5030", 0.05),
      ),
      ...ball(0, -0.05, 0.3, 0.28, "#c9ced8"),
      ...muzzle(0, 0.05, 0.4, 0.13),
      ...eyes(-0.08, 0.1, 0.06),
    ]),
  ],
);
add(
  "rockgate",
  [1.5, 0.6],
  [
    part([
      ...box(-1.5, -0.6, 3, 1.2, "#b0603e", 0.1),
      ...Array.from({ length: 3 }, (_, i) =>
        line([-1.4, -0.3 + i * 0.3, 1.4, -0.3 + i * 0.3], "#8a4630", 0.04),
      ),
      rect(-1.5, -0.1, 3, 0.2, "#5a6a7a", 0, null),
      ...rivets(-1.3, 0, 1.3, 0, 8, "#c9d2de"),
    ]),
  ],
);
add(
  "rattlerock",
  [2.0, 2.4],
  [
    spin(
      [
        poly([-1.0, 0.9, 1.0, 0.9, 0, 2.6], "#c9ced8"),
        ...[1.2, 1.6, 2.0].map((y) =>
          line([-(2.6 - y) * 0.45, y, (2.6 - y) * 0.45, y + 0.15], "#7a7f8a", 0.07),
        ),
      ],
      [0, 1.6],
      10,
      1,
    ),
    hover([
      ...ball(0, -0.2, 1.6, 1.5, "#8a6a4a"),
      rect(-1.6, -0.3, 3.2, 0.3, "#ffd23f", 0, null),
      ...rivets(-1.4, -0.15, 1.4, -0.15, 10, "#b08a20"),
      // two headlamp eyes and a big visor
      rect(-1.0, 0.2, 2.0, 0.6, "#3a3440", 0.25),
      ...eyes(0.5, 0.45, 0.22),
    ]),
    windKey(0, -1.9, 1.6),
  ],
);
add(
  "hole",
  [0.8, 0.8],
  [part([ellipse(0, 0, 0.8, 0.7, "#3a1f18"), ellipse(0.1, 0.1, 0.6, 0.5, "#1a0e0a", null)])],
);

// ---- stage 3: Mistmere Marsh -------------------------------------------------------------------

add(
  "frogtank",
  [0.7, 0.7],
  [
    hover([
      ellipse(-0.55, 0.3, 0.2, 0.3, "#3f8a4a"),
      ellipse(0.55, 0.3, 0.2, 0.3, "#3f8a4a"),
      ...ball(0, 0, 0.62, 0.66, "#5fae5a"),
      // a riveted shell on its back
      ellipse(0, -0.1, 0.48, 0.42, "#7a7f8e"),
      ellipse(0.06, -0.04, 0.4, 0.34, "#5e6372", null),
      ellipse(-0.04, -0.14, 0.38, 0.32, "#8e93a2", null),
      ...rivets(-0.3, -0.1, 0.3, -0.1, 4, "#c9ced8"),
      ...eyes(0.42, 0.24, 0.12),
      ...muzzle(0, 0.5, 0.3, 0.14),
    ]),
  ],
);
add(
  "frogtank-open",
  [0.7, 0.7],
  [
    hover([
      ellipse(-0.55, 0.3, 0.2, 0.3, "#3f8a4a"),
      ellipse(0.55, 0.3, 0.2, 0.3, "#3f8a4a"),
      ...ball(0, 0, 0.62, 0.66, "#5fae5a"),
      ellipse(0, -0.1, 0.3, 0.25, "#ffd23f"),
      circle(0, -0.1, 0.12, "#ff8a3d", null),
      ...eyes(0.42, 0.24, 0.12),
    ]),
  ],
);
add(
  "moth",
  [0.55, 0.45],
  [
    flutter(
      [
        ellipse(-0.35, 0, 0.32, 0.26, "#c9b8ff"),
        ellipse(0.35, 0, 0.32, 0.26, "#c9b8ff"),
        circle(-0.4, 0.02, 0.09, "#ffe066", null),
        circle(0.4, 0.02, 0.09, "#ffe066", null),
      ],
      22,
      0.35,
      -1,
    ),
    hover([
      ellipse(0, 0, 0.14, 0.3, "#5a4a7a"),
      // a lantern glow it carries
      circle(0, 0.32, 0.16, "#fff2a8"),
      circle(0, 0.32, 0.09, "#ffcf3a", null),
      ...eyes(-0.16, 0.06, 0.05),
      line([-0.05, -0.28, -0.15, -0.45], OUT, 0.03),
      line([0.05, -0.28, 0.15, -0.45], OUT, 0.03),
    ]),
  ],
);
add(
  "lilyraft",
  [0.9, 0.9],
  [
    part(
      [
        poly([...ngon(0, 0, 0.95, 24).slice(0, 44), 0, 0], "#4f9a4a"),
        poly(ngon(0.05, 0.05, 0.8, 22), "#3f8a3a", null),
        poly([...ngon(0, 0, 0.85, 24).slice(0, 40), 0, 0], "#6abe5a", null),
        ...[0, 1, 2, 3].map((i) =>
          line([0, 0, Math.cos(i * 1.4) * 0.8, Math.sin(i * 1.4) * 0.8], "#3f8a3a", 0.03),
        ),
      ],
      { anim: anim({ idle: { rot: [0.05, 1] } }) },
    ),
  ],
);
add(
  "lantern-barge",
  [1.0, 1.6],
  [
    part([
      poly(mirror([0, -1.6, 0.8, -1.1, 1.0, 0, 0.8, 1.4, 0.4, 1.6]), "#7a5030"),
      poly(mirror([0, -1.4, 0.65, -1.0, 0.85, 0, 0.65, 1.25, 0.3, 1.4]), "#a07040", null),
      ...[-0.8, 0, 0.8].flatMap((y) => [
        circle(0, y, 0.3, "#fff2a8"),
        circle(0, y, 0.18, "#ffcf3a", null),
      ]),
    ]),
  ],
);
add(
  "bogwallow",
  [3.0, 2.8],
  [
    hover([
      ellipse(-2.6, 1.2, 0.7, 1.0, "#3f8a4a"),
      ellipse(2.6, 1.2, 0.7, 1.0, "#3f8a4a"),
      ellipse(-2.4, -1.4, 0.6, 0.8, "#3f8a4a"),
      ellipse(2.4, -1.4, 0.6, 0.8, "#3f8a4a"),
      ...ball(0, 0, 2.6, 2.6, "#5fae5a"),
      ellipse(0, 1.6, 1.6, 0.7, "#e6f0b8", null),
      ...eyes(1.5, 1.2, 0.45),
      // a big wide mouth
      line([-1.2, 2.2, -0.4, 2.45, 0.4, 2.45, 1.2, 2.2], OUT, 0.1),
      ...rivets(-2.0, 0.6, 2.0, 0.6, 9, "#3f8a4a"),
    ]),
    windKey(0, -2.8, 2.4),
  ],
);
add(
  "bog-shell",
  [2.0, 1.8],
  [
    part([
      ellipse(0, 0, 2.0, 1.7, "#6e7383"),
      ellipse(0.2, 0.2, 1.75, 1.45, "#555a6a", null),
      ellipse(-0.1, -0.1, 1.7, 1.4, "#868b9b", null),
      ...[-1, 0, 1].map((i) => line([i * 0.7, -1.4, i * 0.8, 1.4], "#555a6a", 0.06)),
      ...rivets(-1.4, 0, 1.4, 0, 8, "#c9ced8"),
      ellipse(-0.7, -0.8, 0.5, 0.25, "#b0b5c4", null),
    ]),
  ],
);
add(
  "bog-shell-cracked",
  [2.0, 1.8],
  [
    part([
      ellipse(0, 0, 2.0, 1.7, "#6e7383"),
      ellipse(-0.1, -0.1, 1.7, 1.4, "#868b9b", null),
      line([-1.2, -0.8, -0.4, -0.1, -0.7, 0.5, 0.1, 1.2], "#2a1f3d", 0.08),
      line([0.6, -1.2, 0.3, -0.3, 1.0, 0.4], "#2a1f3d", 0.08),
    ]),
  ],
);
add(
  "bog-core",
  [0.8, 0.8],
  [
    part(
      [
        circle(0, 0, 0.8, "#ffd23f"),
        circle(0, 0, 0.55, "#ff8a3d", null),
        circle(-0.2, -0.2, 0.18, "#fff3a8", null),
      ],
      {
        anim: anim({ idle: { sx: [0.08, 8], sy: [0.08, 8] } }),
      },
    ),
  ],
);

// ---- stage 4: Frostpeak Floes ------------------------------------------------------------------

add(
  "snowtank",
  [0.65, 0.7],
  [
    hover([
      rect(-0.66, -0.55, 0.22, 1.1, "#4a4458", 0.08),
      rect(0.44, -0.55, 0.22, 1.1, "#4a4458", 0.08),
      ...Array.from({ length: 5 }, (_, i) =>
        line([-0.64, -0.45 + i * 0.22, -0.46, -0.45 + i * 0.22], "#8a8494", 0.04),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        line([0.46, -0.45 + i * 0.22, 0.64, -0.45 + i * 0.22], "#8a8494", 0.04),
      ),
      ...box(-0.46, -0.5, 0.92, 1.0, "#5aa0d8"),
      ...ball(0, 0, 0.32, 0.32, "#f2f8ff"),
      ...eyes(0.02, 0.12, 0.07),
      ...muzzle(0, 0.25, 0.45, 0.14),
    ]),
  ],
);
add(
  "icebat",
  [0.6, 0.4],
  [
    flutter(
      [
        poly([-0.15, 0, -0.7, -0.25, -0.6, 0.1, -0.45, 0.0, -0.35, 0.2], "#7fc4f0"),
        poly([0.15, 0, 0.7, -0.25, 0.6, 0.1, 0.45, 0.0, 0.35, 0.2], "#7fc4f0"),
      ],
      30,
      0.4,
      -1,
    ),
    hover([
      ...ball(0, 0, 0.22, 0.26, "#a8dcff"),
      ...eyes(0.02, 0.08, 0.06),
      poly([-0.1, -0.2, -0.16, -0.36, -0.02, -0.24], "#a8dcff"),
      poly([0.1, -0.2, 0.16, -0.36, 0.02, -0.24], "#a8dcff"),
    ]),
  ],
);
add(
  "sled",
  [0.45, 0.7],
  [
    hover([
      rect(-0.42, -0.6, 0.1, 1.2, "#c9ced8", 0.04),
      rect(0.32, -0.6, 0.1, 1.2, "#c9ced8", 0.04),
      ...box(-0.34, -0.55, 0.68, 1.05, "#e65a5a"),
      // a penguin rider
      ...ball(0, 0.1, 0.26, 0.3, "#2a2a3a"),
      ellipse(0, 0.2, 0.15, 0.17, "#ffffff", null),
      ...eyes(0.12, 0.08, 0.05),
      poly([-0.05, 0.32, 0.05, 0.32, 0, 0.42], "#ffb02e", null),
    ]),
    windKey(0, -0.75, 0.7),
  ],
);
const floe = (id: string, w: number, h: number, seed: number) => {
  const pts: number[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const k = 0.86 + (((seed * 31 + i * 17) % 11) / 11) * 0.18;
    pts.push(Math.cos(a) * w * k, Math.sin(a) * h * k);
  }
  add(
    id,
    [w, h],
    [
      part([
        poly(
          pts.map((v, i) => v + (i % 2 ? 0.18 : 0.12)),
          "#2a6a9a",
          null,
        ),
        poly(pts, "#d8f0fb"),
        poly(
          pts.map((v) => v * 0.82),
          "#ffffff",
          null,
        ),
        line([-w * 0.4, -h * 0.2, -w * 0.1, h * 0.1, w * 0.3, -h * 0.05], "#b8dcf0", 0.04),
      ]),
    ],
  );
};
floe("floe-s", 1.0, 0.8, 1);
floe("floe-m", 1.6, 1.2, 2);
floe("floe-l", 2.4, 1.8, 3);
add(
  "icicle",
  [0.2, 0.5],
  [
    part([
      poly([-0.18, -0.5, 0.18, -0.5, 0, 0.5], "#cfefff"),
      poly([-0.08, -0.45, 0.02, -0.45, -0.02, 0.25], "#ffffff", null),
    ]),
  ],
);
add(
  "icicle-shadow",
  [0.4, 0.2],
  [part([ellipse(0, 0, 0.4, 0.2, "#3a5a7a", null)], { anim: anim({ idle: { sx: [0.2, 10] } }) })],
);
add(
  "hailbeard",
  [2.4, 2.2],
  [
    hover([
      ...ball(0, 0, 2.2, 2.0, "#7a90a8"),
      // tusks and a snowy beard
      poly([-0.9, 1.2, -0.6, 2.6, -0.4, 1.3], "#fff8ee"),
      poly([0.9, 1.2, 0.6, 2.6, 0.4, 1.3], "#fff8ee"),
      ellipse(0, 1.3, 1.1, 0.6, "#f2f8ff"),
      ...eyes(0.4, 0.7, 0.35),
      // a plough blade in front
      rect(-2.2, 1.8, 4.4, 0.5, "#ffd23f", 0.15),
      ...rivets(-2.0, 2.05, 2.0, 2.05, 10, "#b08a20"),
      rect(-1.4, -1.0, 2.8, 0.3, "#5a6a7a", 0.1, null),
    ]),
    windKey(0, -2.3, 2.0),
  ],
);
add(
  "berg",
  [2.6, 2.0],
  [
    part([
      poly(
        [-2.6, -0.6, -1.8, -2.0, 0.4, -1.8, 2.4, -1.2, 2.6, 0.8, 1.4, 2.0, -1.2, 1.9, -2.4, 0.9],
        "#cfeaf8",
      ),
      poly(
        [-2.1, -0.5, -1.5, -1.6, 0.4, -1.5, 2.0, -1.0, 2.2, 0.6, 1.2, 1.6, -1.0, 1.5, -2.0, 0.7],
        "#ffffff",
        null,
      ),
      line([-1.2, -0.8, 0, 0, 1.0, -0.4], "#b8dcf0", 0.06),
      line([-0.5, 0.6, 0.6, 1.1], "#b8dcf0", 0.05),
    ]),
  ],
);

// ---- stage 5: Gearworks Town -------------------------------------------------------------------

add(
  "rivet",
  [0.4, 0.4],
  [
    spin(
      [poly([-0.5, -0.05, 0.5, -0.05, 0.5, 0.05, -0.5, 0.05], "#c9ced8", null)],
      [0, -0.4],
      50,
      2,
    ),
    hover([
      ...ball(0, 0, 0.32, 0.32, "#e8833a"),
      rect(-0.2, -0.04, 0.4, 0.08, "#ffd23f", 0, null),
      ...eyes(0.04, 0.12, 0.07),
      rect(-0.04, -0.4, 0.08, 0.1, "#5a5466", 0, null),
    ]),
  ],
);
add(
  "crane-arm",
  [0.5, 1.8],
  [
    part(
      [
        circle(0, 0, 0.5, "#5a5466"),
        rect(-0.2, -0.1, 0.4, 1.9, "#ffb02e", 0.05),
        ...Array.from({ length: 6 }, (_, i) =>
          line([-0.2, 0.1 + i * 0.3, 0.2, 0.25 + i * 0.3], "#c07a10", 0.05),
        ),
        ...ball(0, 1.85, 0.3, 0.3, "#5a5466"),
        ...muzzle(0, 1.9, 0.3, 0.14),
      ],
      { pivot: [0, 0], anim: anim({ idle: { rot: [0.6, 0.8] }, attack: { rot: [0.9, 1.4] } }) },
    ),
  ],
);
add(
  "piston",
  [1.0, 1.0],
  [
    part([
      ...box(-1.0, -1.0, 2.0, 2.0, "#6a6e7a", 0.08),
      rect(-0.9, -0.15, 1.8, 0.3, "#f2c84a", 0, null),
      ...rivets(-0.8, -0.8, 0.8, -0.8, 5, "#c9ced8"),
      ...rivets(-0.8, 0.8, 0.8, 0.8, 5, "#c9ced8"),
    ]),
  ],
);
add(
  "searchtower",
  [0.6, 0.6],
  [
    part([
      ...box(-0.6, -0.6, 1.2, 1.2, "#5a5e6a", 0.1),
      ...ball(0, 0, 0.38, 0.38, "#ffe066"),
      circle(0, 0.1, 0.18, "#fff8d0", null),
      ...eyes(-0.08, 0.13, 0.07),
    ]),
  ],
);
add(
  "searchbeam",
  [1.2, 4.5],
  [
    part([
      poly([-0.15, 0, 0.15, 0, 1.2, 9, -1.2, 9], "#fff6b8", null),
      poly([-0.07, 0, 0.07, 0, 0.6, 9, -0.6, 9], "#fffbe0", null),
    ]),
  ],
);
add(
  "vent",
  [0.5, 0.5],
  [
    part([
      ...box(-0.5, -0.5, 1, 1, "#4a4e5a"),
      ...[-0.3, 0, 0.3].map((x) => rect(x - 0.06, -0.35, 0.12, 0.7, "#2a2430", 0.03, null)),
    ]),
  ],
);
add(
  "steam",
  [0.7, 1.4],
  [
    part(
      [
        circle(0, 0.6, 0.55, "#f0f0f5", null),
        circle(-0.2, 0, 0.5, "#ffffff", null),
        circle(0.2, -0.6, 0.45, "#f4f4f8", null),
        circle(0, -1.1, 0.35, "#ffffff", null),
      ],
      { anim: anim({ idle: { sx: [0.12, 9], y: [0.08, 7] } }) },
    ),
  ],
);
add(
  "dread-hull",
  [4.6, 9],
  [
    part([
      poly(mirror([0, -9, 2.6, -8.2, 4.2, -6, 4.6, -2, 4.6, 6, 4.0, 8.4, 2.4, 9]), "#5a5e6a"),
      poly(
        mirror([0, -8.5, 2.3, -7.8, 3.8, -5.8, 4.2, -2, 4.2, 5.8, 3.7, 8.0, 2.2, 8.5]),
        "#7a7e8a",
        null,
      ),
      ...Array.from({ length: 8 }, (_, i) =>
        rect(-4.0, -6 + i * 1.7, 8.0, 0.12, "#4a4e5a", 0, null),
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        rect(-0.15 + (i - 1.5) * 2.0, -7.5, 0.3, 15, "#4a4e5a", 0, null),
      ),
      ...Array.from({ length: 7 }, (_, i) =>
        rect(-4.2, -5.8 + i * 2.0, 0.5, 0.25, "#f2c84a", 0, null),
      ),
      ...Array.from({ length: 7 }, (_, i) =>
        rect(3.7, -5.8 + i * 2.0, 0.5, 0.25, "#f2c84a", 0, null),
      ),
      rect(-2, 6.4, 4, 1.4, "#3a3e4a", 0.3, null),
      ...[-1.3, 0, 1.3].map((x) => circle(x, 7.1, 0.4, "#ff9f43", null)),
    ]),
  ],
);
add(
  "dread-stack",
  [0.7, 0.7],
  [
    part([
      circle(0, 0, 0.7, "#3a3e4a"),
      circle(0, 0, 0.55, "#8a6a4a", null),
      circle(0, 0, 0.35, "#1a1418", null),
      rect(-0.7, -0.1, 1.4, 0.2, "#c43c3c", 0, null),
    ]),
  ],
);
add(
  "dread-gun",
  [0.6, 0.6],
  [
    part([
      circle(0, 0, 0.6, "#3a3e4a"),
      ...ball(0, 0, 0.48, 0.48, "#9aa0ae"),
      ...muzzle(-0.15, 0.1, 0.5, 0.14),
      ...muzzle(0.15, 0.1, 0.5, 0.14),
      ...eyes(-0.12, 0.15, 0.08),
    ]),
  ],
);
add(
  "dread-core",
  [0.9, 0.9],
  [
    part(
      [
        circle(0, 0, 0.9, "#3a3e4a"),
        circle(0, 0, 0.7, "#ffd23f"),
        ...ball(0, 0.05, 0.42, 0.38, "#b8c4d4"),
        ...eyes(-0.02, 0.15, 0.1),
      ],
      {
        anim: anim({ idle: { sy: [0.04, 4] } }),
      },
    ),
  ],
);
add(
  "whirligig",
  [3.4, 3.4],
  [
    spin(
      [
        poly(gearPts(0, 0, 2.9, 3.4, 8), "#8a6a3a"),
        circle(0, 0, 2.9, "#b08a4a"),
        circle(0, 0, 2.6, "#c89a52", null),
        rect(-0.25, -2.6, 0.5, 5.2, "#7a5a2a", 0.1, null),
        rect(-2.6, -0.25, 5.2, 0.5, "#7a5a2a", 0.1, null),
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
          circle(Math.cos(i * 0.785) * 2.0, Math.sin(i * 0.785) * 2.0, 0.25, "#5a4020"),
        ),
      ],
      [0, 0],
      0.6,
      0,
    ),
    part(
      [...ball(0, 0, 1.1, 1.1, "#5a5e6a"), circle(0, 0, 0.7, "#ffd23f"), ...eyes(0.05, 0.25, 0.2)],
      { z: 2 },
    ),
  ],
);
add(
  "whirl-gap",
  [0.6, 0.6],
  [
    part(
      [
        circle(0, 0, 0.6, "#ff5a8a"),
        circle(0, 0, 0.4, "#ffd6e8", null),
        circle(0, 0, 0.18, "#ffffff", null),
      ],
      { anim: anim({ idle: { sx: [0.15, 10], sy: [0.15, 10] } }) },
    ),
  ],
);

// ---- stage 6: the Sky Tower --------------------------------------------------------------------

add(
  "magnetbell",
  [0.55, 0.6],
  [
    hover(
      [
        poly([-0.5, 0.45, -0.4, -0.2, 0, -0.55, 0.4, -0.2, 0.5, 0.45], "#d0a040"),
        poly([-0.35, 0.4, -0.28, -0.15, 0, -0.42, 0.1, -0.35, -0.1, 0.4], "#f0c860", null),
        rect(-0.55, 0.4, 1.1, 0.15, "#a07a20", 0.05),
        circle(0, 0.6, 0.12, "#5a4a2a"),
        ...eyes(0.0, 0.14, 0.08),
      ],
      { idle: { rot: [0.15, 3] }, attack: { rot: [0.35, 10] } },
    ),
  ],
);
add(
  "junk",
  [0.7, 0.7],
  [
    part(
      [
        ...box(-0.7, -0.6, 1.4, 1.2, "#8a7a6a", 0.05),
        rect(-0.5, -0.4, 0.5, 0.4, "#5a8aae", 0.05, null),
        circle(0.3, 0.2, 0.25, "#c43c3c"),
        line([-0.6, 0.4, 0.6, -0.5], "#5a4a3a", 0.05),
        ...rivets(-0.55, 0.45, 0.55, 0.45, 4, "#c9ced8"),
      ],
      { anim: anim({ idle: { rot: [0.1, 1.5] } }) },
    ),
  ],
);
add(
  "strike-line",
  [0.15, 0.5],
  [
    part([
      rect(-0.12, -0.5, 0.24, 1, "#e9d6ff", 0, null),
      rect(-0.05, -0.5, 0.1, 1, "#ffffff", 0, null),
    ]),
  ],
);
add(
  "bolt-zap",
  [0.5, 0.5],
  [part([poly([0.1, -0.5, -0.3, 0.05, 0.0, 0.05, -0.15, 0.5, 0.35, -0.1, 0.05, -0.1], "#fff6a0")])],
);
add(
  "magpie-engine",
  [3.8, 3.4],
  [
    flutter(
      [
        poly([-1.6, -0.5, -4.6, -1.4, -4.2, 0.4, -3.4, 0.2, -3.2, 1.0, -1.6, 0.9], "#2a2a3a"),
        poly([-3.2, -0.6, -4.3, -1.1, -4.0, 0.0], "#3a6aff", null),
        poly([1.6, -0.5, 4.6, -1.4, 4.2, 0.4, 3.4, 0.2, 3.2, 1.0, 1.6, 0.9], "#2a2a3a"),
        poly([3.2, -0.6, 4.3, -1.1, 4.0, 0.0], "#3a6aff", null),
      ],
      3,
      0.06,
      -1,
    ),
    hover([
      ...ball(0, 0, 1.8, 2.6, "#2a2a3a"),
      ellipse(0, 0.6, 1.2, 1.4, "#f4f4f8"),
      ...rivets(-1.0, -0.4, 1.0, -0.4, 6, "#c9ced8"),
      // the head at the bottom, beak towards the player
      ...ball(0, 2.3, 1.0, 0.9, "#2a2a3a"),
      poly([-0.35, 2.9, 0.35, 2.9, 0, 3.6], "#ffb02e"),
      ...eyes(2.2, 0.45, 0.25),
      // a junk crown of shiny things
      poly(starPts(0, -2.4, 0.3, 0.7, 5), "#ffd23f"),
    ]),
    windKey(0, -3.0, 2.6),
  ],
);
add(
  "engine-part",
  [0.8, 0.8],
  [
    part([
      ...box(-0.8, -0.8, 1.6, 1.6, "#5a5e6a", 0.15),
      circle(0, 0, 0.45, "#ffd23f"),
      circle(0, 0, 0.25, "#ff8a3d", null),
    ]),
  ],
);
add(
  "spare-engine",
  [2.6, 2.4],
  [
    hover([
      ...ball(0, 0, 2.4, 2.2, "#4a5a8a"),
      poly(starPts(0, 0, 0.6, 1.4, 5), "#ffd23f"),
      ...eyes(0.9, 0.8, 0.3),
      ...rivets(-1.8, -1.2, 1.8, -1.2, 8, "#c9ced8"),
    ]),
    windKey(0, -2.4, 2.0),
  ],
);
add(
  "starbell",
  [0.55, 0.6],
  [
    hover(
      [
        poly([-0.5, 0.45, -0.4, -0.2, 0, -0.55, 0.4, -0.2, 0.5, 0.45], "#8ab0ff"),
        poly([-0.35, 0.4, -0.28, -0.15, 0, -0.42, 0.1, -0.35, -0.1, 0.4], "#c8dcff", null),
        poly(starPts(0, 0.05, 0.08, 0.2, 5), "#fff3a8", null),
        rect(-0.55, 0.4, 1.1, 0.15, "#4a6ac8", 0.05),
        ...eyes(-0.15, 0.14, 0.07),
      ],
      { idle: { rot: [0.2, 3] } },
    ),
  ],
);

// ---- people and story ----------------------------------------------------------------------------

add(
  "bolt",
  [0.45, 0.8],
  [
    // a Bolt floats away under an umbrella
    part(
      [
        poly([-0.7, -0.5, -0.5, -0.9, 0, -1.05, 0.5, -0.9, 0.7, -0.5], "#ff6b9a"),
        poly([-0.7, -0.5, -0.35, -0.62, 0, -0.5, 0.35, -0.62, 0.7, -0.5], "#ffd6e8", null),
        line([0, -0.5, 0, 0.0], OUT, 0.04),
      ],
      {
        anim: anim({ idle: { rot: [0.15, 2] } }),
        pivot: [0, 0],
      },
    ),
    hover(
      [
        ...ball(0, 0.25, 0.3, 0.3, "#b8c4d4"),
        ...eyes(0.2, 0.1, 0.07),
        line([-0.05, 0.35, 0, 0.38, 0.05, 0.35], OUT, 0.03),
        rect(-0.03, -0.12, 0.06, 0.1, "#8a9aae", 0, null),
        circle(0, -0.13, 0.05, "#ff5a5a", null),
      ],
      {
        idle: { y: [0.06, 2.5], rot: [0.1, 2] },
      },
    ),
  ],
);
add(
  "chime",
  [0.4, 0.8],
  [
    part(
      [
        line([0, -0.8, 0, -0.5], "#8a6a3a", 0.04),
        rect(-0.4, -0.55, 0.8, 0.12, "#8a6a3a", 0.04),
        ...[-0.28, -0.1, 0.1, 0.28].map((x, i) =>
          rect(x - 0.05, -0.45, 0.1, 0.6 + (i % 2) * 0.15, "#ffd23f", 0.04),
        ),
        circle(0, 0.4, 0.1, "#fff3a8"),
      ],
      { pivot: [0, -0.8], anim: anim({ idle: { rot: [0.12, 2] }, happy: { rot: [0.3, 8] } }) },
    ),
  ],
);
/** A big character for the story panels, standing on its feet. */
add(
  "zuzu",
  [0.9, 2.2],
  [
    part([
      // tail
      ellipse(0.75, -0.6, 0.35, 0.22, "#f2b46a"),
      ellipse(0.98, -0.62, 0.14, 0.12, "#fff1dc", null),
    ]),
    part(
      [
        ...ball(0, -0.75, 0.48, 0.62, "#f2b46a"),
        ellipse(0, -0.6, 0.28, 0.4, "#fff1dc", null),
        // a scarf and a satchel strap
        rect(-0.42, -1.3, 0.84, 0.16, "#3d8bff", 0.06),
        poly([0.3, -1.2, 0.55, -0.8, 0.42, -0.76, 0.24, -1.12], "#3d8bff"),
        line([-0.35, -1.2, 0.35, -0.3], "#8a5a30", 0.06),
        ellipse(-0.2, -0.05, 0.16, 0.08, "#a0703a"),
        ellipse(0.2, -0.05, 0.16, 0.08, "#a0703a"),
      ],
      { anim: anim({ idle: { sy: [0.02, 3] }, happy: { y: [0.1, 10] } }) },
    ),
    part(
      [
        // the big ears that are her whole character
        poly([-0.3, -1.85, -0.95, -2.9, -0.05, -2.15], "#f2b46a"),
        poly([0.3, -1.85, 0.95, -2.9, 0.05, -2.15], "#f2b46a"),
        poly([-0.3, -1.95, -0.78, -2.65, -0.12, -2.15], "#ffd0e6", null),
        poly([0.3, -1.95, 0.78, -2.65, 0.12, -2.15], "#ffd0e6", null),
        ...ball(0, -1.7, 0.5, 0.42, "#f2b46a"),
        ellipse(0, -1.55, 0.3, 0.22, "#fff1dc", null),
        circle(0, -1.62, 0.07, OUT, null),
        ...eyes(-1.78, 0.18, 0.11),
        line([-0.08, -1.48, 0, -1.43, 0.08, -1.48], OUT, 0.035),
        // goggles up on her head
        rect(-0.42, -2.08, 0.84, 0.12, "#5a4a6a", 0.05, null),
        circle(-0.2, -2.04, 0.12, "#9fe3ff"),
        circle(0.2, -2.04, 0.12, "#9fe3ff"),
      ],
      {
        pivot: [0, -1.4],
        anim: anim({ idle: { rot: [0.04, 2] }, happy: { y: [0.1, 10], rot: [0.08, 6] } }),
      },
    ),
  ],
);
add(
  "nana",
  [0.9, 2.0],
  [
    part([
      ...ball(0, -0.7, 0.55, 0.65, "#d8a070"),
      rect(-0.55, -0.6, 1.1, 0.5, "#6a8a5a", 0.15),
      ellipse(-0.25, -0.02, 0.18, 0.08, "#7a5030"),
      ellipse(0.25, -0.02, 0.18, 0.08, "#7a5030"),
    ]),
    part(
      [
        poly([-0.3, -1.75, -0.8, -2.6, -0.05, -2.0], "#d8a070"),
        poly([0.3, -1.75, 0.8, -2.6, 0.05, -2.0], "#d8a070"),
        ...ball(0, -1.6, 0.48, 0.4, "#d8a070"),
        ellipse(0, -1.45, 0.28, 0.2, "#f4e6d6", null),
        circle(0, -1.52, 0.06, OUT, null),
        // round spectacles and a white bun
        circle(-0.18, -1.68, 0.12, "#e8f6ff", OUT, 0.03),
        circle(0.18, -1.68, 0.12, "#e8f6ff", OUT, 0.03),
        eye(-0.18, -1.68, 0.07),
        eye(0.18, -1.68, 0.07),
        circle(0, -2.05, 0.18, "#f4f4f8"),
        line([-0.08, -1.38, 0, -1.34, 0.08, -1.38], OUT, 0.03),
      ],
      { pivot: [0, -1.3], anim: anim({ idle: { rot: [0.03, 1.5] }, happy: { rot: [0.08, 6] } }) },
    ),
  ],
);
add(
  "gristle",
  [1.0, 2.4],
  [
    part([
      poly([-0.2, -0.3, -0.6, 0, 0.6, 0, 0.2, -0.3], "#ffb02e"),
      ...ball(0, -1.0, 0.6, 0.85, "#2a2a3a"),
      ellipse(0, -0.8, 0.38, 0.55, "#f4f4f8", null),
      poly([-0.55, -1.4, -1.05, -0.4, -0.45, -0.5], "#2a2a3a"),
      poly([-0.75, -1.0, -1.0, -0.5, -0.7, -0.6], "#3a6aff", null),
      poly([0.55, -1.4, 1.05, -0.4, 0.45, -0.5], "#2a2a3a"),
      poly([0.75, -1.0, 1.0, -0.5, 0.7, -0.6], "#3a6aff", null),
      // a pocket full of shiny things
      rect(-0.25, -0.9, 0.5, 0.3, "#8a6a3a", 0.05),
      circle(-0.1, -0.92, 0.08, "#ffd23f"),
      circle(0.1, -0.95, 0.06, "#c9ced8"),
    ]),
    part(
      [
        ...ball(0, -2.0, 0.45, 0.42, "#2a2a3a"),
        poly([-0.12, -1.95, 0.12, -1.95, 0.5, -1.85], "#ffb02e"),
        ...eyes(-2.08, 0.16, 0.11),
        // a tinker's loupe
        circle(0.16, -2.08, 0.15, "#9fe3ff", "#d0a040", 0.05),
        rect(-0.35, -2.45, 0.7, 0.12, "#8a6a3a", 0.04),
      ],
      {
        pivot: [0, -1.6],
        anim: anim({
          idle: { rot: [0.05, 1.5] },
          happy: { rot: [0.1, 7] },
          hurt: { rot: [0.12, 4] },
        }),
      },
    ),
  ],
);
add(
  "puffin",
  [0.7, 1.6],
  [
    part([
      ...ball(0, -0.6, 0.45, 0.6, "#2a2a3a"),
      ellipse(0, -0.5, 0.28, 0.42, "#ffffff", null),
      ellipse(-0.18, 0, 0.14, 0.07, "#ff8a3d"),
      ellipse(0.18, 0, 0.14, 0.07, "#ff8a3d"),
    ]),
    part(
      [
        ...ball(0, -1.35, 0.38, 0.34, "#2a2a3a"),
        ellipse(0, -1.3, 0.28, 0.24, "#ffffff", null),
        poly([-0.12, -1.3, 0.12, -1.3, 0.12, -1.12, 0, -1.02, -0.12, -1.12], "#ff6b3a"),
        ...eyes(-1.42, 0.13, 0.07),
        // a postmaster's cap
        rect(-0.32, -1.72, 0.64, 0.18, "#3a5aa0", 0.05),
        rect(-0.36, -1.58, 0.72, 0.06, "#2a3a6a", 0.02),
      ],
      { pivot: [0, -1.1], anim: anim({ idle: { rot: [0.04, 2] }, happy: { rot: [0.1, 8] } }) },
    ),
  ],
);
add(
  "tower",
  [3.0, 9],
  [
    part([
      poly(
        [
          -2.6, 0, -2.0, -3, -2.4, -5, -1.6, -7, -1.2, -9, 1.0, -9, 1.6, -7, 2.4, -5, 2.0, -3, 2.8,
          0,
        ],
        "#6a5a4a",
      ),
      ...Array.from({ length: 8 }, (_, i) =>
        rect(
          -2.0 + (i % 3) * 0.9,
          -1 - i * 1.0,
          1.0,
          0.7,
          ["#8a7a6a", "#5a8aae", "#c43c3c"][i % 3]!,
          0.05,
        ),
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        line([-2.2 + i * 0.2, -i * 2.2, 2.2 - i * 0.2, -i * 2.2 - 0.5], "#3a2e20", 0.08),
      ),
      circle(0, -8.4, 0.5, "#ffd23f"),
    ]),
  ],
);

// ---- the map, markers and menus (HUD looks: they stand on their feet) -------------------------

add(
  "marker",
  [0.4, 0.9],
  [
    part(
      [line([0, 0, 0, -0.9], "#5a4a3a", 0.06), poly([0, -0.9, 0.6, -0.75, 0, -0.55], "#ff5a5a")],
      { anim: anim({ idle: { sx: [0.1, 3] } }) },
    ),
  ],
);
add(
  "marker-done",
  [0.4, 0.9],
  [
    part([
      line([0, 0, 0, -0.9], "#5a4a3a", 0.06),
      poly([0, -0.9, 0.6, -0.75, 0, -0.55], "#5fd068"),
      poly(starPts(0.22, -0.74, 0.05, 0.11, 5), "#ffffff", null),
    ]),
  ],
);
add(
  "marker-lock",
  [0.3, 0.6],
  [
    part([
      line([-0.12, -0.42, -0.12, -0.6, 0.12, -0.6, 0.12, -0.42], "#8a8494", 0.07),
      ...box(-0.25, -0.45, 0.5, 0.4, "#8a8494"),
    ]),
  ],
);

// panels: brass frames with a dark glass inset (HUD, standing on their feet)
const panel = (id: string, w: number, h: number, fill = "#241a3a", frame = "#c89a52") =>
  add(
    id,
    [w / 2, h],
    [
      part([
        rect(-w / 2, -h, w, h, frame, 0.25),
        rect(-w / 2 + 0.1, -h + 0.1, w - 0.2, h - 0.2, dark(frame, 0.25), 0.2, null),
        rect(-w / 2 + 0.16, -h + 0.16, w - 0.32, h - 0.32, fill, 0.18, null),
        rect(-w / 2 + 0.16, -h + 0.16, w - 0.32, 0.18, light(fill, 0.08), 0.1, null),
        ...rivets(
          -w / 2 + 0.2,
          -h + 0.2,
          w / 2 - 0.2,
          -h + 0.2,
          Math.max(2, Math.round(w * 1.5)),
          light(frame, 0.4),
        ),
        ...rivets(
          -w / 2 + 0.2,
          -0.2,
          w / 2 - 0.2,
          -0.2,
          Math.max(2, Math.round(w * 1.5)),
          light(frame, 0.4),
        ),
      ]),
    ],
  );
// the side panels: wood with brass trim, the height of the screen
add(
  "side-panel",
  [2, 18],
  [
    part([
      rect(-2, -18, 4, 18, "#4a3426", 0, null),
      ...Array.from({ length: 9 }, (_, i) => rect(-2, -18 + i * 2, 4, 0.06, "#3a271c", 0, null)),
      ...Array.from({ length: 7 }, (_, i) =>
        line([-1.5 + i * 0.5, -18, -1.6 + i * 0.5, 0], "#553c2c", 0.03),
      ),
      rect(-2, -18, 0.12, 18, "#c89a52", 0, null),
      rect(1.88, -18, 0.12, 18, "#c89a52", 0, null),
    ]),
  ],
);
panel("hud-box", 3.4, 2.4);
panel("hud-box-tall", 3.4, 4.6);
// sized for the screens' layouts: a menu's items, the cursor and the text all sit inside
panel("menu-panel", 10, 8);
panel("menu-wide", 17, 11);
panel("menu-small", 9, 5.2);
panel("story-box", 24, 4);
add(
  "cursor",
  [4.6, 1.05],
  [
    part(
      [
        rect(-4.6, -1.05, 9.2, 1.05, "#ffd23f", 0.5),
        rect(-4.45, -0.93, 8.9, 0.81, "#3a2a6a", 0.4, null),
      ],
      { anim: anim({ idle: { sx: [0.015, 6] } }) },
    ),
  ],
);
add(
  "hud-life",
  [0.4, 0.6],
  [
    part([
      ...ball(0, -0.3, 0.16, 0.28, "#ff8a3d"),
      ellipse(-0.3, -0.38, 0.28, 0.08, "#d6f3ff"),
      ellipse(0.3, -0.38, 0.28, 0.08, "#d6f3ff"),
      poly([-0.08, -0.42, -0.16, -0.62, -0.02, -0.48], "#f2b46a"),
      poly([0.08, -0.42, 0.16, -0.62, 0.02, -0.48], "#f2b46a"),
    ]),
  ],
);
add(
  "hud-pip",
  [0.25, 0.45],
  [
    part([
      poly(heartPts(0, -0.22, 0.48), "#ff5a8a"),
      ellipse(-0.08, -0.28, 0.06, 0.04, "#ffffff", null),
    ]),
  ],
);
add(
  "hud-pip-empty",
  [0.25, 0.45],
  [part([poly(heartPts(0, -0.22, 0.48), "#3a2e50", "#6a5a8a", true, 0.04)])],
);
add(
  "hud-bomb",
  [0.25, 0.5],
  [
    part([
      ...ball(0, -0.22, 0.2, 0.2, "#3a3550"),
      poly(starPts(0, -0.22, 0.05, 0.12, 5), "#ffd23f", null),
      line([0, -0.42, 0.06, -0.5], "#c9a47a", 0.04),
    ]),
  ],
);
add(
  "hud-feather",
  [0.25, 0.55],
  [
    part([
      poly([0, -0.55, 0.16, -0.35, 0.12, -0.1, 0, 0, -0.1, -0.12, -0.14, -0.35], "#ffc93a"),
      line([0, -0.5, 0, 0.02], "#b07a1a", 0.03),
    ]),
  ],
);
add(
  "hud-feather-empty",
  [0.25, 0.55],
  [
    part([
      poly(
        [0, -0.55, 0.16, -0.35, 0.12, -0.1, 0, 0, -0.1, -0.12, -0.14, -0.35],
        "#3a2e50",
        "#6a5a8a",
        true,
        0.04,
      ),
    ]),
  ],
);
add("hud-seg", [0.12, 0.3], [part([rect(-0.12, -0.3, 0.24, 0.28, "#ffd23f", 0.05, null)])]);
add("hud-seg-off", [0.12, 0.3], [part([rect(-0.12, -0.3, 0.24, 0.28, "#3a2e50", 0.05, null)])]);
add("hud-power", [0.12, 0.3], [part([rect(-0.12, -0.3, 0.24, 0.28, "#b98cff", 0.05, null)])]);
add("hud-prog", [0.08, 0.3], [part([rect(-0.08, -0.3, 0.16, 0.3, "#5a4a8a", 0, null)])]);
add("hud-prog-on", [0.08, 0.3], [part([rect(-0.08, -0.3, 0.16, 0.3, "#7ad0ff", 0, null)])]);
add("hud-check", [0.15, 0.4], [part([poly([0, -0.4, 0.15, -0.2, 0, 0, -0.15, -0.2], "#ffd23f")])]);
for (const [w, c] of [
  ["spread", "#ff5a5a"],
  ["lance", "#3d8bff"],
  ["bees", "#f2b72a"],
] as const)
  add(
    `hud-${w}`,
    [0.35, 0.6],
    [part([rect(-0.35, -0.6, 0.7, 0.6, c, 0.2), circle(0, -0.3, 0.2, "#fff8ee", null)])],
  );
add("boss-bar", [5, 0.4], [part([rect(-5, -0.4, 10, 0.4, "#2a1f3d", 0.15, "#c89a52", 0.06)])]);
add("boss-seg", [0.25, 0.3], [part([rect(-0.25, -0.3, 0.5, 0.22, "#ff5a8a", 0.04, null)])]);
add(
  "rank-s",
  [0.7, 1.2],
  [
    part([
      poly(starPts(0, -0.6, 0.3, 0.7, 5), "#ffd23f"),
      poly(starPts(0, -0.6, 0.15, 0.35, 5), "#fff3a8", null),
    ]),
  ],
);
add(
  "sparkle-ring",
  [0.6, 1.2],
  [
    part([line([...ngon(0, -0.6, 0.55, 15), 0.55, -0.6], "#fff3a8", 0.05)], {
      anim: anim({ idle: { rot: [3.1, 2] } }),
    }),
  ],
);
add(
  "logo-wings",
  [6, 2.8],
  [
    flutter(
      [
        poly([-0.6, -1.4, -6, -2.8, -5.4, -0.6, -2.0, -0.9], "#d6f3ff"),
        poly([-0.6, -1.0, -5.2, -0.4, -4.4, 0.0, -1.6, -0.5], "#bde3ff"),
        poly([0.6, -1.4, 6, -2.8, 5.4, -0.6, 2.0, -0.9], "#d6f3ff"),
        poly([0.6, -1.0, 5.2, -0.4, 4.4, 0.0, 1.6, -0.5], "#bde3ff"),
      ],
      3,
      0.03,
      -1,
    ),
  ],
);
add(
  "bunting",
  [6, 0.8],
  [
    part(
      [
        line([-6, -0.8, 0, -0.4, 6, -0.8], "#5a4a3a", 0.04),
        ...Array.from({ length: 11 }, (_, i) => {
          const x = -5.5 + i * 1.1;
          const y = -0.8 + 0.4 * (1 - Math.abs(x / 6));
          return poly(
            [x - 0.3, y, x + 0.3, y, x, y + 0.5],
            ["#ff5a5a", "#ffd23f", "#3d8bff", "#5fd068"][i % 4]!,
          );
        }),
      ],
      { anim: anim({ idle: { sx: [0.01, 2] } }) },
    ),
  ],
);

// ---- boss cores and blades: a Bolt in a hatch, each machine's own colours ---------------------
const core = (id: string, rim: string, glow: string) =>
  add(
    id,
    [0.9, 0.9],
    [
      part(
        [
          circle(0, 0, 0.9, rim),
          circle(0, 0, 0.72, glow),
          circle(0, 0, 0.55, dark(rim, 0.3), null),
          ...ball(0, 0.05, 0.38, 0.34, "#b8c4d4"),
          ...eyes(-0.02, 0.13, 0.09),
          rect(-0.05, -0.5, 0.1, 0.22, "#8a9aae", 0.02),
          circle(0, -0.52, 0.07, "#ff5a5a", null),
        ],
        { anim: anim({ idle: { sy: [0.04, 4] }, hurt: { rot: [0.2, 30] } }) },
      ),
    ],
  );
core("rattle-core", "#7a3a22", "#ffb04a");
core("hail-core", "#3a5a7a", "#9ae0ff");
core("whirl-core", "#6a4a22", "#ffd23f");
add(
  "whirl-blade",
  [0.8, 0.8],
  [
    part(
      [
        poly([-0.75, -0.3, 0.75, -0.3, 0.55, 0.35, -0.55, 0.35], "#b08a4a"),
        rect(-0.6, -0.18, 1.2, 0.12, "#e8c27a", 0.04, null),
        ...rivets(-0.5, 0.15, 0.5, 0.15, 4, "#6a4a22"),
      ],
      { anim: anim({ idle: { sx: [0.03, 5] } }) },
    ),
  ],
);
// hazards the library draws by these names: a whirl that pulls, and a bank of mist
add(
  "whirl",
  [1.6, 1.6],
  [
    spin(
      [
        line([...ngon(0, 0, 1.5, 12), 1.5, 0], "#e8f6ff", 0.08),
        line([...ngon(0, 0, 1.0, 10), 1.0, 0], "#c8e8ff", 0.07),
        line([...ngon(0, 0, 0.5, 8), 0.5, 0], "#ffffff", 0.06),
      ],
      [0, 0],
      120,
    ),
  ],
);
add(
  "fog",
  [4, 1.4],
  [
    part(
      [
        ellipse(-2.2, 0, 2.2, 1.2, "#d8e4dc", null),
        ellipse(0.4, -0.2, 2.6, 1.4, "#e4ece6", null),
        ellipse(2.6, 0.1, 1.8, 1.0, "#d0dcd4", null),
      ],
      { anim: anim({ idle: { sx: [0.05, 0.5] } }) },
    ),
  ],
);

export const LOOKS = looks;
export const LOOK_IDS = Object.keys(looks);
export { CRAFT_COLOURS };
