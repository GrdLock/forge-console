/**
 * Sparkwing's tile themes (tiles.json) and skies (backgrounds.json). Tile codes are the shooter's
 * aerial codes (game-lib/src/shooter/tiles.ts); a theme only recolours them.
 */
type Style = { fill: string; edge: string; accent?: string; front?: string; pattern?: string };
type Theme = { styles: Record<string, Style> };

/** Aerial tile codes by name, as in the library. */
export const CODE = {
  sky: 0,
  deep: 1,
  shallow: 2,
  sand: 3,
  grass: 4,
  field: 5,
  forest: 6,
  road: 7,
  dirt: 8,
  river: 9,
  dock: 10,
  cliff: 11,
  mesa: 12,
  crag: 13,
  snow: 14,
  ice: 15,
  marsh: 16,
  pond: 17,
  deck: 18,
  roof: 19,
  girder: 20,
  cloud: 21,
} as const;
const theme = (styles: Partial<Record<keyof typeof CODE, Style>>): Theme => ({
  styles: Object.fromEntries(
    Object.entries(styles).map(([k, v]) => [String(CODE[k as keyof typeof CODE]), v]),
  ),
});

export const TILES: Record<string, Theme> = {
  harbour: theme({
    deep: { fill: "#1f8fcc", edge: "#1a78b0", accent: "#66c8f0", front: "#145a86" },
    shallow: { fill: "#3fcad6", edge: "#2fb0c0", accent: "#a8f0f4", front: "#248a9c" },
    sand: {
      fill: "#f6e4ac",
      edge: "#e6cc8c",
      accent: "#fff4cc",
      front: "#c9ab6a",
      pattern: "shells",
    },
    grass: {
      fill: "#84d062",
      edge: "#6cb84c",
      accent: "#a8e284",
      front: "#4e9a3a",
      pattern: "flowers",
    },
    forest: { fill: "#34a05a", edge: "#278048", accent: "#5cc070", front: "#1a6036" },
    roof: { fill: "#e0644a", edge: "#b84a34", accent: "#f08a6a", front: "#8a3424" },
    road: { fill: "#c8b8a0", edge: "#a89880", accent: "#ffffff", front: "#8a7a64" },
    dock: { fill: "#c08a52", edge: "#96663a", accent: "#d8a46a", front: "#6e4826" },
    cliff: { fill: "#d8d0c0", edge: "#b8ae9c", accent: "#f4f0e6", front: "#8e8474" },
    field: { fill: "#b6d65e", edge: "#e2c85a", accent: "#f0dc80", front: "#84a842" },
  }),
  canyon: theme({
    dirt: { fill: "#dca474", edge: "#c48a5c", accent: "#ecc094", front: "#a06c44" },
    cliff: { fill: "#c8643e", edge: "#a24c30", accent: "#e88a60", front: "#7a3420" },
    mesa: {
      fill: "#e09a62",
      edge: "#c4804c",
      accent: "#f2b884",
      front: "#a86438",
      pattern: "flowers",
    },
    river: { fill: "#4ab0b8", edge: "#3a96a0", accent: "#a8e8ea", front: "#2a7a84" },
    sand: { fill: "#ecc890", edge: "#d8b074", accent: "#f8dcae", front: "#b88e5c" },
    grass: { fill: "#b0bc62", edge: "#96a44e", accent: "#cad480", front: "#7a8a3e" },
    forest: {
      fill: "#5e9a48",
      edge: "#4a803a",
      accent: "#86bc66",
      front: "#365e2a",
      pattern: "flowers",
    },
    road: { fill: "#a88a6a", edge: "#8a6e52", accent: "#e8d8b8", front: "#6a523c" },
    dock: { fill: "#9a6a3a", edge: "#7a4e2a", accent: "#b8844e", front: "#5a3a1e" },
    crag: { fill: "#b8704a", edge: "#94563a", accent: "#e8b08a", front: "#6a3a24" },
  }),
  marsh: theme({
    marsh: { fill: "#6f925a", edge: "#5a7c48", accent: "#a2c07a", front: "#46653a" },
    pond: { fill: "#3f7c7a", edge: "#346866", accent: "#86c88e", front: "#2a5654" },
    shallow: { fill: "#5a9488", edge: "#4a7e74", accent: "#9cc8b8", front: "#3a6a60" },
    deep: { fill: "#2e5e68", edge: "#264e58", accent: "#5a8e98", front: "#1e4048" },
    grass: {
      fill: "#7c9c5a",
      edge: "#668448",
      accent: "#9cba76",
      front: "#4e6a38",
      pattern: "flowers",
    },
    forest: { fill: "#3c6e48", edge: "#2e5a3a", accent: "#5a8e5e", front: "#203e2a" },
    dirt: { fill: "#8e7a58", edge: "#766446", accent: "#a8946e", front: "#5a4a32" },
    dock: { fill: "#8a6a44", edge: "#6a4e30", accent: "#a88458", front: "#4a3620" },
    roof: { fill: "#8a5a6a", edge: "#6a4252", accent: "#a87a8a", front: "#4a2c38" },
    cliff: { fill: "#6a7a6a", edge: "#566456", accent: "#8a9a8a", front: "#3e4a3e" },
  }),
  frost: theme({
    snow: { fill: "#f2f7fc", edge: "#d6e4f2", accent: "#ffffff", front: "#b4c8e0" },
    ice: { fill: "#a8def2", edge: "#80c8e4", accent: "#eefbff", front: "#5ea8cc" },
    crag: { fill: "#8c94a8", edge: "#6c7488", accent: "#f6faff", front: "#525a6e" },
    deep: { fill: "#1c4c7c", edge: "#163e68", accent: "#4a80b4", front: "#0e2e52" },
    shallow: { fill: "#3c84b4", edge: "#2e6e9a", accent: "#8ac4e8", front: "#205a82" },
    forest: {
      fill: "#2a6a5a",
      edge: "#1e5446",
      accent: "#3e8a74",
      front: "#123a30",
      pattern: "frost",
    },
    cliff: { fill: "#c8d6e6", edge: "#a6b8cc", accent: "#f2f8ff", front: "#7a8ca4" },
    road: { fill: "#c8d0dc", edge: "#a8b4c4", accent: "#ffffff", front: "#8a96a8" },
    roof: { fill: "#5a7aa8", edge: "#46628c", accent: "#ffffff", front: "#2e4466" },
    dock: { fill: "#8a6a4a", edge: "#6a4e34", accent: "#a88a64", front: "#4a3624" },
  }),
  gears: theme({
    deck: {
      fill: "#8a8e98",
      edge: "#6c707a",
      accent: "#f2c84a",
      front: "#555862",
      pattern: "stripes",
    },
    roof: { fill: "#b06844", edge: "#8a4e30", accent: "#d08a62", front: "#6a3a22" },
    road: { fill: "#5e5c66", edge: "#4a4852", accent: "#f2c84a", front: "#3a3842" },
    girder: { fill: "#c07a3a", edge: "#8a5428", accent: "#e8a860", front: "#4a2e18" },
    cliff: { fill: "#767a86", edge: "#5c606c", accent: "#9aa0ae", front: "#40444e" },
    dirt: { fill: "#7a6a5a", edge: "#625446", accent: "#968672", front: "#4a3e32" },
    river: { fill: "#5a7a7a", edge: "#4a6666", accent: "#8aaaa8", front: "#3a5050" },
    grass: { fill: "#7a9258", edge: "#647a46", accent: "#96ac70", front: "#4a5e34" },
    shallow: { fill: "#5a8088", edge: "#4a6a72", accent: "#8aaab0", front: "#3a5258" },
    deep: { fill: "#3a5a66", edge: "#2e4a54", accent: "#5a7a86", front: "#22363e" },
  }),
  tower: theme({
    cloud: { fill: "#fbe8e0", edge: "#e8c8c8", accent: "#fff6f0", front: "#c8a0b0" },
    girder: { fill: "#a0785a", edge: "#6e5040", accent: "#d0a87a", front: "#3a2a22" },
    deck: { fill: "#7a6e66", edge: "#5e544e", accent: "#ffd23f", front: "#463e3a" },
    roof: { fill: "#8a5a7a", edge: "#6a4260", accent: "#aa7a9a", front: "#4a2a40" },
    cliff: { fill: "#6a5a6a", edge: "#544654", accent: "#8a7a8a", front: "#3a2e3a" },
    dirt: { fill: "#8a7666", edge: "#6e5e50", accent: "#a6927e", front: "#4e4238" },
  }),
  starlight: theme({
    cloud: { fill: "#3c4a8a", edge: "#2e3a70", accent: "#5a6aaa", front: "#1e2650" },
    deep: { fill: "#10305a", edge: "#0c264a", accent: "#2a5a8a", front: "#081a34" },
    shallow: { fill: "#1e4a7a", edge: "#183e66", accent: "#4a7aaa", front: "#0e2a4a" },
    sand: { fill: "#8a8ab8", edge: "#7070a0", accent: "#aaaad0", front: "#545480" },
    grass: {
      fill: "#3a6a6a",
      edge: "#2e5858",
      accent: "#5a8a8a",
      front: "#1e4040",
      pattern: "flowers",
    },
    forest: { fill: "#24504a", edge: "#1a403a", accent: "#3a6e66", front: "#0e2a26" },
    girder: { fill: "#6a7ab0", edge: "#4a5a90", accent: "#aab8ff", front: "#2a3460" },
    crag: { fill: "#5a6090", edge: "#444a78", accent: "#e8ecff", front: "#2e3258" },
    roof: { fill: "#6a4a8a", edge: "#523670", accent: "#ffd23f", front: "#36224e" },
  }),
};
// the stage-select map uses the harbour's colours
TILES.map = TILES.harbour!;

