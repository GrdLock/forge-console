/**
 * The 3D scene messages: what a 3D game (the racing family) asks the page to draw. Plain data,
 * checked on arrival (scene/check3d.ts) at the same boundary as the 2D scenes. A 3D game sends
 * only these (plus the shared overlay parts: text by key, HUD icons, sounds), and a 2D game may
 * not send them.
 */
import type { SceneText, HudIcon, ResolvedText } from "./protocol.ts";
import type { LevelLook } from "../world3d/look.ts";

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

export interface LevelScene3D {
  readonly type: "level3d";
  readonly environment: string;
  readonly roads: readonly RoadScene[];
  readonly parts: readonly ScenePart[];
  readonly scenery: readonly SceneryBatch[];
  readonly music: string | null;
  /** What this level changes about the environment's look (time of day, ground surface). */
  readonly look?: LevelLook;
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
}

export type Scene3D = LevelScene3D | FrameScene3D;

/** What the 3D adapter draws: a checked frame whose texts have been turned into words. */
export type RenderFrame3D = Omit<FrameScene3D, "texts"> & {
  readonly texts: readonly ResolvedText[];
};

export const SCENE3D_CAPS = {
  objects: 300,
  effects: 64,
  markers: 16,
  roads: 9,
  roadSamples: 6000,
  sceneryInstances: 30000,
  parts: 400,
  /** Far enough to hold any track and its surroundings. */
  world: 5000,
} as const;
