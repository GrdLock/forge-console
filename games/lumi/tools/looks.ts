/**
 * The vector art for Lumi and the Lost Lanterns, as data (`data/looks.json`). Everything is
 * built from a few shapes with a dark outline, highlights and a little sine wiggle per state.
 * Origin is the feet (bottom centre); y grows downwards, so up is negative.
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
      0.06,
    );
  });
const part = (shapes: Json[], extra: Json = {}): Json => ({ shapes, ...extra });

type Wig = Partial<Record<"rot" | "x" | "y" | "sx" | "sy", [number, number]>> & { hold?: number };
const anim = (a: Partial<Record<string, Wig>>): Json => a;

const looks: Record<string, Json> = {};
const add = (id: string, size: [number, number], parts: Json[], extra: Json = {}) => {
  looks[id] = { size, parts, ...extra };
};

// ---- Lumi ---------------------------------------------------------------------------------------
add(
  "lumi",
  [0.4, 0.95],
  [
    part(
      [
        circle(-0.46, -0.52, 0.11, "#fff6b0", "#ffd24a", 0.04),
        ellipse(-0.36, -0.38, 0.22, 0.12, "$tint"),
      ],
      {
        pivot: [-0.2, -0.3],
        z: -2,
        anim: anim({
          idle: { rot: [0.12, 3] },
          run: { rot: [0.35, 14] },
          jump: { rot: [0.3, 8], hold: -0.3 },
          fall: { hold: 0.4 },
          happy: { rot: [0.4, 10] },
        }),
      },
    ),
    part(
      [
        poly([-0.3, -0.62, -0.25, -0.98, -0.06, -0.7], "$tint"),
        poly([-0.26, -0.7, -0.24, -0.9, -0.14, -0.74], "#ff9ec2", null),
      ],
      {
        z: -1,
        pivot: [-0.15, -0.65],
        anim: anim({
          idle: { rot: [0.04, 2.4] },
          run: { rot: [0.1, 14] },
          fall: { rot: [0.2, 20] },
          hurt: { rot: [0.3, 30] },
        }),
      },
    ),
    part(
      [
        poly([0.3, -0.62, 0.25, -0.98, 0.06, -0.7], "$tint"),
        poly([0.26, -0.7, 0.24, -0.9, 0.14, -0.74], "#ff9ec2", null),
      ],
      {
        z: -1,
        pivot: [0.15, -0.65],
        anim: anim({
          idle: { rot: [-0.04, 2.4] },
          run: { rot: [-0.1, 14] },
          fall: { rot: [-0.2, 20] },
          hurt: { rot: [-0.3, 30] },
        }),
      },
    ),
    part(
      [
        ellipse(0, -0.4, 0.4, 0.36, "$tint"),
        ellipse(0.02, -0.28, 0.24, 0.2, "#fff0d6", null),
        ellipse(-0.18, -0.58, 0.12, 0.06, "#ffd9a8", null),
      ],
      {
        pivot: [0, 0],
        anim: anim({
          idle: { sy: [0.025, 3], y: [0.01, 3] },
          run: { y: [0.05, 16], sy: [0.04, 16], rot: [0.06, 8] },
          jump: { sy: [0.0, 1], hold: 0 },
          hurt: { rot: [0.25, 30] },
          sleep: { sy: [0.04, 2], hold: 0.2 },
          happy: { y: [0.1, 12], sy: [0.05, 12] },
        }),
      },
    ),
    part(
      [
        eye(0.13, -0.5, 0.12),
        eye(-0.1, -0.5, 0.11),
        ellipse(0.02, -0.38, 0.05, 0.035, "#7a3b2e", null),
        ellipse(0.22, -0.4, 0.06, 0.04, "#ff9ec2", null),
        ellipse(-0.2, -0.4, 0.06, 0.04, "#ff9ec2", null),
      ],
      {
        z: 1,
        pivot: [0, -0.4],
        anim: anim({
          idle: { y: [0.01, 3] },
          run: { y: [0.05, 16], rot: [0.06, 8] },
          hurt: { rot: [0.25, 30] },
          happy: { y: [0.1, 12] },
        }),
      },
    ),
    part(
      [ellipse(-0.17, -0.04, 0.13, 0.07, "#fff0d6"), ellipse(0.17, -0.04, 0.13, 0.07, "#fff0d6")],
      {
        z: 2,
        anim: anim({ run: { x: [0.08, 16], y: [0.04, 16] }, jump: { y: [-0.06, 1] } }),
      },
    ),
  ],
  { tint: "#ff9f43", shadow: true },
);

// ---- enemies -----------------------------------------------------------------------------------
add(
  "enemy-walker",
  [0.4, 0.7],
  [
    part(
      [
        ellipse(0, -0.34, 0.4, 0.32, "#7bc96f"),
        ellipse(-0.1, -0.5, 0.18, 0.09, "#a7e69a", null),
        circle(0, -0.62, 0.05, "#5aa14f", null),
      ],
      {
        anim: anim({ run: { sy: [0.06, 10], y: [0.03, 10] } }),
      },
    ),
    part(
      [
        eye(0.15, -0.4, 0.1),
        eye(-0.12, -0.4, 0.1),
        line([0.05, -0.55, 0.26, -0.5], OUT, 0.06),
        line([-0.04, -0.55, -0.22, -0.5], OUT, 0.06),
      ],
      { z: 1 },
    ),
    part(
      [ellipse(-0.18, -0.03, 0.12, 0.06, "#4f8f44"), ellipse(0.18, -0.03, 0.12, 0.06, "#4f8f44")],
      { z: 2, anim: anim({ run: { x: [0.08, 10] } }) },
    ),
  ],
  { shadow: true },
);
add(
  "enemy-hopper",
  [0.4, 0.7],
  [
    part(
      [ellipse(0, -0.32, 0.38, 0.3, "#4fc3c8"), ellipse(0, -0.22, 0.24, 0.16, "#d9fbfb", null)],
      { anim: anim({ idle: { sy: [0.04, 4] }, run: { sy: [0.05, 9] } }) },
    ),
    part(
      [
        circle(0.17, -0.58, 0.13, "#4fc3c8"),
        circle(-0.17, -0.58, 0.13, "#4fc3c8"),
        eye(0.17, -0.58, 0.1),
        eye(-0.17, -0.58, 0.1),
      ],
      { z: 1 },
    ),
    part(
      [ellipse(-0.25, -0.04, 0.16, 0.06, "#2f8f94"), ellipse(0.25, -0.04, 0.16, 0.06, "#2f8f94")],
      { z: 2 },
    ),
  ],
  { shadow: true },
);
add(
  "enemy-flyer",
  [0.45, 0.7],
  [
    part(
      [
        ellipse(-0.26, -0.7, 0.28, 0.12, "#e8f6ff", "#9ac8e8"),
        ellipse(0.26, -0.7, 0.28, 0.12, "#e8f6ff", "#9ac8e8"),
      ],
      {
        pivot: [0, -0.55],
        z: -1,
        anim: anim({ idle: { sy: [0.5, 30] }, run: { sy: [0.5, 30] } }),
      },
    ),
    part(
      [
        ellipse(0, -0.45, 0.34, 0.26, "#ffd23f"),
        rect(-0.12, -0.7, 0.07, 0.5, OUT, 0, null),
        rect(0.06, -0.7, 0.07, 0.5, OUT, 0, null),
        poly([-0.34, -0.45, -0.46, -0.45, -0.38, -0.4], OUT, null),
      ],
      {
        anim: anim({ idle: { y: [0.04, 5] }, run: { y: [0.04, 5] } }),
      },
    ),
    part(
      [
        eye(0.2, -0.5, 0.09),
        eye(0.02, -0.5, 0.09),
        poly([0.34, -0.45, 0.5, -0.45, 0.36, -0.38], "#ffb300", OUT),
      ],
      { z: 1 },
    ),
  ],
  { float: 0.06 },
);
add(
  "enemy-shell",
  [0.45, 0.8],
  [
    part(
      [
        circle(-0.04, -0.5, 0.42, "#d98c4a"),
        line([-0.3, -0.7, 0.2, -0.4], "#a35f26", 0.07),
        line([-0.2, -0.85, 0.28, -0.55], "#a35f26", 0.07),
        line([-0.4, -0.45, 0.0, -0.2], "#a35f26", 0.07),
      ],
      {
        anim: anim({ run: { rot: [0.04, 8] } }),
      },
    ),
    part([ellipse(0.38, -0.3, 0.2, 0.18, "#8bd17c"), eye(0.46, -0.36, 0.08)], {
      z: 1,
      anim: anim({ run: { y: [0.03, 8] } }),
    }),
    part(
      [ellipse(-0.2, -0.04, 0.13, 0.06, "#5aa14f"), ellipse(0.2, -0.04, 0.13, 0.06, "#5aa14f")],
      { z: 2, anim: anim({ run: { x: [0.07, 8] } }) },
    ),
  ],
  { shadow: true },
);
add(
  "enemy-shell-hide",
  [0.4, 0.6],
  [
    part([
      ellipse(0, -0.3, 0.4, 0.3, "#d98c4a"),
      line([-0.25, -0.45, 0.15, -0.2], "#a35f26", 0.07),
      line([-0.05, -0.55, 0.3, -0.3], "#a35f26", 0.07),
    ]),
  ],
  { shadow: true },
);
add(
  "enemy-roller",
  [0.45, 0.9],
  [
    part(
      [
        circle(0, -0.45, 0.45, "#98a0ab"),
        circle(-0.15, -0.6, 0.08, "#7a828e", null),
        circle(0.18, -0.3, 0.1, "#7a828e", null),
        circle(0.05, -0.7, 0.06, "#7a828e", null),
      ],
      { pivot: [0, -0.45] },
    ),
    part(
      [
        eye(0.15, -0.5, 0.1),
        eye(-0.12, -0.5, 0.1),
        line([0.05, -0.64, 0.27, -0.58], OUT, 0.07),
        line([-0.03, -0.64, -0.24, -0.58], OUT, 0.07),
      ],
      { z: 1 },
    ),
  ],
  { shadow: true },
);
add(
  "enemy-spiny",
  [0.45, 0.7],
  [
    part(
      [
        poly(
          [
            -0.4, -0.35, -0.34, -0.75, -0.22, -0.45, -0.1, -0.85, 0.02, -0.5, 0.16, -0.85, 0.24,
            -0.45, 0.36, -0.7, 0.4, -0.35,
          ],
          "#e0555f",
        ),
        ellipse(0, -0.28, 0.4, 0.26, "#f0788a"),
      ],
      { anim: anim({ run: { sy: [0.04, 10] } }) },
    ),
    part(
      [eye(0.17, -0.3, 0.09), eye(-0.08, -0.3, 0.09), line([0.08, -0.42, 0.28, -0.36], OUT, 0.06)],
      { z: 1 },
    ),
    part(
      [ellipse(-0.2, -0.03, 0.12, 0.06, "#a83a44"), ellipse(0.2, -0.03, 0.12, 0.06, "#a83a44")],
      { z: 2, anim: anim({ run: { x: [0.07, 10] } }) },
    ),
  ],
  { shadow: true },
);

// ---- the Grumblecloud --------------------------------------------------------------------------
add(
  "grumblecloud",
  [1.6, 2.4],
  [
    part(
      [
        ellipse(0, -1.4, 1.5, 0.9, "#6e7b94"),
        circle(-1.0, -1.15, 0.7, "#6e7b94"),
        circle(1.0, -1.15, 0.7, "#6e7b94"),
        circle(-0.55, -2.0, 0.65, "#7d8aa3"),
        circle(0.5, -2.05, 0.7, "#7d8aa3"),
        ellipse(0, -1.25, 1.2, 0.55, "#8d99b3", null),
      ],
      {
        anim: anim({
          idle: { sy: [0.03, 2], x: [0.04, 1.5] },
          attack: { sy: [0.05, 14] },
          hurt: { rot: [0.08, 22] },
          hit: { x: [0.12, 30] },
        }),
      },
    ),
    part(
      [
        eye(0.45, -1.45, 0.3),
        eye(-0.4, -1.45, 0.3),
        line([0.15, -1.9, 0.8, -1.65], OUT, 0.13),
        line([-0.1, -1.9, -0.75, -1.65], OUT, 0.13),
        ellipse(0.02, -0.85, 0.34, 0.2, "#3a3f55"),
      ],
      { z: 1, anim: anim({ idle: { y: [0.03, 2] }, hurt: { y: [0.05, 16] } }) },
    ),
    part(
      [
        ellipse(-0.9, -0.45, 0.18, 0.3, "#9ed8ff", "#5aa6d6"),
        ellipse(0.9, -0.4, 0.18, 0.3, "#9ed8ff", "#5aa6d6"),
      ],
      { z: -1, anim: anim({ attack: { y: [0.2, 12] }, idle: { y: [0.05, 3] } }) },
    ),
  ],
  { float: 0.1 },
);
add(
  "drop",
  [0.2, 0.5],
  [
    part([
      poly([0, -0.55, 0.16, -0.18, 0.1, -0.02, -0.1, -0.02, -0.16, -0.18], "#6ec6ff", "#2f7fc0"),
      ellipse(-0.05, -0.2, 0.04, 0.07, "#d6f1ff", null),
    ]),
  ],
);
add(
  "wave",
  [0.5, 0.6],
  [
    part(
      [
        poly([-0.5, 0, -0.3, -0.5, 0, -0.2, 0.3, -0.55, 0.5, 0], "#9ec9ff", "#4f8fd0"),
        ellipse(0, -0.12, 0.35, 0.1, "#e1f1ff", null),
      ],
      { anim: anim({ idle: { sy: [0.15, 12] } }) },
    ),
  ],
);

// ---- pickups and props -------------------------------------------------------------------------
add(
  "coin",
  [0.25, 0.5],
  [
    part(
      [
        poly([0, -0.45, 0.2, -0.15, 0.14, 0.02, -0.14, 0.02, -0.2, -0.15], "#5ad1ff", "#1f7fb8"),
        ellipse(-0.05, -0.17, 0.05, 0.09, "#e9fbff", null),
      ],
      { anim: anim({ idle: { y: [0.05, 4], sx: [0.12, 5] } }) },
    ),
  ],
);
add(
  "lantern",
  [0.35, 0.95],
  [
    part(rays(0, -0.45, 0.5, 0.75, 8, "#ffe27a"), {
      z: -3,
      anim: anim({ idle: { sx: [0.1, 3], sy: [0.1, 3] } }),
    }),
    part(
      [
        line([0, -0.95, 0, -0.78], "#7a5a2a", 0.06),
        rect(-0.2, -0.8, 0.4, 0.1, "#b5842f", 0.03),
        rect(-0.22, -0.7, 0.44, 0.55, "#ffd24a", 0.08),
        ellipse(0, -0.42, 0.12, 0.2, "#fffbe0", null),
        rect(-0.2, -0.17, 0.4, 0.09, "#b5842f", 0.03),
      ],
      {
        pivot: [0, -0.95],
        anim: anim({ idle: { rot: [0.08, 2.5], y: [0.04, 3] } }),
      },
    ),
  ],
  { float: 0.08 },
);
add(
  "lantern-dim",
  [0.35, 0.95],
  [
    part(
      [
        line([0, -0.95, 0, -0.78], "#5a5a66", 0.06),
        rect(-0.2, -0.8, 0.4, 0.1, "#80808c", 0.03),
        rect(-0.22, -0.7, 0.44, 0.55, "#b9bcc9", 0.08),
        rect(-0.2, -0.17, 0.4, 0.09, "#80808c", 0.03),
      ],
      { pivot: [0, -0.95], anim: anim({ idle: { rot: [0.06, 2.5] } }) },
    ),
  ],
  { float: 0.06 },
);
add(
  "heart",
  [0.35, 0.7],
  [
    part(
      [
        poly(
          [
            0, -0.1, -0.34, -0.45, -0.3, -0.68, -0.1, -0.7, 0, -0.55, 0.1, -0.7, 0.3, -0.68, 0.34,
            -0.45,
          ],
          "#ff5a7a",
          "#8c1d3a",
        ),
        ellipse(-0.14, -0.55, 0.06, 0.04, "#ffd0da", null),
      ],
      { anim: anim({ idle: { sx: [0.04, 6], sy: [0.04, 6] } }) },
    ),
  ],
);
add(
  "heart-empty",
  [0.35, 0.7],
  [
    part([
      poly(
        [
          0, -0.1, -0.34, -0.45, -0.3, -0.68, -0.1, -0.7, 0, -0.55, 0.1, -0.7, 0.3, -0.68, 0.34,
          -0.45,
        ],
        "#3d3555",
        "#79709a",
      ),
    ]),
  ],
);
add(
  "heart-pickup",
  [0.4, 0.8],
  [
    part(
      [
        poly(
          [
            0, -0.1, -0.4, -0.5, -0.34, -0.78, -0.12, -0.8, 0, -0.62, 0.12, -0.8, 0.34, -0.78, 0.4,
            -0.5,
          ],
          "#ff5a7a",
          "#8c1d3a",
        ),
        ellipse(-0.16, -0.62, 0.07, 0.05, "#ffd0da", null),
      ],
      { anim: anim({ idle: { sx: [0.08, 5], sy: [0.08, 5], y: [0.05, 3] } }) },
    ),
  ],
  { float: 0.06 },
);
add(
  "boss-heart",
  [0.35, 0.7],
  [
    part([
      poly(
        [
          0, -0.1, -0.34, -0.45, -0.3, -0.68, -0.1, -0.7, 0, -0.55, 0.1, -0.7, 0.3, -0.68, 0.34,
          -0.45,
        ],
        "#8d99b3",
        "#3a3f55",
      ),
    ]),
  ],
);
add(
  "checkpoint",
  [0.4, 1.4],
  [
    part(
      [
        rect(-0.05, -1.4, 0.1, 1.4, "#8a6b4a", 0.03),
        poly([0.05, -1.35, 0.7, -1.15, 0.05, -0.95], "#aab0bd", OUT),
      ],
      { anim: anim({ idle: { rot: [0.02, 2] } }) },
    ),
  ],
);
add(
  "checkpoint-on",
  [0.4, 1.4],
  [
    part(rays(0.3, -1.15, 0.5, 0.85, 8, "#ffe27a"), {
      z: -2,
      anim: anim({ idle: { sx: [0.1, 3], sy: [0.1, 3] } }),
    }),
    part(
      [
        rect(-0.05, -1.4, 0.1, 1.4, "#8a6b4a", 0.03),
        poly([0.05, -1.35, 0.7, -1.15, 0.05, -0.95], "#ffd24a", OUT),
      ],
      { pivot: [0.05, -1.15], anim: anim({ idle: { rot: [0.1, 6] } }) },
    ),
  ],
);
add(
  "spring",
  [0.4, 0.5],
  [
    part([
      rect(-0.4, -0.12, 0.8, 0.12, "#8a6b4a", 0.03),
      line([-0.3, -0.12, 0.3, -0.24, -0.3, -0.36, 0.3, -0.48], "#d0d4dc", 0.09),
      rect(-0.4, -0.55, 0.8, 0.12, "#ff7043", 0.04),
    ]),
  ],
);
add(
  "goal",
  [0.9, 2.2],
  [
    part(rays(0, -1.3, 1.0, 1.6, 12, "#ffe27a"), {
      z: -2,
      anim: anim({ idle: { sx: [0.08, 3], sy: [0.08, 3] } }),
    }),
    part([
      rect(-0.85, -1.9, 0.2, 1.9, "#8a6b4a", 0.05),
      rect(0.65, -1.9, 0.2, 1.9, "#8a6b4a", 0.05),
      poly([-0.85, -1.9, 0, -2.4, 0.85, -1.9, 0.65, -1.7, 0, -2.05, -0.65, -1.7], "#ffd24a", OUT),
    ]),
    part([circle(0, -1.0, 0.45, "#fff6c0", "#ffd24a", 0.05)], {
      z: 1,
      anim: anim({ idle: { sx: [0.1, 4], sy: [0.1, 4] } }),
    }),
  ],
);
add(
  "sign",
  [0.4, 1.0],
  [
    part([
      rect(-0.06, -0.55, 0.12, 0.55, "#8a6b4a", 0.03),
      rect(-0.4, -1.05, 0.8, 0.55, "#d9a566", 0.08),
      line([-0.25, -0.9, 0.25, -0.9], "#8a5a2a", 0.05),
      line([-0.25, -0.75, 0.15, -0.75], "#8a5a2a", 0.05),
    ]),
  ],
);
add(
  "mover",
  [0.5, 0.5],
  [
    part([
      rect(-0.5, -0.5, 1, 0.5, "#c28a4e", 0.2),
      rect(-0.5, -0.5, 1, 0.14, "#8bd17c", 0.1, null),
    ]),
  ],
);
// ---- level parts: switches, doors, hazards, chasers --------------------------------------------
add(
  "switch",
  [0.5, 0.8],
  [
    part([rect(-0.5, -0.32, 1, 0.32, "#6b6f86", 0.06)]),
    part(
      [ellipse(0, -0.36, 0.36, 0.16, "$tint"), ellipse(-0.1, -0.42, 0.12, 0.05, "#ffffff", null)],
      {
        anim: anim({ idle: { sy: [0.06, 3] }, special: { y: [0.02, 2], hold: 0.1 } }),
      },
    ),
  ],
);
add(
  "door",
  [0.5, 1.6],
  [
    part([
      rect(-0.55, -1.62, 1.1, 1.62, "#5e3d22", 0.5),
      rect(-0.44, -1.5, 0.88, 1.5, "#a36b3a", 0.42),
      line([0, -1.45, 0, 0], "#7a4e28", 0.05),
      circle(0.25, -0.72, 0.06, "#ffd24a"),
    ]),
    part([circle(0, -1.85, 0.12, "#fff6c0", "#ffd24a", 0.03)], {
      anim: anim({ idle: { sx: [0.25, 3], sy: [0.25, 3] } }),
    }),
  ],
);
add(
  "hazard-pivot",
  [0.2, 0.4],
  [part([circle(0, -0.3, 0.2, "#4b4f66"), circle(0, -0.3, 0.07, "#c9ccdc", null)])],
);
add("hazard-chain", [0.1, 0.2], [part([circle(0, -0.1, 0.07, "#8d90a8", OUT, 0.03)])]);
add(
  "hazard-ball",
  [0.32, 0.64],
  [
    part(
      [
        poly(
          Array.from({ length: 16 }, (_, i) => {
            const a = (i / 16) * Math.PI * 2;
            const r = i % 2 ? 0.27 : 0.4;
            return [Math.cos(a) * r, -0.32 + Math.sin(a) * r];
          }).flat(),
          "#8a4fd6",
        ),
        circle(0, -0.32, 0.22, "#b07cff", null),
        circle(-0.07, -0.4, 0.06, "#ffffff", null),
      ],
      { anim: anim({ idle: { rot: [0.3, 5] } }), pivot: [0, -0.32] },
    ),
  ],
);
add(
  "hazard-saw",
  [0.5, 1],
  [
    part([
      poly(
        Array.from({ length: 24 }, (_, i) => {
          const a = (i / 24) * Math.PI * 2;
          const r = i % 2 ? 0.4 : 0.52;
          return [Math.cos(a) * r, Math.sin(a) * r];
        }).flat(),
        "#c9ccdc",
      ),
      circle(0, 0, 0.3, "#e8eaf4", null),
      circle(0, 0, 0.1, "#6b6f86"),
    ]),
  ],
);
add(
  "hazard-crusher",
  [0.5, 1],
  [
    part(
      [
        rect(-0.5, -1, 1, 1, "#7a7f99", 0.08),
        rect(-0.42, -0.22, 0.84, 0.18, "#5b6078", 0.04, null),
        eye(-0.18, -0.62, 0.11),
        eye(0.18, -0.62, 0.11),
        line([-0.32, -0.82, -0.08, -0.74], OUT, 0.06),
        line([0.32, -0.82, 0.08, -0.74], OUT, 0.06),
      ],
      { anim: anim({ attack: { sx: [0.04, 18] } }) },
    ),
  ],
);
add(
  "hazard-geyser",
  [0.5, 0.4],
  [part([ellipse(0, -0.1, 0.5, 0.16, "#7a6a5a"), ellipse(0, -0.16, 0.22, 0.07, "#3b2f2a", null)])],
);
add(
  "hazard-jet",
  [0.42, 0.84],
  [
    part(
      [
        circle(0, -0.42, 0.42, "#bfe9ff", "#5fb6e8", 0.04),
        circle(-0.12, -0.55, 0.12, "#ffffff", null),
      ],
      { anim: anim({ idle: { sx: [0.12, 9], sy: [0.12, 7] } }) },
    ),
  ],
);
add(
  "snowball",
  [0.5, 1],
  [
    part([
      circle(0, 0, 0.5, "#f4f8ff", "#8fa7cf", 0.04),
      circle(-0.15, -0.18, 0.12, "#ffffff", null),
      circle(0.2, 0.12, 0.08, "#d6e2f5", null),
      circle(-0.05, 0.25, 0.06, "#d6e2f5", null),
    ]),
  ],
);
add(
  "rising-mist",
  [0.5, 1.6],
  [
    part(
      [
        rect(-0.5, -1.2, 1, 3, "#7d6fb8", 0, null),
        ellipse(-0.3, -1.2, 0.25, 0.2, "#9a8ed0", null),
        ellipse(0.1, -1.25, 0.3, 0.22, "#9a8ed0", null),
        ellipse(0.4, -1.18, 0.2, 0.18, "#9a8ed0", null),
      ],
      { anim: anim({ idle: { y: [0.08, 2] } }) },
    ),
  ],
);
add(
  "mover-crack",
  [0.5, 0.5],
  [
    part([
      rect(-0.5, -0.5, 1, 0.5, "#b5845a", 0.2),
      line([-0.2, -0.5, -0.1, -0.3, -0.22, -0.05], "#6e4a2a", 0.04),
      line([0.22, -0.48, 0.15, -0.2], "#6e4a2a", 0.04),
    ]),
  ],
);
add(
  "lift",
  [0.5, 0.5],
  [
    part([
      rect(-0.5, -0.5, 1, 0.5, "#6b8fc9", 0.15),
      rect(-0.5, -0.5, 1, 0.12, "#ffd24a", 0.06, null),
      poly([-0.12, -0.32, 0.12, -0.32, 0, -0.18], "#ffffff", null),
    ]),
  ],
);
add(
  "helper-icon",
  [0.4, 0.8],
  [
    part([
      circle(0, -0.4, 0.34, "#8cf59a", "#2f8f44"),
      poly(
        [
          0, -0.65, 0.07, -0.43, 0.3, -0.4, 0.07, -0.37, 0, -0.15, -0.07, -0.37, -0.3, -0.4, -0.07,
          -0.43,
        ],
        "#ffffff",
        null,
      ),
    ]),
  ],
);

// ---- map and menus -----------------------------------------------------------------------------
add("path-dot", [0.1, 0.2], [part([circle(0, -0.1, 0.1, "#fff6c0", "#d9b64a", 0.03)])]);
add("path-dot-dim", [0.1, 0.2], [part([circle(0, -0.1, 0.08, "#8d8aa8", null)])]);
add(
  "node-level",
  [0.5, 0.8],
  [
    part(
      [
        circle(0, -0.1, 0.5, "#ffd24a", OUT, 0.06),
        circle(0, -0.1, 0.3, "#fff6c0", null),
        circle(0, -0.1, 0.1, "#ff9f43", null),
      ],
      { anim: anim({ idle: { sx: [0.04, 3], sy: [0.04, 3] } }) },
    ),
  ],
);
add(
  "node-done",
  [0.5, 0.8],
  [
    part([
      circle(0, -0.1, 0.5, "#8cf59a", OUT, 0.06),
      circle(0, -0.1, 0.3, "#d6ffe0", null),
      poly([-0.14, -0.1, -0.04, 0.02, 0.18, -0.26], "#2f8f44", null, false, 0.08),
    ]),
  ],
);
add(
  "node-locked",
  [0.5, 0.8],
  [
    part([
      circle(0, -0.1, 0.5, "#7a7798", OUT, 0.06),
      rect(-0.16, -0.12, 0.32, 0.24, "#b9b6d3", 0.05),
      line([-0.1, -0.12, -0.1, -0.26, 0.1, -0.26, 0.1, -0.12], "#b9b6d3", 0.07),
    ]),
  ],
);
add(
  "node-stall",
  [0.6, 0.9],
  [
    part(
      [
        circle(0, -0.1, 0.52, "#ff9ec2", OUT, 0.06),
        poly([-0.34, -0.2, 0, -0.55, 0.34, -0.2], "#ffffff", OUT),
        rect(-0.28, -0.2, 0.56, 0.22, "#ff5a7a", 0.04),
      ],
      { anim: anim({ idle: { sx: [0.04, 3], sy: [0.04, 3] } }) },
    ),
  ],
);
add(
  "node-bonus",
  [0.5, 0.8],
  [
    part(
      [
        circle(0, -0.1, 0.52, "#7a5cff", OUT, 0.06),
        poly(
          [
            0, -0.45, 0.1, -0.15, 0.4, -0.1, 0.1, -0.02, 0, 0.3, -0.1, -0.02, -0.4, -0.1, -0.1,
            -0.15,
          ],
          "#fff6c0",
          null,
        ),
      ],
      { anim: anim({ idle: { rot: [0.2, 3], sx: [0.06, 5], sy: [0.06, 5] } }) },
    ),
  ],
);
add(
  "star-on",
  [0.4, 0.8],
  [
    part([
      poly(
        [
          0, -0.75, 0.12, -0.45, 0.42, -0.4, 0.2, -0.2, 0.26, 0.1, 0, -0.05, -0.26, 0.1, -0.2, -0.2,
          -0.42, -0.4, -0.12, -0.45,
        ],
        "#ffd24a",
        "#b5842f",
        true,
        0.04,
      ),
    ]),
  ],
);
add(
  "star-off",
  [0.4, 0.8],
  [
    part([
      poly(
        [
          0, -0.75, 0.12, -0.45, 0.42, -0.4, 0.2, -0.2, 0.26, 0.1, 0, -0.05, -0.26, 0.1, -0.2, -0.2,
          -0.42, -0.4, -0.12, -0.45,
        ],
        "#3d3555",
        "#79709a",
        true,
        0.04,
      ),
    ]),
  ],
);
add("panel", [0.5, 0.5], [part([rect(-0.5, -1, 1, 1, "#1d1a38", 0.12, "#8f86d9", 0.03)])]);
add("panel-hi", [0.5, 0.5], [part([rect(-0.5, -1, 1, 1, "#4a3f8f", 0.2, "#ffd24a", 0.04)])]);
add("swatch", [0.4, 0.8], [part([circle(0, -0.4, 0.34, "$tint")])]);
add(
  "mira",
  [0.6, 1.0],
  [
    part(
      [
        ellipse(0, -0.45, 0.45, 0.42, "#c9a27e"),
        ellipse(0, -0.3, 0.28, 0.24, "#ecd5bd", null),
        circle(-0.34, -0.8, 0.16, "#c9a27e"),
        circle(0.34, -0.8, 0.16, "#c9a27e"),
        circle(-0.34, -0.8, 0.08, "#ff9ec2", null),
        circle(0.34, -0.8, 0.08, "#ff9ec2", null),
      ],
      {
        anim: anim({ idle: { sy: [0.03, 3] }, happy: { y: [0.06, 8] } }),
      },
    ),
    part(
      [
        eye(0.15, -0.55, 0.11),
        eye(-0.15, -0.55, 0.11),
        ellipse(0, -0.4, 0.06, 0.04, "#7a3b2e", null),
        poly([-0.3, -0.7, 0, -1.05, 0.3, -0.7], "#7a5cff", OUT),
      ],
      { z: 1 },
    ),
  ],
);
// star-keeper's hats
add(
  "hat-cap",
  [0.4, 0.4],
  [part([ellipse(0, -0.1, 0.34, 0.2, "#4f8fd0"), rect(0.1, -0.08, 0.4, 0.07, "#2f6fb0", 0.03)])],
);
add(
  "hat-crown",
  [0.4, 0.4],
  [
    part([
      poly(
        [-0.28, 0, -0.32, -0.35, -0.14, -0.18, 0, -0.42, 0.14, -0.18, 0.32, -0.35, 0.28, 0],
        "#ffd24a",
        "#b5842f",
      ),
      circle(0, -0.1, 0.05, "#ff5a7a", null),
    ]),
  ],
);
add(
  "hat-flower",
  [0.4, 0.4],
  [
    part(
      [
        circle(-0.12, -0.3, 0.1, "#ff9ec2"),
        circle(0.12, -0.3, 0.1, "#ff9ec2"),
        circle(0, -0.42, 0.1, "#ff9ec2"),
        circle(0, -0.18, 0.1, "#ff9ec2"),
        circle(0, -0.3, 0.07, "#ffd24a", null),
      ],
      { anim: anim({ idle: { rot: [0.1, 3] } }) },
    ),
  ],
);
add(
  "hat-wizard",
  [0.4, 0.6],
  [
    part([
      poly([-0.32, 0, 0, -0.75, 0.32, 0], "#7a5cff"),
      ellipse(0, 0, 0.42, 0.08, "#5a3fd0"),
      circle(0.05, -0.3, 0.05, "#ffd24a", null),
    ]),
  ],
);
add(
  "hat-star",
  [0.4, 0.5],
  [
    part(
      [
        poly(
          [
            0, -0.55, 0.1, -0.3, 0.34, -0.26, 0.16, -0.1, 0.2, 0.12, 0, 0, -0.2, 0.12, -0.16, -0.1,
            -0.34, -0.26, -0.1, -0.3,
          ],
          "#ffe27a",
          "#b5842f",
          true,
          0.04,
        ),
      ],
      { anim: anim({ idle: { rot: [0.15, 4] } }) },
    ),
  ],
);

// ---- scenery -----------------------------------------------------------------------------------
add(
  "bush",
  [0.8, 0.8],
  [
    part([
      circle(-0.35, -0.3, 0.32, "#5db05a"),
      circle(0.1, -0.4, 0.42, "#6cc668"),
      circle(0.45, -0.28, 0.3, "#5db05a"),
    ]),
  ],
);
add(
  "flower",
  [0.3, 0.6],
  [
    part(
      [
        line([0, 0, 0, -0.4], "#3f8f3f", 0.06),
        circle(0, -0.5, 0.14, "#ff9ec2"),
        circle(0, -0.5, 0.06, "#ffd24a", null),
      ],
      { anim: anim({ idle: { rot: [0.08, 2.5] } }), pivot: [0, 0] },
    ),
  ],
);
add(
  "tree",
  [0.9, 2.6],
  [
    part(
      [
        rect(-0.15, -1.2, 0.3, 1.2, "#8a6b4a", 0.05),
        circle(0, -1.9, 0.85, "#4fa855"),
        circle(-0.55, -1.5, 0.5, "#5db05a"),
        circle(0.55, -1.5, 0.5, "#5db05a"),
      ],
      { anim: anim({ idle: { rot: [0.01, 1.5] } }), pivot: [0, 0] },
    ),
  ],
);
add(
  "mushroom",
  [0.5, 0.7],
  [
    part([
      rect(-0.1, -0.35, 0.2, 0.35, "#f3e9d8", 0.05),
      ellipse(0, -0.42, 0.42, 0.28, "#ff6b6b"),
      circle(-0.15, -0.5, 0.07, "#ffffff", null),
      circle(0.14, -0.45, 0.06, "#ffffff", null),
    ]),
  ],
);
add(
  "fence",
  [0.5, 0.6],
  [
    part([
      rect(-0.5, -0.45, 1, 0.1, "#d9a566", 0.03),
      rect(-0.45, -0.6, 0.12, 0.6, "#c28a4e", 0.03),
      rect(0.33, -0.6, 0.12, 0.6, "#c28a4e", 0.03),
    ]),
  ],
);
add(
  "lamp",
  [0.3, 1.8],
  [
    part(
      [
        rect(-0.05, -1.5, 0.1, 1.5, "#4a4560", 0.03),
        circle(0, -1.6, 0.2, "#ffe27a", OUT),
        circle(0, -1.6, 0.45, "#ffe27a", null),
      ],
      { anim: anim({ idle: { sx: [0.04, 3] } }) },
    ),
  ],
);
add(
  "shell-d",
  [0.4, 0.5],
  [
    part([
      ellipse(0, -0.2, 0.32, 0.22, "#ffb3c7"),
      line([-0.15, -0.35, -0.05, -0.05], "#e08aa3", 0.04),
      line([0.05, -0.38, 0.05, -0.04], "#e08aa3", 0.04),
      line([0.2, -0.33, 0.14, -0.05], "#e08aa3", 0.04),
    ]),
  ],
);
add(
  "coral",
  [0.5, 1.0],
  [
    part([
      line([0, 0, 0, -0.7], "#ff7a8a", 0.14),
      line([0, -0.35, -0.3, -0.7], "#ff7a8a", 0.12),
      line([0, -0.45, 0.3, -0.85], "#ff7a8a", 0.12),
    ]),
  ],
);
add(
  "palm",
  [0.9, 2.6],
  [
    part(
      [
        line([0, 0, 0.1, -1.3, 0, -2.2], "#a07850", 0.28),
        poly([0, -2.2, -0.9, -1.9, -0.5, -2.35], "#4fa855"),
        poly([0, -2.2, 0.9, -1.9, 0.5, -2.35], "#4fa855"),
        poly([0, -2.2, -0.6, -2.7, -0.2, -2.45], "#5db05a"),
        poly([0, -2.2, 0.6, -2.7, 0.2, -2.45], "#5db05a"),
      ],
      { pivot: [0, 0], anim: anim({ idle: { rot: [0.015, 1.5] } }) },
    ),
  ],
);
add(
  "pine",
  [0.7, 2.2],
  [
    part([
      rect(-0.1, -0.5, 0.2, 0.5, "#6b4f3a", 0.03),
      poly([-0.7, -0.5, 0, -1.5, 0.7, -0.5], "#3f8f6a"),
      poly([-0.55, -1.1, 0, -1.95, 0.55, -1.1], "#4fa87c"),
      poly([0, -2.2, -0.35, -1.65, 0.35, -1.65], "#5fbf91"),
      poly([-0.55, -1.12, 0.55, -1.12, 0.45, -1.0, -0.45, -1.0], "#ffffff", null),
    ]),
  ],
);
add(
  "snowman",
  [0.5, 1.2],
  [
    part(
      [
        circle(0, -0.35, 0.35, "#ffffff"),
        circle(0, -0.9, 0.25, "#ffffff"),
        circle(-0.08, -0.95, 0.03, OUT, null),
        circle(0.08, -0.95, 0.03, OUT, null),
        poly([0, -0.9, 0.2, -0.86, 0, -0.84], "#ff9f43", null),
      ],
      { anim: anim({ idle: { rot: [0.02, 2] } }) },
    ),
  ],
);
add(
  "crystal",
  [0.5, 1.0],
  [
    part(
      [
        poly([-0.3, 0, -0.2, -0.7, -0.05, 0], "#8fd8ff", "#3f9fd0"),
        poly([-0.1, 0, 0.1, -1.0, 0.28, 0], "#b5e6ff", "#3f9fd0"),
        poly([0.15, 0, 0.3, -0.55, 0.42, 0], "#8fd8ff", "#3f9fd0"),
      ],
      { anim: anim({ idle: { sy: [0.02, 2] } }) },
    ),
  ],
);
add(
  "cloud-d",
  [1.0, 0.8],
  [
    part(
      [
        circle(-0.5, -0.3, 0.35, "#ffffff", "#c9d6ee", 0.03),
        circle(0, -0.45, 0.5, "#ffffff", "#c9d6ee", 0.03),
        circle(0.5, -0.3, 0.35, "#ffffff", "#c9d6ee", 0.03),
        ellipse(0, -0.25, 0.8, 0.22, "#ffffff", null),
      ],
      { anim: anim({ idle: { x: [0.08, 0.8] } }) },
    ),
  ],
);
add(
  "star-d",
  [0.3, 0.6],
  [
    part(
      [
        poly(
          [
            0, -0.6, 0.08, -0.34, 0.3, -0.3, 0.12, -0.16, 0.16, 0.05, 0, -0.08, -0.16, 0.05, -0.12,
            -0.16, -0.3, -0.3, -0.08, -0.34,
          ],
          "#fff6c0",
          null,
        ),
      ],
      { anim: anim({ idle: { sx: [0.3, 4], sy: [0.3, 4] } }) },
    ),
  ],
);
add(
  "firefly",
  [0.2, 0.4],
  [
    part([circle(0, -0.2, 0.2, "#fff6a0", null), circle(0, -0.2, 0.08, "#ffffff", null)], {
      anim: anim({ idle: { x: [0.3, 1.3], y: [0.3, 1.9], sx: [0.2, 6] } }),
    }),
  ],
);

export const LOOKS = looks;
