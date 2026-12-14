/**
 * Wexley Hall's ground floor, carved room by room into a grid of 2 m cells (see
 * `game-lib/src/horror/data.ts` for the characters). Rooms first, then the doors, cases and
 * hiding places, then the lamps, cameras and named points.
 */
import { BLOCKED } from "./dressing.ts";

export const WIDTH = 48;
export const HEIGHT = 27;
/** The storeys, in the order of the building's floors: id and the world height of the floor. */
export const STOREYS = [
  { id: "ground", level: 0 },
  { id: "upper", level: 7.5 },
  { id: "below", level: -5.5 },
] as const;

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
  /** The storey (0 ground, 1 upper, 2 below stairs). */
  readonly storey?: number;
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
    wallTint: "#7a4e51",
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
    wallTint: "#8f8777",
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
    wallTint: "#3f5549",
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
    wallTint: "#695e49",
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
    wallTint: "#7e7464",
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
    wallTint: "#776f5e",
    light: "#0c0c0b",
    ambience: "amb-hall",
  },
  // ---- the Maritime Wing (night 2), east of the corridor
  {
    id: "maritime",
    rect: [27, 1, 12, 10],
    floor: "wood",
    wall: "panelling",
    ceiling: "ceiling",
    height: 6,
    floorTint: "#4a3a2a",
    wallTint: "#39464e",
    light: "#0c1014",
    ambience: "amb-hall",
  },
  {
    id: "chart-room",
    rect: [40, 1, 5, 5],
    floor: "carpet",
    wall: "wallpaper",
    dado: "panelling",
    ceiling: "plaster",
    height: 3.2,
    floorTint: "#22303a",
    wallTint: "#4e4433",
    light: "#1a140c",
    ambience: "amb-hall",
    safe: true,
  },
  {
    id: "lower-gallery",
    rect: [34, 13, 11, 11],
    floor: "tiles",
    wall: "brick",
    ceiling: "concrete",
    height: 4,
    floorTint: "#3a4a44",
    wallTint: "#4e564c",
    light: "#0a0e0e",
    ambience: "amb-hall",
  },
  // ---- the upper floor (nights 3 and 4): Natural History, the theatre, the archive
  {
    id: "landing",
    storey: 1,
    rect: [14, 11, 11, 5],
    floor: "carpet",
    wall: "wallpaper",
    dado: "panelling",
    ceiling: "ceiling",
    height: 4,
    floorTint: "#4a1a1c",
    wallTint: "#3f5549",
    light: "#12140f",
    ambience: "amb-hall",
  },
  {
    id: "natural-history",
    storey: 1,
    rect: [1, 1, 16, 9],
    floor: "parquet",
    wall: "plaster",
    dado: "panelling",
    ceiling: "ceiling",
    height: 7,
    wallTint: "#646454",
    light: "#0e0e0c",
    ambience: "amb-hall",
  },
  {
    id: "specimen-store",
    storey: 1,
    rect: [1, 11, 6, 6],
    floor: "concrete",
    wall: "plaster",
    ceiling: "concrete",
    height: 3,
    wallTint: "#7a7464",
    light: "#0c0c0b",
    ambience: "amb-hall",
    safe: true,
  },
  {
    id: "upper-corridor",
    storey: 1,
    rect: [26, 12, 18, 2],
    floor: "carpet",
    wall: "wallpaper",
    ceiling: "plaster",
    height: 3.4,
    floorTint: "#3a2a40",
    wallTint: "#695e49",
    light: "#100e0c",
    ambience: "amb-hall",
  },
  {
    id: "theatre",
    storey: 1,
    rect: [26, 1, 12, 10],
    floor: "wood",
    wall: "panelling",
    ceiling: "ceiling",
    height: 6,
    floorTint: "#3a2a1c",
    wallTint: "#4e1b20",
    light: "#140c0c",
    ambience: "amb-hall",
  },
  {
    id: "study",
    storey: 1,
    rect: [40, 3, 6, 8],
    floor: "carpet",
    wall: "panelling",
    ceiling: "plaster",
    height: 3.4,
    floorTint: "#2a3a2a",
    light: "#1a120a",
    ambience: "amb-hall",
    safe: true,
  },
  {
    id: "archive",
    storey: 1,
    rect: [33, 15, 8, 8],
    floor: "parquet",
    wall: "plaster",
    ceiling: "plaster",
    height: 3.6,
    wallTint: "#7e7464",
    light: "#0f0e0c",
    ambience: "amb-hall",
  },
  {
    id: "lantern-room",
    storey: 1,
    rect: [26, 15, 6, 6],
    floor: "carpet",
    wall: "wallpaper",
    ceiling: "plaster",
    height: 3.2,
    floorTint: "#2a1a10",
    wallTint: "#393141",
    light: "#120e14",
    ambience: "amb-hall",
  },
  // ---- below stairs (night 5): the boiler, the generator, the cages and the workshop
  {
    id: "boiler-room",
    storey: 2,
    rect: [1, 18, 8, 7],
    floor: "concrete",
    wall: "brick",
    ceiling: "concrete",
    height: 3.6,
    wallTint: "#644e41",
    light: "#100a08",
    ambience: "amb-hall",
  },
  {
    id: "generator",
    storey: 2,
    rect: [10, 18, 7, 7],
    floor: "concrete",
    wall: "brick",
    ceiling: "concrete",
    height: 3.6,
    light: "#0c0c0c",
    ambience: "amb-hall",
  },
  {
    id: "cages",
    storey: 2,
    rect: [1, 8, 12, 8],
    floor: "concrete",
    wall: "plaster",
    ceiling: "concrete",
    height: 3.2,
    wallTint: "#645e51",
    light: "#0c0c0b",
    ambience: "amb-hall",
    safe: true,
  },
  {
    id: "passage",
    storey: 2,
    rect: [14, 9, 3, 6],
    floor: "concrete",
    wall: "brick",
    ceiling: "concrete",
    height: 3,
    light: "#0a0a0a",
    ambience: "amb-hall",
  },
  {
    id: "workshop",
    storey: 2,
    rect: [18, 8, 10, 9],
    floor: "wood",
    wall: "brick",
    ceiling: "concrete",
    height: 4,
    floorTint: "#3a2c20",
    wallTint: "#4e3b31",
    light: "#140e08",
    ambience: "amb-hall",
  },
];

