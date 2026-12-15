/**
 * The 3D scene messages: what a 3D game (the racing family) asks the page to draw. Plain data,
 * checked on arrival (scene/check3d.ts) at the same boundary as the 2D scenes. A 3D game sends
 * only these (plus the shared overlay parts: text by key, HUD icons, sounds), and a 2D game may
 * not send them.
 */
import type { SceneText, HudIcon, ResolvedText, ScenePanel, SceneBar } from "./protocol.ts";
import type { LevelLook, SurfaceKind } from "../world3d/surfaces.ts";

/** Metres between road samples in a level scene. */
export const ROAD_STEP = 2;

/** Bits of a road sample's `flags`. */
export const ROAD_FLAGS = { gap: 1, tunnel: 2, bridge: 4, sticky: 8 } as const;

/** One road (the main road or a branch), sampled every `ROAD_STEP` metres. */
export interface RoadScene {
  readonly id: string;
  readonly closed: boolean;
  /** Sample count; every array below is `n` long (positions, ups and sides 3 per sample). */
  readonly n: number;
  readonly pos: readonly number[];
  readonly up: readonly number[];
  readonly side: readonly number[];
  readonly width: readonly number[];
  /** Surface codes, in the order of SURFACES (world3d/schema.ts). */
  readonly surf: readonly number[];
  /** Edge codes (left and right of the direction of travel), in the order of EDGES. */
  readonly edgeL: readonly number[];
  readonly edgeR: readonly number[];
  readonly flags: readonly number[];
}

export const PART_KINDS = ["boost", "ramp", "start", "gate", "sign", "stand"] as const;
export type PartKind = (typeof PART_KINDS)[number];
/** A static thing on the road, drawn once. `s` is in samples (fractions allowed). */
export interface ScenePart {
  readonly kind: PartKind;
  readonly road: number;
  readonly s: number;
  /** Metres to the right of the centre line. */
  readonly lat: number;
  readonly w: number;
  readonly len: number;
  readonly model?: string;
}

/** Scenery of one model: x, y, z, yaw, scale for each instance, one after the other. */
export interface SceneryBatch {
  readonly model: string;
  readonly t: readonly number[];
}

/**
 * An interior (session 13c, the horror family): floors of 2 m cells (the characters of
 * `horror/data.ts` CELL_CHARS), each zone's surfaces and ceiling height, the doors, the lamps,
 * the props and the CCTV points. The page builds walls, floors, ceilings and doors from it.
 */
export const INTERIOR_CELLS = "#.dkHSvh=~wco " as const;
/**
 * Furniture the page draws in an interior: a set dresser's kit of period pieces (session 13c).
 * A package names a kind, a place, a turn and a tint; the shapes are the adapter's.
 */
export const INTERIOR_FURNITURE = [
  "plinth",
  "bust",
  "statue",
  "mannequin",
  "portrait",
  "landscape",
  "mirror",
  "plaque",
  "notice-board",
  "wall-clock",
  "grandfather-clock",
  "bench",
  "chair",
  "armchair",
  "sofa",
  "table",
  "desk",
  "lodge-desk",
  "crt",
  "telephone",
  "bureau",
  "filing-cabinet",
  "locker",
  "bookcase",
  "shelves",
  "archive-boxes",
  "crate",
  "crates",
  "dust-sheet",
  "sheeted-figure",
  "barrier",
  "sign-stand",
  "coat-stand",
  "radiator",
  "pipes",
  "fuse-box",
  "breaker-panel",
  "keypad",
  "glass-cabinet",
  "vitrine",
  "candelabra",
  "rug",
  "palm",
  "fireplace",
  "piano",
  "counter",
  "trolley",
  "ladder",
  "bucket",
  "curtains",
  "easel",
  "workbench",
  "wardrobe",
  "wax-figure",
  "stairs-up",
  "stairs-down",
  "boiler",
  "generator",
  "cage",
  "bell",
] as const;
export type InteriorFurnitureKind = (typeof INTERIOR_FURNITURE)[number];
export const INTERIOR_DOOR_KINDS = ["plain", "staff", "heavy", "shutter"] as const;
export type InteriorDoorKind = (typeof INTERIOR_DOOR_KINDS)[number];
export const INTERIOR_FIXTURE_KINDS = [
  "bulb",
  "tube",
  "sconce",
  "chandelier",
  "exit-sign",
  "case-light",
  "work-lamp",
  "desk-lamp",
] as const;

