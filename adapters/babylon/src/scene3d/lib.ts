/**
 * What the 3D scene renderer takes from the game library, in one place. The library's package
 * entry does not export the 3D protocol, the model and environment schemas or the look painter
 * yet, so these come by path; when it does, only this file changes.
 */
export type {
  Effect3DName,
  FrameScene3D,
  InteriorFurnitureKind,
  InteriorScene,
  RoomFrame,
  Sound3D,
  LevelScene3D,
  Marker,
  Object3D,
  ObjectState,
  PartKind,
  RenderFrame3D,
  RoadScene,
  SceneBlock,
  SceneEffect3D,
  SceneGround,
  ScenePart,
  SceneryBatch,
} from "../../../../game-lib/src/scene/protocol3d.ts";
import {
  OBJECT_STATES,
  PART_KINDS,
  type ObjectState,
  type PartKind,
} from "../../../../game-lib/src/scene/protocol3d.ts";
export { ROAD_FLAGS, ROAD_STEP } from "../../../../game-lib/src/scene/protocol3d.ts";

/** The library's object states and part kinds by name (`STATE.drift`), so no word is typed twice. */
export const STATE = Object.fromEntries(OBJECT_STATES.map((n) => [n, n])) as {
  readonly [K in ObjectState]: K;
};
export const PART = Object.fromEntries(PART_KINDS.map((n) => [n, n])) as {
  readonly [K in PartKind]: K;
};
export type {
  GltfModel,
  Model,
  ModelPart,
  ModelsFile,
  PackageModelsFile,
  Role,
} from "../../../../game-lib/src/models/schema.ts";
export { primitiveModels } from "../../../../game-lib/src/models/schema.ts";
export { MOODS, applyMood } from "../../../../game-lib/src/world3d/mood.ts";
export type { Environment, EnvironmentsFile } from "../../../../game-lib/src/world3d/schema.ts";
export { EDGES, SURFACES } from "../../../../game-lib/src/world3d/schema.ts";
export type { Look, LooksFile } from "../../../../game-lib/src/looks/schema.ts";
export { type PaintContext, paintLook } from "../../../../game-lib/src/looks/paint.ts";
export type { SceneRenderer3D } from "@forge/game-lib/host";
export {
  type Brush,
  type LevelLook,
  type ResolvedKinds,
  type RoadSurfaceName,
  type SurfaceKind,
  type Sun,
  type WorldLook,
  LOOK_DEFAULTS,
  SURFACE_KINDS,
  defaultLights,
  darkness,
  resolveKinds,
  sunAt,
} from "../../../../game-lib/src/world3d/look.ts";
export {
  CameraGuard,
  type Ball,
  obstaclesFor,
} from "../../../../game-lib/src/racing/camera-clear.ts";
