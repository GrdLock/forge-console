/**
 * The 2D looks of Whizzwood Rally (`data/looks.json`): menu panels, the item icons, the lap pips
 * and the racers' portraits for the story. Origin is the bottom centre, y grows downwards, and
 * one unit is a tile (40 px on screen).
 */
type Json = Record<string, unknown>;
const OUT = "#1d2a3f";

const stroke = (color = OUT, width = 0.06) => ({ color, width });
const rect = (
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  r = 0,
  line = true,
): Json => ({
  t: "rect",
  x,
  y,
  w,
  h,
  ...(r ? { r } : {}),
  fill,
  ...(line ? { stroke: stroke() } : {}),
});
const circle = (x: number, y: number, r: number, fill: string, line = true): Json => ({
  t: "circle",
  x,
  y,
  r,
  fill,
  ...(line ? { stroke: stroke() } : {}),
});
const ellipse = (
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string,
  line = true,
): Json => ({
  t: "ellipse",
  x,
  y,
  rx,
  ry,
  fill,
  ...(line ? { stroke: stroke() } : {}),
});
const poly = (pts: number[], fill: string, line = true): Json => ({
  t: "poly",
  pts,
  closed: true,
  fill,
  ...(line ? { stroke: stroke() } : {}),
});
const eye = (x: number, y: number, r: number): Json => ({ t: "eye", x, y, r });

const looks: Record<string, Json> = {};
const add = (id: string, size: [number, number], shapes: Json[], extra: Json = {}) => {
  looks[id] = { size, parts: [{ shapes }], ...extra };
};

// ---- panels ----------------------------------------------------------------------------------------
const panel = (id: string, w: number, h: number, fill: string, rim: string, r = 0.6) =>
  add(
    id,
    [w / 2, h],
    [
      rect(-w / 2, -h, w, h, rim, r),
      rect(-w / 2 + 0.12, -h + 0.12, w - 0.24, h - 0.24, fill, r * 0.7, false),
    ],
  );
panel("panel-row", 13.4, 1.5, "#2d5a8f", "#ffe27a", 0.5);
panel("panel-wide", 29, 4.8, "#1c2e4a", "#7ad0ff", 0.8);
panel("panel-tall", 17.5, 13, "#1c2e4a", "#7ad0ff", 0.9);
panel("panel-item", 2.2, 2.2, "#22334f", "#ffe27a", 0.5);

// ---- stat bars (five pips, `bar-n` has n of them lit) ---------------------------------------------------------
for (let n = 0; n <= 5; n++) {
  add(
    `bar-${n}`,
    [2.1, 0.7],
    Array.from({ length: 5 }, (_, k) =>
      circle(-1.6 + k * 0.8, -0.35, 0.3, k < n ? "#ffe27a" : "#3a4a66"),
    ),
  );
}

// ---- item icons (about 1.6 tiles, standing on the feet at their bottom) --------------------------------------
add(
  "item-berry",
  [0.8, 1.6],
  [
    circle(0, -0.8, 0.62, "#ff4f6d"),
    circle(-0.2, -1.0, 0.1, "#ffe0e6", false),
    circle(0.22, -0.7, 0.1, "#ffe0e6", false),
    poly([0, -1.4, -0.3, -1.65, 0.3, -1.65], "#4cc24c"),
  ],
);
add(
  "item-bunch",
  [1.0, 1.6],
  [
    circle(-0.4, -0.5, 0.42, "#ff4f6d"),
    circle(0.4, -0.5, 0.42, "#ff4f6d"),
    circle(0, -1.0, 0.42, "#ff4f6d"),
    poly([0, -1.35, -0.3, -1.65, 0.3, -1.65], "#4cc24c"),
  ],
);
add(
  "item-bubble",
  [0.8, 1.6],
  [circle(0, -0.8, 0.7, "#bfe8ff"), circle(-0.25, -1.05, 0.15, "#ffffff", false)],
);
add(
  "item-puddle",
  [0.9, 1.2],
  [ellipse(0, -0.5, 0.85, 0.4, "#8a7436"), ellipse(0.2, -0.6, 0.35, 0.16, "#a28a40", false)],
);
add(
  "item-puff",
  [0.9, 1.6],
  [
    circle(0, -0.8, 0.55, "#ffffff"),
    circle(-0.4, -0.7, 0.4, "#ffffff"),
    circle(0.4, -0.7, 0.4, "#ffffff"),
    eye(-0.2, -0.85, 0.16),
    eye(0.2, -0.85, 0.16),
  ],
);
add(
  "item-tailwind",
  [0.9, 1.6],
  [
    poly(
      [-0.8, -0.6, 0.2, -1.3, 0.2, -0.95, 0.8, -0.95, 0.8, -0.35, 0.2, -0.35, 0.2, 0],
      "#7dffb0",
    ),
  ],
);

// ---- racers' portraits ------------------------------------------------------------------------------------------
interface Face {
  fur: string;
  belly: string;
  scarf: string;
  ears: Json[];
  extra?: Json[];
}
const face = (id: string, f: Face) =>
  add(
    id,
    [1.1, 2.2],
    [
      ...f.ears,
      circle(0, -1.2, 1.0, f.fur),
      ellipse(0, -0.85, 0.55, 0.42, f.belly, false),
      eye(-0.36, -1.4, 0.26),
      eye(0.36, -1.4, 0.26),
      ellipse(0, -0.95, 0.17, 0.12, "#2a2030", false),
      poly([-0.75, -0.2, 0.75, -0.2, 0.9, 0.0, -0.9, 0.0], f.scarf),
      ...(f.extra ?? []),
    ],
  );