export interface InteriorZone {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly height: number;
  readonly floor: SurfaceKind;
  readonly wall: SurfaceKind;
  readonly dado?: SurfaceKind;
  readonly ceiling: SurfaceKind;
  readonly floorTint?: string;
  readonly wallTint?: string;
  /** The faint colour of the room's own dark. */
  readonly light?: string;
}

export interface InteriorScene {
  /** Metres a cell is across. */
  readonly cell: number;
  readonly floors: readonly {
    readonly level: number;
    readonly w: number;
    readonly h: number;
    readonly cells: string;
    readonly zones: readonly InteriorZone[];
  }[];
  readonly doors: readonly {
    readonly floor: number;
    readonly x: number;
    readonly y: number;
    readonly axis: "x" | "z";
    readonly kind: InteriorDoorKind;
  }[];
  readonly fixtures: readonly {
    readonly floor: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly kind: (typeof INTERIOR_FIXTURE_KINDS)[number];
    readonly color: string;
    readonly range: number;
  }[];
  readonly props: readonly {
    readonly model: string;
    readonly floor: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Degrees. */
    readonly yaw: number;
    readonly scale: number;
    readonly tint?: string;
  }[];
  readonly cameras: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  /** Furniture: x and z in metres on the floor, yaw in degrees (a wall piece faces out along it). */
  readonly furniture?: readonly {
    readonly kind: InteriorFurnitureKind;
    readonly floor: number;
    readonly x: number;
    readonly z: number;
    readonly yaw: number;
    readonly tint?: string;
  }[];
}

export interface LevelScene3D {
  readonly type: "level3d";
  readonly environment: string;
  readonly roads: readonly RoadScene[];
  readonly parts: readonly ScenePart[];
  readonly scenery: readonly SceneryBatch[];
  readonly music: string | null;
  /** What this level changes about the environment's look (time of day, ground surface). */
  readonly look?: LevelLook;
  /** A building to walk through (the horror family); a level with one has no roads. */
  readonly interior?: InteriorScene;
  /** Boxes a general game builds its world from (session 14b): centre, size, surface, colour. */
  readonly blocks?: readonly SceneBlock[];
  /** A flat ground under a general game's world, centred on the origin (session 14b). */
  readonly ground?: SceneGround;
}

export interface SceneBlock {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  readonly h: number;
  readonly d: number;
  readonly surface?: SurfaceKind;
  readonly tint?: string;
  readonly glow?: boolean;
  /** A wedge: its top rises from the bottom of the box to its full height on this side. */
  readonly ramp?: RampSide;
}

export const RAMP_SIDES = ["east", "west", "north", "south"] as const;
export type RampSide = (typeof RAMP_SIDES)[number];

/** One kind of ground a grid of cells can use. */
export interface GroundCell {
  readonly surface?: SurfaceKind;
  readonly tint?: string;
}

/**
 * A slab whose top is at y 0. With `cols`, `palette` and `cells` it is a grid: `cells` are
 * palette indexes row by row from the far (north) edge, -1 for a hole.
 */
export interface SceneGround {
  readonly w: number;
  readonly d: number;
  readonly surface?: SurfaceKind;
  readonly tint?: string;
  readonly cols?: number;
  readonly palette?: readonly GroundCell[];
  readonly cells?: readonly number[];
}

export const OBJECT_STATES = [
  "idle",
  "drive",
  "drift",
  "boost",
  "air",
  "spin",
  "happy",
  "sad",
  // session 13c: figures that walk, reach and crawl (a model maps each to a clip)
  "walk",
  "run",
  "reach",
  "crawl",
  "hang",
  "fly",
  "scare",
] as const;
export type ObjectState = (typeof OBJECT_STATES)[number];

export interface Object3D {
  readonly id: string;
  readonly model: string;
  /** Models attached to this one's mounts (wheels, a racer, a flag). */
  readonly parts?: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Where the object faces and which way is up (unit vectors), so a loop can turn it upside down. */
  readonly f: readonly [number, number, number];
  readonly u: readonly [number, number, number];
  readonly scale?: number;
  readonly state?: ObjectState;
  readonly tint?: string;
  readonly tint2?: string;
  /** Seconds into the animation. */
  readonly t?: number;
  /** Metres a second, for wheel spin. */
  readonly speed?: number;
  /** -1 to 1, for the front wheels. */
  readonly steer?: number;
}

export const EFFECT3D_NAMES = [
  "dust",
  "sparks",
  "boost",
  "splash",
  "confetti",
  "puff",
  "skid",
  "snow-spray",
  "leaves",
  "stars",
  // session 13c
  "dust-motes",
  "drip",
] as const;
export type Effect3DName = (typeof EFFECT3D_NAMES)[number];
export interface SceneEffect3D {
  readonly name: Effect3DName;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color?: string;
}