/** Single cells set after the rooms: [x, y, char] on the ground floor, or [x, y, char, storey]. */
const CELLS: readonly (readonly [number, number, string, number?])[] = [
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
  // the grand stair up, in the Entrance Hall, and the service stair down, at the west end
  [19, 13, "="],
  [2, 24, "="],
  // the Maritime Wing: its door off the corridor, the chart room, the arch down to the lower
  // gallery, and the store's back door into it (the second way)
  [26, 6, "d"],
  [39, 3, "d"],
  [36, 11, "."],
  [37, 11, "."],
  [36, 12, "."],
  [37, 12, "."],
  [32, 21, "d"],
  [33, 21, "."],
  [27, 9, "h"],
  [44, 13, "h"],
  // the lodge's hatch (night 4): the old dumbwaiter shaft, which only the Troupe fits
  [9, 16, "S"],
  [9, 15, "v"],
  [9, 14, "v"],
  [9, 13, "v"],
  [8, 13, "v"],
  [7, 13, "v"],
  [6, 13, "v"],
  [5, 13, "v"],
  [4, 13, "v"],
  // ---- upper
  [19, 13, "=", 1],
  [16, 10, "d", 1], // landing <-> natural history
  [3, 10, "d", 1], // natural history <-> specimen store
  [25, 12, "d", 1], // landing <-> corridor
  [30, 11, "d", 1], // corridor <-> theatre
  [41, 11, "d", 1], // corridor <-> study
  [36, 14, "d", 1], // corridor <-> archive
  [28, 14, "d", 1], // corridor <-> lantern room
  [38, 5, "v", 1], // the theatre's flies to the study, for the Troupe
  [39, 5, "v", 1],
  [34, 14, "v", 1], // and a grille from the corridor into the archive
  [1, 5, "h", 1],
  [37, 1, "h", 1],
  [40, 22, "h", 1],
  [6, 16, "h", 1],
  [24, 15, "h", 1],
  // ---- below stairs
  [2, 19, "=", 2],
  [9, 21, "d", 2], // boiler <-> generator
  [4, 16, "d", 2], // boiler <-> cages
  [4, 17, ".", 2],
  [13, 11, "d", 2], // cages <-> passage
  [15, 15, ".", 2], // generator <-> passage
  [15, 16, ".", 2],
  [15, 17, "d", 2],
  [17, 11, "H", 2], // passage <-> workshop: the heavy door
  [8, 24, "h", 2],
  [12, 8, "h", 2],
  [27, 16, "h", 2],
];

/** The water of the lower gallery: knee-deep, and loud to wade. */
const WATER: Rect = [34, 15, 11, 7];

export function carve(storey = 0): string[] {
  const g: string[][] = Array.from({ length: HEIGHT }, () => Array<string>(WIDTH).fill("#"));
  for (const r of ROOMS) {
    if ((r.storey ?? 0) !== storey) continue;
    const [x, y, w, h] = r.rect;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) g[j]![i] = ".";
  }
  if (storey === 0) {
    const [x, y, w, h] = WATER;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) g[j]![i] = "~";
  }
  for (const [x, y, c, f] of CELLS) if ((f ?? 0) === storey) g[y]![x] = c;
  // furniture that stands away from the walls blocks its cell (only where the floor was clear)
  for (const [x, y, f] of BLOCKED) if (f === storey && g[y]![x] === ".") g[y]![x] = "o";
  return g.map((row) => row.join(""));
}