const ear = (x: number, y: number, w: number, h: number, c: string): Json => ellipse(x, y, w, h, c);
face("face-dog", {
  fur: "#d89a58",
  belly: "#fff0d6",
  scarf: "#e5484d",
  ears: [ear(-0.95, -1.3, 0.3, 0.6, "#8a5a30"), ear(0.95, -1.3, 0.3, 0.6, "#8a5a30")],
});
face("face-rabbit", {
  fur: "#f4efe9",
  belly: "#ffffff",
  scarf: "#3fa7ff",
  ears: [ear(-0.35, -2.1, 0.2, 0.7, "#f4efe9"), ear(0.35, -2.1, 0.2, 0.7, "#f4efe9")],
});
face("face-tortoise", {
  fur: "#7fbf6a",
  belly: "#d8f0b8",
  scarf: "#f2a93b",
  ears: [ellipse(0, -2.0, 1.0, 0.6, "#58934a")],
});
face("face-frog", {
  fur: "#59c96a",
  belly: "#e6ffd0",
  scarf: "#ffcf3a",
  ears: [circle(-0.55, -2.05, 0.4, "#59c96a"), circle(0.55, -2.05, 0.4, "#59c96a")],
});
face("face-fox", {
  fur: "#f07a2c",
  belly: "#ffffff",
  scarf: "#2d3b7a",
  ears: [
    poly([-1.0, -1.7, -0.6, -2.6, -0.2, -1.9], "#f07a2c"),
    poly([1.0, -1.7, 0.6, -2.6, 0.2, -1.9], "#f07a2c"),
  ],
});
face("face-squirrel", {
  fur: "#b8743a",
  belly: "#f6dfb4",
  scarf: "#44b36a",
  ears: [
    poly([-0.8, -1.9, -0.5, -2.5, -0.2, -2.0], "#b8743a"),
    poly([0.8, -1.9, 0.5, -2.5, 0.2, -2.0], "#b8743a"),
  ],
  extra: [ellipse(1.15, -0.8, 0.35, 0.8, "#c98644")],
});
face("face-badger", {
  fur: "#6f7480",
  belly: "#f0f0f4",
  scarf: "#ff8a3c",
  ears: [circle(-0.7, -2.0, 0.3, "#6f7480"), circle(0.7, -2.0, 0.3, "#6f7480")],
  extra: [rect(-0.18, -2.1, 0.36, 1.1, "#23222c", 0.1, false)],
});
face("face-lamb", {
  fur: "#fbf6ec",
  belly: "#f6d9c0",
  scarf: "#ff8fb8",
  ears: [
    ear(-1.05, -1.3, 0.4, 0.2, "#e8d2c0"),
    ear(1.05, -1.3, 0.4, 0.2, "#e8d2c0"),
    circle(0, -2.15, 0.6, "#fffaf0"),
  ],
});
face("face-comet", {
  fur: "#ffcf5a",
  belly: "#fff4d0",
  scarf: "#2a2a44",
  ears: [circle(-0.65, -2.0, 0.3, "#ffcf5a"), circle(0.65, -2.0, 0.3, "#ffcf5a")],
  extra: [
    ellipse(-0.4, -0.9, 0.08, 0.28, "#3a2a1a", false),
    ellipse(0.4, -0.9, 0.08, 0.28, "#3a2a1a", false),
  ],
});
// Granny Oak, who runs the rally
face("face-oak", {
  fur: "#9b6a3e",
  belly: "#e6c49a",
  scarf: "#4cc24c",
  ears: [
    circle(-0.8, -2.0, 0.5, "#4cc24c"),
    circle(0.8, -2.0, 0.5, "#4cc24c"),
    circle(0, -2.3, 0.55, "#6bd06a"),
  ],
});

// ---- cup badges (the cup's look on the map) ------------------------------------------------------------------------------
add(
  "cup-acorn",
  [1, 2],
  [
    ellipse(0, -0.8, 0.7, 0.8, "#b8743a"),
    ellipse(0, -1.45, 0.8, 0.4, "#7a4a24"),
    rect(-0.06, -2.0, 0.12, 0.4, "#5a3a22", 0, false),
  ],
);
add(
  "cup-splash",
  [1, 2],
  [
    poly([-0.9, -0.9, -0.5, -1.4, 0, -0.9, 0.5, -1.4, 0.9, -0.9, 0.5, -0.3, -0.5, -0.3], "#3fb0ff"),
    circle(0, -1.7, 0.3, "#bfe8ff"),
  ],
);
add(
  "cup-frost",
  [1, 2],
  [
    poly(
      [
        0, -2.0, 0.35, -1.0, 1.0, -1.0, 0.45, -0.5, 0.7, 0.0, 0, -0.35, -0.7, 0.0, -0.45, -0.5,
        -1.0, -1.0, -0.35, -1.0,
      ],
      "#bfe8ff",
    ),
  ],
);

export const LOOKS = looks;