/** A racer on the minimap: distance along its road and which road. */
export interface Marker {
  readonly road: number;
  readonly s: number;
  readonly lat: number;
  readonly color: string;
  readonly player: boolean;
}

export interface FrameScene3D {
  readonly type: "frame3d";
  readonly tick: number;
  readonly camera: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly tx: number;
    readonly ty: number;
    readonly tz: number;
    readonly fov: number;
    readonly roll: number;
    readonly shake: number;
  };
  readonly objects: readonly Object3D[];
  readonly effects: readonly SceneEffect3D[];
  readonly markers: readonly Marker[];
  readonly engine: { readonly pitch: number; readonly volume: number };
  readonly texts: readonly SceneText[];
  readonly hud: readonly HudIcon[];
  readonly sounds: readonly string[];
  readonly overlay: { readonly fade: number; readonly dim: number };
  /** Draw the minimap (the race), or not (menus). */
  readonly minimap: boolean;
  /** Session 14b: filled rectangles and meters over the picture (screen space only in 3D). */
  readonly panels?: readonly ScenePanel[];
  readonly bars?: readonly SceneBar[];
  /** Session 14b: change the music now, and the song clock (see the 2D frame). */
  readonly music?: string | null;
  readonly musicTime?: number;
  /** Interior frames (session 13c): what is lit, open and heard, and how the picture looks. */
  readonly room?: RoomFrame;
}

/** A positional sound: a package or library sound at a place, at a loudness. */
export interface Sound3D {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vol: number;
}

export interface RoomFrame {
  /** The floor drawn (the one the camera is on). */
  readonly floor: number;
  /** Fixture indices that are off, and those flickering. */
  readonly off: readonly number[];
  readonly flicker: readonly number[];
  /** How open each door is, 0 to 1, by index. */
  readonly doors: readonly number[];
  /** Lamps by fixture index drawn red (a door lamp that warns), at most 8. */
  readonly alarm: readonly number[];
  readonly torch: {
    readonly on: boolean;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly dx: number;
    readonly dy: number;
    readonly dz: number;
    /** Battery, 0 to 1 (a weak torch is dim and yellow). */
    readonly power: number;
  };
  /** "cctv" draws the picture as a camera's: grey, lined, noisy. */
  readonly view: "eye" | "cctv";
  /** Static over the camera picture, 0 to 1. */
  readonly static: number;
  readonly grain: number;
  readonly vignette: number;
  readonly chroma: number;
  /** Positional loops and sounds, at most 16. */
  readonly sounds3d: readonly Sound3D[];
  /** The room's sound loop (a music name), or null. */
  readonly ambience: string | null;
  /** 0 to 1: drives the drone and the heartbeat. */
  readonly tension: number;
  /** 0 to 3: how sudden this moment is (the page fades it in the gentle setting). */
  readonly scare: number;
  /**
   * Where the current task lies, for the compass at the top of the screen: the next point to walk
   * to (round corners and through doors) and the metres left to the task itself.
   */
  readonly guide?: { readonly x: number; readonly z: number; readonly dist: number };
  /** Props of the interior (by index) not drawn now: an exhibit that is out of its place. */
  readonly hiddenProps?: readonly number[];
  /**
   * The map screen, drawn from the interior's own floor plan: the floor shown, the rooms seen
   * (indices into that floor's zones; the rest stay dark), where the keeper is and faces, and up
   * to 8 marked places.
   */
  readonly map?: {
    readonly floor: number;
    readonly seen: readonly number[];
    readonly x: number;
    readonly z: number;
    readonly yaw: number;
    readonly marks: readonly { readonly x: number; readonly z: number }[];
  };
}

export type Scene3D = LevelScene3D | FrameScene3D;

/** What the 3D adapter draws: a checked frame whose texts have been turned into words. */
export type RenderFrame3D = Omit<FrameScene3D, "texts"> & {
  readonly texts: readonly ResolvedText[];
};

export const SCENE3D_CAPS = {
  /** Interiors (session 13c). */
  floors: 3,
  floorCells: 64 * 48,
  zones: 40,
  doors: 64,
  fixtures: 400,
  props: 2000,
  furniture: 1500,
  cameras: 16,
  sounds3d: 16,
  objects: 300,
  effects: 64,
  markers: 16,
  roads: 9,
  roadSamples: 6000,
  sceneryInstances: 30000,
  parts: 400,
  /** General games' boxes (session 14b). */
  blocks: 2000,
  groundCells: 6400,
  /** Far enough to hold any track and its surroundings. */
  world: 5000,
} as const;
