/**
 * Wexley Hall's ground floor, carved room by room into a grid of 2 m cells (see
 * `game-lib/src/horror/data.ts` for the characters). Rooms first, then the doors, cases and
 * hiding places, then the lamps, cameras and named points.
 */
import { BLOCKED } from "./dressing.ts";

export const WIDTH = 34;
export const HEIGHT = 27;

type Rect = readonly [x: number, y: number, w: number, h: number];

export interface Room {
  readonly id: string;
  readonly rect: Rect;
  readonly floor: string;
  readonly wall: string;
  readonly dado?: string;
  readonly ceiling: string;
  readonly height: number;
  readonly floorTint?: string;
  readonly wallTint?: string;
  readonly light?: string;
  readonly ambience?: string;
  readonly safe?: boolean;
}

export const ROOMS: readonly Room[] = [
  {
    id: "west-gallery",
    rect: [1, 1, 9, 11],
    floor: "parquet",
    wall: "wallpaper",
    dado: "panelling",
    ceiling: "ceiling",
    height: 4.6,
    wallTint: "#5a3a3c",
    light: "#1a1210",
    ambience: "amb-hall",
  },
  {
    id: "wax-hall",
    rect: [11, 1, 12, 11],
    floor: "marble",
    wall: "plaster",
    dado: "panelling",
    ceiling: "ceiling",
    height: 5.2,
    wallTint: "#6a6458",
    light: "#141210",
    ambience: "amb-hall",
  },
  {
    id: "entrance",
    rect: [12, 13, 11, 12],
    floor: "tiles",
    wall: "wallpaper",
    dado: "panelling",
    ceiling: "ceiling",
    height: 6,
    wallTint: "#2f3f36",
    light: "#12140f",
    ambience: "amb-hall",
  },
  {
    id: "lodge",
    rect: [7, 17, 4, 4],
    floor: "carpet",
    wall: "panelling",
    ceiling: "plaster",
    height: 2.8,
    floorTint: "#5a2a22",
    light: "#2a1a0e",
    ambience: "amb-hall",
    safe: true,
  },
  {
    id: "west-corridor",
    rect: [1, 13, 3, 12],
    floor: "carpet",
    wall: "wallpaper",
    dado: "panelling",
    ceiling: "plaster",
    height: 3.4,
    floorTint: "#3a2a40",
    wallTint: "#4e4636",
    light: "#100e0c",
    ambience: "amb-hall",
  },
  {
    id: "east-corridor",
    rect: [24, 3, 2, 22],
    floor: "parquet",
    wall: "plaster",
    ceiling: "plaster",
    height: 3.4,
    wallTint: "#5d564a",
    light: "#0f0e0c",
    ambience: "amb-hall",
  },
  {
    id: "fuse-room",
    rect: [27, 13, 5, 4],
    floor: "concrete",
    wall: "brick",
    ceiling: "concrete",
    height: 3,
    light: "#0c0c0c",
    ambience: "amb-hall",
  },
  {
    id: "store",
    rect: [27, 19, 5, 5],
    floor: "concrete",
    wall: "plaster",
    ceiling: "concrete",
    height: 3,
    wallTint: "#585246",
    light: "#0c0c0b",
    ambience: "amb-hall",
  },
];

/** Single cells set after the rooms: [x, y, char]. */
const CELLS: readonly (readonly [number, number, string])[] = [
  // doors
  [10, 6, "d"], // gallery <-> wax hall
  [2, 12, "d"], // gallery <-> west corridor
  [16, 12, "."], // the arch from the wax hall to the entrance hall
  [17, 12, "."],
  [18, 12, "."],
  [23, 5, "d"], // wax hall <-> east corridor
  [23, 18, "d"], // entrance <-> east corridor
  [26, 14, "d"], // corridor <-> fuse room
  [26, 21, "d"], // corridor <-> store
  // the lodge: a short passage to the west corridor, a shutter each side
  [4, 18, "."],
  [5, 18, "."],
  [6, 18, "S"], // left
  [11, 18, "S"], // right, into the entrance hall
  // the front door (it stays shut until the last night)
  [17, 25, "H"],
  // display cases in the wax hall: the figures stand in glass
  [13, 3, "c"],
  [13, 8, "c"],
  [20, 3, "c"],
  [20, 8, "c"],
  // hiding places: cabinets and a dust-sheeted wardrobe
  [1, 7, "h"],
  [22, 1, "h"],
  [12, 23, "h"],
  [25, 9, "h"],
  [31, 23, "h"],
  [3, 24, "h"],
];

