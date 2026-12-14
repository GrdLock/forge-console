/**
 * One level's world: the ground, the road meshes, the water, the track parts that are models,
 * the scenery, and the lookups (where the road is, how high the ground is) the rest of the
 * renderer needs. Built when a level scene arrives and thrown away when the next one does.
 */
import {
  type Mesh,
  type Scene,
  type StandardMaterial,
  type TransformNode,
  Quaternion,
} from "./babylon3d.ts";
import { type Materials, freezeStatic, makeLitMesh, makeMesh } from "./build.ts";
import { type Environment, type LevelScene3D, type ModelsFile, resolveKinds } from "./lib.ts";
import { type Instance, type ModelCache, instantiate } from "./models.ts";
import { type MeshData, addFacet, emptyMesh, isEmpty, setAllKinds } from "./mesh-data.ts";
import { kindId } from "./texture-paint.ts";
import { RoadIndex } from "./road-index.ts";
import { buildRoadMeshes, frameAtS } from "./road-geometry.ts";
import type { LookRig } from "./lighting.ts";
import { Scenery } from "./scenery.ts";
import { snapScenery } from "./scatter.ts";
import { type Terrain, buildTerrain } from "./terrain.ts";
import { basisQuat, hexRgb } from "./vec.ts";

export interface WorldStats {
  readonly roadSamples: number;
  readonly sceneryInstances: number;
  readonly sceneryChunks: number;
  readonly vertices: number;
  readonly triangles: number;
  readonly buildMs: number;
}

export class World {
  readonly terrain: Terrain;
  readonly index: RoadIndex;
  readonly scenery: Scenery;
  readonly stats: WorldStats;
  private readonly meshes: Mesh[] = [];
  private readonly extras: { dispose(): void }[] = [];
  private readonly parts: { inst: Instance; model: string }[] = [];

  constructor(
    private readonly scene: Scene,
    private readonly materials: Materials,
    private readonly cache: ModelCache,
    models: ModelsFile,
    readonly env: Environment,
    readonly level: LevelScene3D,
    private readonly rig: LookRig | null = null,
  ) {
    const t0 = performance.now();
    this.terrain = buildTerrain(level.roads, env);
    const ground = this.terrain;
    this.index = new RoadIndex(level.roads);
    const keep = (m: Mesh): Mesh => {
      freezeStatic(m);
      this.meshes.push(m);
      return m;
    };
    const kinds = resolveKinds(env, level.look);
    setAllKinds(this.terrain.mesh, kindId(kinds.ground));
    // an interior (session 13c) has its own floors: no ground under them
    if (!level.interior)
      rig?.receive(keep(makeLitMesh(scene, "ground", this.terrain.mesh, materials)));
    let vertices = this.terrain.mesh.positions.length / 3;
    let triangles = this.terrain.mesh.indices.length / 3;

    const roads = buildRoadMeshes(
      level.roads,
      level.parts,
      env,
      {
        heightAt: ground.heightAt,
        colorAt: ground.colorAt,
        shoulder: ground.cell * 1.5,
      },
      level.look,
    );
    const add = (name: string, data: MeshData, mat: Mesh["material"]): void => {
      if (isEmpty(data)) return;
      vertices += data.positions.length / 3;
      triangles += data.indices.length / 3;
      const m = keep(makeMesh(scene, name, data, mat as never));
      // boost pads and marks bloom; a whole glowing floor (road-glow) would only wash out
      if (name === "road-decal-glow") rig?.addGlow(m);
      else if (name === "road-decal") rig?.receive(m);
    };
    if (!isEmpty(roads.lit)) {
      vertices += roads.lit.positions.length / 3;
      triangles += roads.lit.indices.length / 3;
      rig?.receive(keep(makeLitMesh(scene, "road", roads.lit, materials)));
    }
    add("road-glow", roads.glow, materials.glow);
    add("road-decal", roads.decal, materials.decal);
    add("road-decal-glow", roads.decalGlow, materials.decalGlow);

    if (this.terrain.waterY !== null && env.water) {
      const t = this.terrain;
      const water = emptyMesh();
      const y = this.terrain.waterY;
      const c = hexRgb(env.water.color);
      addFacet(
        water,
        [
          [t.minX, y, t.minZ],
          [t.minX, y, t.maxZ],
          [t.maxX, y, t.maxZ],
          [t.maxX, y, t.minZ],
        ],
        c,
        [0, 1, 0],
      );
      // the water takes the "water" surface (ripples that scroll with the world), tinted by its colour
      setAllKinds(water, kindId("water"));
      const mesh = makeLitMesh(scene, "water", water, materials);
      const surface = (mesh.material as StandardMaterial).clone("water-mat");
      surface.alpha = env.water.alpha;
      mesh.material = surface;
      this.extras.push(surface);
      freezeStatic(mesh);
      this.meshes.push(mesh);
    }

    // track parts that name a model (an arch, a sign, a grandstand) stand where the part is
    this.placeParts(level);

    this.scenery = new Scenery(scene, materials, models, cache, rig);
    const index = this.index;
    const onRoad = (x: number, y: number, z: number): boolean => {
      const hit = index.nearest(x, y, z, 12);
      return hit !== null && Math.abs(hit.lat) <= hit.half + 0.5 && Math.abs(hit.height) < 1.5;
    };
    this.scenery.build(
      level.scenery.map((b) => ({ model: b.model, t: snapScenery(b.t, ground.heightAt, onRoad) })),
    );
    if (!level.interior) rig?.setFixtures(this.scenery.fixtures);
    this.stats = {
      roadSamples: level.roads.reduce((a, r) => a + r.n, 0),
      sceneryInstances: this.scenery.totalInstances,
      sceneryChunks: this.scenery.chunkCount,
      vertices,
      triangles,
      buildMs: performance.now() - t0,
    };
  }

  private placeParts(level: LevelScene3D): void {
    this.disposeParts();
    for (const part of level.parts) {
      const road = level.roads[part.road];
      if (!part.model || !road) continue;
      const f = frameAtS(road, part.s);
      const asm = this.cache.get(part.model);
      const inst = instantiate(this.scene, asm, null);
      const p = f.pos;
      inst.root.position.set(
        p[0] + f.side[0] * part.lat,
        p[1] + f.side[1] * part.lat,
        p[2] + f.side[2] * part.lat,
      );
      const q = basisQuat(f.fwd, f.up);
      inst.root.rotationQuaternion = new Quaternion(q[0], q[1], q[2], q[3]);
      this.parts.push({ inst, model: part.model });
    }
  }

  private disposeParts(): void {
    for (const p of this.parts) p.inst.dispose();
    this.parts.length = 0;
  }

  /** A library model finished loading: parts that were stand-ins are made properly. */
  refreshModels(): void {
    if (this.parts.some((p) => p.inst.asm.pending)) this.placeParts(this.level);
    this.scenery.retry();
  }

  dispose(): void {
    this.disposeParts();
    this.scenery.dispose();
    for (const m of this.meshes) m.dispose();
    this.meshes.length = 0;
    for (const e of this.extras) e.dispose();
    this.extras.length = 0;
  }
}

export type { TransformNode };