type At = [number, number] | [number, number, number];
const at = (x: number, y: number, storey = 0): At => (storey ? [x, y, storey] : [x, y]);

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
  // the Maritime Wing: cold lamps over the models, the chart room's green-shaded lamp
  { at: at(32, 3), h: 5.6, kind: "chandelier", color: "#c8d8e8", range: 12, circuit: "maritime" },
  { at: at(32, 8), h: 3, kind: "sconce", color: "#b0c8d8", range: 7, circuit: "maritime" },
  { at: at(42, 3), h: 1.5, kind: "desk-lamp", color: "#ffc070", range: 6, circuit: "maritime" },
  { at: at(39, 14), h: 3.6, kind: "bulb", color: "#a8c0b0", range: 8, circuit: "maritime" },
  {
    at: at(39, 22.5),
    h: 3.6,
    kind: "bulb",
    color: "#a8c0b0",
    range: 7,
    circuit: "maritime",
    flicker: 0.6,
  },
  // upper
  { at: at(19, 13, 1), h: 3.7, kind: "chandelier", color: "#ffcf8a", range: 10, circuit: "upper" },
  { at: at(9, 5, 1), h: 6.6, kind: "tube", color: "#d8e0ff", range: 12, circuit: "specimens" },
  { at: at(3, 5, 1), h: 2.3, kind: "case-light", color: "#ffe2b0", range: 4, circuit: "specimens" },
  {
    at: at(11, 5, 1),
    h: 2.3,
    kind: "case-light",
    color: "#ffe2b0",
    range: 4,
    circuit: "specimens",
  },
  { at: at(4, 14, 1), h: 2.6, kind: "bulb", color: "#ffc27a", range: 6, circuit: "upper" },
  { at: at(34, 12.5, 1), h: 3, kind: "bulb", color: "#ffc27a", range: 7, circuit: "upper" },
  {
    at: at(31.5, 3, 1),
    h: 5.6,
    kind: "chandelier",
    color: "#ffb070",
    range: 12,
    circuit: "theatre",
  },
  { at: at(42.5, 6, 1), h: 1.4, kind: "desk-lamp", color: "#ffb060", range: 6, circuit: "upper" },
  {
    at: at(36.5, 18.5, 1),
    h: 3.2,
    kind: "tube",
    color: "#d0e0f0",
    range: 8,
    circuit: "upper",
    flicker: 0.3,
  },
  {
    at: at(28.5, 17.5, 1),
    h: 1.3,
    kind: "work-lamp",
    color: "#fff0c8",
    range: 5,
    circuit: "upper",
  },
  // below
  { at: at(4, 21, 2), h: 3.2, kind: "bulb", color: "#ffa060", range: 7, circuit: "below" },
  {
    at: at(13, 21, 2),
    h: 3.2,
    kind: "work-lamp",
    color: "#fff0c8",
    range: 7,
    circuit: "generator",
  },
  {
    at: at(6, 11.5, 2),
    h: 2.9,
    kind: "tube",
    color: "#d0e0f0",
    range: 9,
    circuit: "generator",
    flicker: 0.4,
  },
  { at: at(15, 11.5, 2), h: 2.7, kind: "bulb", color: "#ffc27a", range: 5, circuit: "generator" },
  {
    at: at(23, 12, 2),
    h: 3.6,
    kind: "work-lamp",
    color: "#ffe0b0",
    range: 9,
    circuit: "generator",
  },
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

export const MORE_CAMERAS = [
  {
    id: "cam-maritime",
    name: "cam.maritime",
    at: at(27.6, 1.6),
    h: 5.4,
    yaw: 135,
    pitch: -24,
    fov: 80,
  },
  { id: "cam-lower", name: "cam.lower", at: at(34.6, 13.6), h: 3.6, yaw: 140, pitch: -22, fov: 80 },
  { id: "cam-nh", name: "cam.nh", at: at(16.4, 9.4, 1), h: 6.4, yaw: -130, pitch: -28, fov: 84 },
  {
    id: "cam-theatre",
    name: "cam.theatre",
    at: at(37.4, 10.4, 1),
    h: 5.2,
    yaw: -140,
    pitch: -24,
    fov: 84,
  },
  {
    id: "cam-generator",
    name: "cam.generator",
    at: at(16.4, 18.6, 2),
    h: 3.2,
    yaw: -130,
    pitch: -22,
    fov: 80,
  },
  {
    id: "cam-workshop",
    name: "cam.workshop",
    at: at(18.6, 8.6, 2),
    h: 3.6,
    yaw: 135,
    pitch: -22,
    fov: 84,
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
  "diver-home": at(39, 18),
  bell: at(32, 8),
  "moth-home": at(14, 5, 1),
  "troupe-a-home": at(28, 4, 1),
  "troupe-b-home": at(31.5, 4, 1),
  "troupe-c-home": at(35, 4, 1),
  "warden-home": at(22.5, 13, 2),
  "hatch-wait": at(9, 15),
  "front-door-in": at(17, 23),
};