type Layer = {
  kind: string;
  color: string;
  factor: number;
  seed?: number;
  alpha?: number;
  speed?: number;
  place?: "under" | "low" | "high";
};
const bg = (sky: [string, string], layers: Layer[]) => ({ sky, layers });

export const BACKGROUNDS = {
  harbour: bg(
    ["#9ad8f8", "#d4f0ff"],
    [
      { kind: "cloud-shadows", color: "#0e3a5a", factor: 1.12, seed: 3, speed: 0.5, place: "low" },
      {
        kind: "high-clouds",
        color: "#ffffff",
        factor: 1.55,
        seed: 5,
        alpha: 0.55,
        speed: 0.6,
        place: "high",
      },
    ],
  ),
  canyon: bg(
    ["#ffd8a8", "#ffeacc"],
    [
      { kind: "cloud-shadows", color: "#4a1a0e", factor: 1.1, seed: 8, speed: 0.4, place: "low" },
      {
        kind: "high-clouds",
        color: "#fff2e0",
        factor: 1.6,
        seed: 9,
        alpha: 0.35,
        speed: 0.5,
        place: "high",
      },
    ],
  ),
  marsh: bg(
    ["#a8c8b8", "#d8e8d8"],
    [
      { kind: "mist", color: "#e8f4ea", factor: 1.08, seed: 11, speed: 0.25, place: "low" },
      { kind: "cloud-shadows", color: "#1a2a22", factor: 1.15, seed: 12, speed: 0.3, place: "low" },
      {
        kind: "mist",
        color: "#f4fbf4",
        factor: 1.4,
        seed: 13,
        alpha: 0.8,
        speed: 0.4,
        place: "high",
      },
    ],
  ),
  frost: bg(
    ["#c8e4ff", "#f0f8ff"],
    [
      { kind: "cloud-shadows", color: "#2a4a7a", factor: 1.12, seed: 15, speed: 0.5, place: "low" },
      {
        kind: "high-clouds",
        color: "#f4faff",
        factor: 1.55,
        seed: 16,
        alpha: 0.6,
        speed: 0.7,
        place: "high",
      },
    ],
  ),
  gears: bg(
    ["#e8b890", "#f4d8c0"],
    [
      { kind: "mist", color: "#ffe2c4", factor: 1.1, seed: 18, speed: 0.35, place: "low" },
      {
        kind: "high-clouds",
        color: "#c8b8a8",
        factor: 1.5,
        seed: 19,
        alpha: 0.45,
        speed: 0.5,
        place: "high",
      },
    ],
  ),
  tower: bg(
    ["#ff9a7a", "#8a6ab8"],
    [
      { kind: "valley", color: "#7a8a6a", factor: 0.12, seed: 21, alpha: 0.6, place: "under" },
      {
        kind: "cloudbank",
        color: "#ffd8d0",
        factor: 0.3,
        seed: 22,
        alpha: 0.55,
        speed: 0.4,
        place: "under",
      },
      {
        kind: "clouds",
        color: "#ffe6e0",
        factor: 0.55,
        seed: 23,
        alpha: 0.85,
        speed: 0.9,
        place: "under",
      },
      {
        kind: "high-clouds",
        color: "#ffe0d0",
        factor: 1.6,
        seed: 24,
        alpha: 0.5,
        speed: 0.8,
        place: "high",
      },
    ],
  ),
  storm: bg(
    ["#5a4a8a", "#2a2450"],
    [
      {
        kind: "cloudbank",
        color: "#6a5a9a",
        factor: 0.2,
        seed: 25,
        alpha: 0.7,
        speed: 0.6,
        place: "under",
      },
      {
        kind: "clouds",
        color: "#8a7ab8",
        factor: 0.5,
        seed: 26,
        alpha: 0.9,
        speed: 1.4,
        place: "under",
      },
      {
        kind: "high-clouds",
        color: "#b8a8e0",
        factor: 1.6,
        seed: 27,
        alpha: 0.45,
        speed: 1.2,
        place: "high",
      },
    ],
  ),
  starlight: bg(
    ["#0a1030", "#1a2a5a"],
    [
      { kind: "sea-far", color: "#0e2a4a", factor: 0.18, seed: 28, place: "under" },
      { kind: "stars", color: "#ffffff", factor: 0.06, seed: 29, place: "under" },
      {
        kind: "high-clouds",
        color: "#8a9ad8",
        factor: 1.5,
        seed: 30,
        alpha: 0.3,
        speed: 0.5,
        place: "high",
      },
    ],
  ),
  title: bg(
    ["#9ad8f8", "#d4f0ff"],
    [
      { kind: "cloud-shadows", color: "#0e3a5a", factor: 1.12, seed: 3, speed: 0.5, place: "low" },
      {
        kind: "high-clouds",
        color: "#ffffff",
        factor: 1.55,
        seed: 31,
        alpha: 0.6,
        speed: 0.6,
        place: "high",
      },
    ],
  ),
};
