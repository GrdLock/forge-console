/**
 * Scenery: thousands of trees, rocks, lamps and flowers as thin instances. A batch of one model
 * is cut into chunks of the world; each chunk is a copy of the model's mesh carrying its
 * instances, and only the chunks within the fog distance of the camera are enabled, so a
 * 30,000-instance level costs a few dozen draw calls. Package models are merged into one mesh
 * (their moving parts at rest); library glTF models bring their own meshes and materials.
 */
import { Matrix, type Mesh, type Scene } from "./babylon3d.ts";
import { type Materials, makeMesh } from "./build.ts";
import type { LibModel, ModelCache } from "./models.ts";
import type { ModelsFile, SceneryBatch } from "./lib.ts";
import { isEmpty } from "./mesh-data.ts";
import { flattenModel } from "./primitives.ts";
import { chunkScenery } from "./scatter.ts";

interface Chunk {
  readonly meshes: Mesh[];
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly radius: number;
  enabled: boolean;
}

export class Scenery {
  private readonly chunks: Chunk[] = [];
  private readonly bases = new Map<string, Mesh[]>();
  private readonly pending: SceneryBatch[] = [];
  /** Instances drawn after the last update. */
  instances = 0;
  private total = 0;

  constructor(
    private readonly scene: Scene,
    private readonly materials: Materials,
    private readonly models: ModelsFile,
    private readonly cache: ModelCache,
    private readonly cell = 160,
  ) {}

  get chunkCount(): number {
    return this.chunks.length;
  }
  get totalInstances(): number {
    return this.total;
  }

  /** Builds the batches (library models still loading are added when they arrive). */
  build(batches: readonly SceneryBatch[]): void {
    for (const b of batches) {
      if (this.cache.isLibrary(b.model) && !this.cache.ready(b.model)) {
        this.pending.push(b);
        void this.cache.preload(b.model);
        continue;
      }
      this.addBatch(b);
    }
  }

  /** Call when a library model has loaded. */
  retry(): void {
    const waiting = this.pending.splice(0);
    for (const b of waiting) {
      if (this.cache.ready(b.model)) this.addBatch(b);
      else this.pending.push(b);
    }
  }

  private base(model: string): Mesh[] {
    let meshes = this.bases.get(model);
    if (meshes) return meshes;
    meshes = [];
    if (this.cache.isLibrary(model)) {
      const asm = this.cache.get(model);
      if (asm.lib) meshes = this.libMeshes(asm.lib);
    } else {
      const def = this.models[model];
      if (def) {
        const flat = flattenModel(def, undefined, undefined);
        if (!isEmpty(flat.lit))
          meshes.push(makeMesh(this.scene, `scenery-${model}`, flat.lit, this.materials.lit));
        if (!isEmpty(flat.glow))
          meshes.push(
            makeMesh(this.scene, `scenery-${model}-glow`, flat.glow, this.materials.glow),
          );
      }
    }
    for (const m of meshes) m.isVisible = false;
    this.bases.set(model, meshes);
    return meshes;
  }

  /** The meshes of a library model, each carrying its place in the model as `metadata.local`. */
  private libMeshes(lib: LibModel): Mesh[] {
    const copy = lib.container.instantiateModelsToScene((s) => `scenery-${lib.name}:${s}`, false, {
      doNotInstantiate: true,
    });
    const out: Mesh[] = [];
    // the yaw turns the model before it is scaled and shifted, as in the objects' hierarchy:
    // facing, then scale, then shift (shift is already in scaled units)
    const facing = Matrix.RotationY(((lib.entry.yaw ?? 0) * Math.PI) / 180);
    const model = facing
      .multiply(Matrix.Scaling(lib.scale, lib.scale, lib.scale))
      .multiply(Matrix.Translation(lib.shift[0], lib.shift[1], lib.shift[2]));
    for (const node of copy.rootNodes) node.computeWorldMatrix(true);
    for (const root of copy.rootNodes) {
      for (const m of [root, ...root.getChildMeshes()]) {
        const mesh = m as Mesh;
        if (!mesh.geometry || mesh.getTotalVertices() === 0) continue;
        mesh.computeWorldMatrix(true);
        const local = mesh.getWorldMatrix().multiply(model);
        const clone = mesh.clone(`${mesh.name}-base`, null);
        if (!clone) continue;
        // the clone starts out a child of the copy that is thrown away below: free it, and let
        // the instances carry the whole transform
        clone.parent = null;
        clone.position.setAll(0);
        clone.rotationQuaternion = null;
        clone.rotation.setAll(0);
        clone.scaling.setAll(1);
        clone.setEnabled(true);
        clone.metadata = { local };
        out.push(clone);
      }
    }
    for (const n of copy.rootNodes) n.dispose();
    return out;
  }

  private addBatch(batch: SceneryBatch): void {
    const bases = this.base(batch.model);
    if (bases.length === 0) return;
    for (const c of chunkScenery(batch.t, this.cell)) {
      const meshes: Mesh[] = [];
      for (const base of bases) {
        const mesh = base.clone(`${base.name}@${c.cx},${c.cz}`, null) as Mesh;
        // thin-instanced meshes must not share geometry (the engine draws only one of them)
        mesh.makeGeometryUnique();
        mesh.isVisible = true;
        const local = (base.metadata as { local?: Matrix } | null)?.local;
        let buf = c.matrices;
        if (local) {
          buf = new Float32Array(c.matrices.length);
          const inst = new Matrix();
          const out = new Matrix();
          for (let i = 0; i < c.count; i++) {
            Matrix.FromArrayToRef(c.matrices, i * 16, inst);
            local.multiplyToRef(inst, out);
            out.copyToArray(buf, i * 16);
          }
        }
        mesh.freezeWorldMatrix();
        mesh.thinInstanceSetBuffer("matrix", buf, 16, true);
        // the bounds of the instances, not of the one model at the origin: set last, then kept
        mesh.thinInstanceRefreshBoundingInfo(true);
        mesh.doNotSyncBoundingInfo = true;
        meshes.push(mesh);
      }
      const b = c.bounds;
      this.chunks.push({
        meshes,
        cx: (b[0] + b[3]) / 2,
        cy: (b[1] + b[4]) / 2,
        cz: (b[2] + b[5]) / 2,
        radius: Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2 + 25,
        enabled: true,
      });
      this.total += c.count;
    }
  }

  /** Shows the chunks within `distance` of the camera. */
  update(x: number, y: number, z: number, distance: number): void {
    let shown = 0;
    for (const c of this.chunks) {
      const d = Math.hypot(c.cx - x, c.cy - y, c.cz - z) - c.radius;
      const on = d <= distance;
      if (on !== c.enabled) {
        for (const m of c.meshes) m.setEnabled(on);
        c.enabled = on;
      }
      if (on) shown += c.meshes.length;
    }
    this.instances = shown;
  }

  dispose(): void {
    for (const c of this.chunks) for (const m of c.meshes) m.dispose();
    this.chunks.length = 0;
    for (const list of this.bases.values()) for (const m of list) m.dispose();
    this.bases.clear();
    this.pending.length = 0;
    this.total = 0;
  }
}
