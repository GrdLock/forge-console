/**
 * What things look like. Every model in a recipe is an asset reference (`lib:cat`,
 * `gen:abc`); until the low-poly library exists the adapter shows a placeholder: the plain
 * shape for level objects, a capsule with a nose for the player, and a small shape whose
 * colour comes from the asset name for everything else. Kept behind `AssetResolver` so the
 * real library drops in without touching the rest of the adapter.
 */
import { PLAYER_HEIGHT, PLAYER_RADIUS } from "@forge/game-kit";
import { type Mesh, MeshBuilder, type Scene, TransformNode } from "../babylon.ts";
import { hash } from "./convert.ts";
import type { Materials } from "./materials.ts";

/**
 * How big a model should be: a number fits it in a cube that size (its longest side, so a
 * flat pad and a tall hero both come out about that big); a box [x, y, z] makes it as tall
 * as the box and at least as wide and deep, which is what level objects want.
 */
export type ModelSize = number | readonly [number, number, number];

export interface AssetResolver {
  /**
   * A visual for an asset, centred on its feet, sized as `size` says. Return null for an
   * asset you don't have, and the caller shows a placeholder.
   */
  model(asset: string, size: ModelSize, scene: Scene): TransformNode | null;
}

/** Knows no assets: everything shows as a placeholder. */
export const NO_ASSETS: AssetResolver = { model: () => null };

/** The player: a root at the feet that turns to face `yaw`, holding the model. */
export function buildPlayer(
  scene: Scene,
  materials: Materials,
  assets: AssetResolver,
  asset: string,
): { root: TransformNode; model: TransformNode } {
  const root = new TransformNode("player", scene);
  const model =
    assets.model(asset, PLAYER_HEIGHT, scene) ?? playerPlaceholder(scene, materials, asset);
  model.parent = root;
  return { root, model };
}

function playerPlaceholder(scene: Scene, materials: Materials, asset: string): TransformNode {
  const model = new TransformNode("player-model", scene);
  const body = MeshBuilder.CreateCapsule(
    "player-body",
    { height: PLAYER_HEIGHT, radius: PLAYER_RADIUS, tessellation: 12 },
    scene,
  );
  body.position.y = PLAYER_HEIGHT / 2;
  body.material = materials.forAsset(asset);
  body.parent = model;
  const nose = MeshBuilder.CreateBox(
    "player-nose",
    { width: 0.25, height: 0.2, depth: 0.3 },
    scene,
  );
  nose.position.set(0, PLAYER_HEIGHT * 0.7, PLAYER_RADIUS);
  nose.material = materials.get("#222222");
  nose.parent = model;
  return model;
}

/** An entity: a root at its feet, holding a model about `scale` metres across. */
export function buildEntityModel(
  name: string,
  scene: Scene,
  materials: Materials,
  assets: AssetResolver,
  asset: string | undefined,
  scale: number,
): TransformNode {
  const key = asset ?? name;
  const real = asset ? assets.model(asset, scale, scene) : null;
  if (real) return real;
  const model = new TransformNode(`${name}-model`, scene);
  const size = 0.8 * scale;
  const shapes = [
    () => MeshBuilder.CreateSphere(`${name}-shape`, { diameter: size, segments: 8 }, scene),
    () => MeshBuilder.CreateBox(`${name}-shape`, { size }, scene),
    () => MeshBuilder.CreatePolyhedron(`${name}-shape`, { type: 1, size: size / 2 }, scene),
    () =>
      MeshBuilder.CreateCylinder(
        `${name}-shape`,
        { height: size, diameterTop: 0, diameterBottom: size, tessellation: 6 },
        scene,
      ),
  ];
  const mesh: Mesh = shapes[hash(key) % shapes.length]!();
  mesh.position.y = size / 2;
  mesh.material = materials.forAsset(key);
  mesh.parent = model;
  return model;
}