export function carve(): string[] {
  const g: string[][] = Array.from({ length: HEIGHT }, () => Array<string>(WIDTH).fill("#"));
  for (const r of ROOMS) {
    const [x, y, w, h] = r.rect;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) g[j]![i] = ".";
  }
  for (const [x, y, c] of CELLS) g[y]![x] = c;
  // furniture that stands away from the walls blocks its cell (only where the floor was clear)
  for (const [x, y] of BLOCKED) if (g[y]![x] === ".") g[y]![x] = "o";
  return g.map((row) => row.join(""));
}

type At = [number, number] | [number, number, number];
const at = (x: number, y: number): At => [x, y];

export const FIXTURES = [
  // the entrance hall's chandelier and wall lamps
  { at: at(17, 18), h: 5.2, kind: "chandelier", color: "#ffcf8a", range: 16, circuit: "main" },
  { at: at(12.6, 15), h: 2.6, kind: "sconce", color: "#ffb870", range: 7, circuit: "main" },
  { at: at(22.4, 15), h: 2.6, kind: "sconce", color: "#ffb870", range: 7, circuit: "main" },
  { at: at(17, 24.5), h: 3.6, kind: "exit-sign", color: "#3aff7a", range: 3, circuit: "emergency" },
  // the wax hall: case lights and a pair of tubes
  { at: at(13, 3), h: 2.3, kind: "case-light", color: "#ffe2b0", range: 4, circuit: "cases" },
  {
    at: at(13, 8),
    h: 2.3,
    kind: "case-light",
    color: "#ffe2b0",
    range: 4,
    circuit: "cases",
    flicker: 0.4,
  },
  { at: at(20, 3), h: 2.3, kind: "case-light", color: "#ffe2b0", range: 4, circuit: "cases" },
  { at: at(20, 8), h: 2.3, kind: "case-light", color: "#ffe2b0", range: 4, circuit: "cases" },
  { at: at(16.5, 5.5), h: 4.9, kind: "tube", color: "#d8e6ff", range: 10, circuit: "main" },
  // the gallery's picture lights
  { at: at(5, 3), h: 3.2, kind: "sconce", color: "#ffbf80", range: 7, circuit: "main" },
  {
    at: at(5, 9),
    h: 3.2,
    kind: "sconce",
    color: "#ffbf80",
    range: 7,
    circuit: "main",
    flicker: 0.15,
  },
  // corridors: a bulb here and there
  { at: at(2, 16), h: 3, kind: "bulb", color: "#ffc27a", range: 6, circuit: "main" },
  { at: at(2, 22), h: 3, kind: "bulb", color: "#ffc27a", range: 6, circuit: "main", flicker: 0.3 },
  { at: at(24.5, 6), h: 3, kind: "bulb", color: "#ffc27a", range: 6, circuit: "main" },
  { at: at(24.5, 14), h: 3, kind: "bulb", color: "#ffc27a", range: 6, circuit: "main" },
  { at: at(24.5, 22), h: 3, kind: "bulb", color: "#ffc27a", range: 6, circuit: "main" },
  // the fuse room's work lamp and the store's tube
  { at: at(29, 14), h: 2.4, kind: "work-lamp", color: "#fff0c8", range: 6, circuit: "main" },
  {
    at: at(29, 21),
    h: 2.8,
    kind: "tube",
    color: "#d0e0f0",
    range: 7,
    circuit: "main",
    flicker: 0.5,
  },
  // the lodge: its own desk lamp, on the lodge's circuit
  { at: at(8.4, 20.38), h: 1.29, kind: "desk-lamp", color: "#ffb060", range: 6, circuit: "lodge" },
];

export const CAMERAS = [
  {
    id: "cam-entrance",
    name: "cam.entrance",
    at: at(22.4, 13.6),
    h: 5,
    yaw: -135,
    pitch: -24,
    fov: 80,
  },
  { id: "cam-wax", name: "cam.wax", at: at(11.6, 1.6), h: 4.6, yaw: 45, pitch: -22, fov: 80 },
  {
    id: "cam-gallery",
    name: "cam.gallery",
    at: at(9.4, 11.4),
    h: 4,
    yaw: -140,
    pitch: -20,
    fov: 78,
  },
  {
    id: "cam-corridor",
    name: "cam.corridor",
    at: at(25.4, 3.6),
    h: 3,
    yaw: 180,
    pitch: -14,
    fov: 70,
  },
];

export const POINTS: Record<string, At> = {
  "lodge-seat": at(8.5, 19),
  "lodge-door": at(9, 18),
  "left-wait": at(5, 18),
  "right-wait": at(12, 18),
  "lamplighter-home": at(16.5, 3.4),
  "front-door": at(17, 24),
  "fuse-room": at(29, 15),
  "west-end": at(2, 23),
};
