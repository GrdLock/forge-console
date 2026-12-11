/**
 * Models from the built-in library. `loadModelLibrary` loads one glTF container per `lib:`
 * name a recipe uses (before the game starts, because `AssetResolver.model` must answer at
 * once); the resolver then makes a copy for each thing, sized as asked (see ModelSize), feet
 * on the ground, facing +Z, with its animations renamed to the kit's names.
 */
import { type ExpandedRecipe, libraryRefs } from "@forge/game-kit";
import {
  type AnimationGroup,
  type AssetContainer,
  LoadAssetContainerAsync,
  type Scene,
  TransformNode,
  Vector3,
} from "../babylon.ts";
import type { AssetResolver, ModelSize } from "../world/actors.ts";
import { DEG } from "../world/convert.ts";
import { type LibraryManifest, type ModelEntry, fileUrl, libraryName } from "./manifest.ts";

/**
 * Scale for a model whose (unscaled, unturned) extent is `extent`. A number: longest side =
 * size. A box: as tall as the box; turned a quarter if that lines its long side up with the
 * box's; then stretched along x or z where it would come out narrower than the box (a door
 * fills its doorway, a palm's crown may overhang its trunk).
 */
export function fitScale(
  extent: readonly [number, number, number],
  size: ModelSize,
): { scale: [number, number, number]; turn: boolean } {
  const safe = (v: number): number => Math.max(v, 1e-4);
  if (typeof size === "number") {
    const s = size / safe(Math.max(...extent));
    return { scale: [s, s, s], turn: false };
  }
  const [bx, by, bz] = size;
  const turn =
    bz > bx !== extent[2] > extent[0] &&
    Math.abs(bz - bx) > 1e-3 &&
    Math.abs(extent[2] - extent[0]) > 1e-3;
  const w = turn ? extent[2] : extent[0];
  const d = turn ? extent[0] : extent[2];
  const s = by / safe(extent[1]);
  // Scaling applies before the turn, so a stretch along the box's x is on the model's z.
  const along = [Math.max(s, bx / safe(w)), s, Math.max(s, bz / safe(d))] as const;
  return { scale: turn ? [along[2], along[1], along[0]] : [...along], turn };
}

interface Loaded {
  readonly entry: ModelEntry;
  readonly container: AssetContainer;
}

export interface ModelLibrary extends AssetResolver {
  /** Names that failed to load (shown as placeholders), with the reason. */
  readonly failed: ReadonlyMap<string, string>;
  dispose(): void;
}

/** The animations a library model brought, named with the kit's names. */
export function animationsOf(model: TransformNode): readonly AnimationGroup[] {
  const meta = model.metadata as { forgeAnimations?: AnimationGroup[] } | null;
  return meta?.forgeAnimations ?? [];
}

export interface LoadOptions {
  readonly baseUrl: string;
  readonly manifest: LibraryManifest;
}

/** Load the models a recipe uses into `scene`. Missing or broken files become placeholders. */
export async function loadModelLibrary(
  scene: Scene,
  recipe: ExpandedRecipe | unknown,
  options: LoadOptions,
): Promise<ModelLibrary> {
  const loaded = new Map<string, Loaded>();
  const failed = new Map<string, string>();
  const names = libraryRefs(recipe)
    .map((ref) => libraryName(ref)!)
    .filter((name) => options.manifest.models[name]);
  await Promise.all(
    names.map(async (name) => {
      const entry = options.manifest.models[name]!;
      try {
        const container = await LoadAssetContainerAsync(
          fileUrl(options.baseUrl, entry.file),
          scene,
        );
        loaded.set(name, { entry, container });
      } catch (e) {
        failed.set(name, e instanceof Error ? e.message : String(e));
      }
    }),
  );
  return modelLibraryFrom(loaded, failed);
}

let copies = 0;

export function modelLibraryFrom(
  loaded: ReadonlyMap<string, Loaded>,
  failed: ReadonlyMap<string, string> = new Map(),
): ModelLibrary {
  return {
    failed,
    model(asset, size, scene) {
      const name = libraryName(asset);
      const item = name ? loaded.get(name) : undefined;
      if (!item) return null;
      const n = ++copies;
      const copy = item.container.instantiateModelsToScene((s) => `${name}#${n}:${s}`, false);
      for (const g of copy.animationGroups) g.stop();

      const model = new TransformNode(`${name}-model`, scene);
      // model (the thing's root) → holder (size and placement) → facing (turn to +Z) → file.
      const holder = new TransformNode(`${name}-holder`, scene);
      holder.parent = model;
      const facing = new TransformNode(`${name}-facing`, scene);
      facing.parent = holder;
      facing.rotation.y = (item.entry.yaw ?? 0) * DEG;
      for (const node of copy.rootNodes) node.parent = facing;

      // Fit to the size asked for, feet at the origin.
      holder.computeWorldMatrix(true);
      const { min, max } = holder.getHierarchyBoundingVectors(true);
      const fit = fitScale([max.x - min.x, max.y - min.y, max.z - min.z], size);
      if (fit.turn) holder.rotation.y += Math.PI / 2;
      holder.scaling = new Vector3(...fit.scale);
      // The turn swaps the model's x and z before scaling, so centre on the turned box.
      const cx = (min.x + max.x) / 2;
      const cz = (min.z + max.z) / 2;
      const [sx, sy, sz] = fit.scale;
      holder.position = fit.turn
        ? new Vector3(-cz * sz, -min.y * sy, cx * sx)
        : new Vector3(-cx * sx, -min.y * sy, -cz * sz);

      // Rename the clips the manifest maps to the kit's animation names.
      const byClip = new Map(item.container.animationGroups.map((g, i) => [g.name, i]));
      const animations: AnimationGroup[] = [];
      for (const [kitName, clip] of Object.entries(item.entry.animations ?? {})) {
        const i = byClip.get(clip);
        const group = i === undefined ? undefined : copy.animationGroups[i];
        if (group) {
          group.name = kitName;
          animations.push(group);
        }
      }
      model.metadata = { forgeAnimations: animations, forgeLibrary: name };
      return model;
    },
    dispose() {
      for (const item of loaded.values()) item.container.dispose();
    },
  };
}
