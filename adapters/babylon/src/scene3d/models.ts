/**
 * Models as Babylon nodes. A model from `models.json` becomes a few cached source meshes (its
 * still parts merged into one lit and one glowing mesh, each moving part its own small mesh
 * around its own centre), and every object that uses it is a cheap tree of instances of those
 * meshes: a root, a node per moving part that the roles animate, and a node per mount where
 * other models (wheels, a racer, a flag) are attached. Library glTF models (`lib:name`) load
 * once and are instanced the same way; until one has loaded it shows as a plain box.
 */
import { type LibraryManifest, type ModelEntry, fileUrl } from "../library/manifest.ts";
import {
  type AbstractMesh,
  type AnimationGroup,
  type AssetContainer,
  Color3,
  LoadAssetContainerAsync,
  type Material,
  Matrix,
  Mesh,
  type PBRMaterial,
  Quaternion,
  type Scene,
  TransformNode,
  VertexData,
} from "./babylon3d.ts";
import { type Materials, makeLitMesh, makeMesh } from "./build.ts";
import type { GltfModel, Model, PackageModelsFile } from "./lib.ts";
import { isEmpty } from "./mesh-data.ts";
import { type ModelBuild, type MovingPart, buildModel } from "./primitives.ts";

export const MOUNT_NAMES = [
  "wheelFL",
  "wheelFR",
  "wheelRL",
  "wheelRR",
  "seat",
  "flag",
  "hat",
] as const;
export type MountName = (typeof MOUNT_NAMES)[number];

const MOUNTS_OF_KIND: Record<string, readonly MountName[]> = {
  wheel: ["wheelFL", "wheelFR", "wheelRL", "wheelRR"],
  seat: ["seat"],
  flag: ["flag"],
  hat: ["hat"],
};
export const mountsForKind = (kind: string | undefined): readonly MountName[] =>
  (kind ? MOUNTS_OF_KIND[kind] : undefined) ?? [];

export interface LibrarySource {
  readonly baseUrl: string;
  readonly manifest: LibraryManifest;
}

/** One model, built once: the source meshes every instance copies. */
export interface Assembly {
  readonly id: string;
  /** Half-width, height and half-length. */
  readonly size: readonly [number, number, number];
  /** Radius of the blob shadow (0: none). */
  readonly shadow: number;
  /** The kind of mount this model goes on, when it is a part of another model. */
  readonly mountKind: string | undefined;
  readonly mounts: Readonly<Partial<Record<MountName, readonly [number, number, number]>>>;
  readonly lit: Mesh | null;
  readonly glow: Mesh | null;
  readonly movers: readonly { readonly part: MovingPart; readonly mesh: Mesh }[];
  /** The file model's own `tint` and `tint2` materials in these colours. */
  readonly tinted?: ReadonlyMap<string, Material>;
  /** A library glTF model (loaded), instead of the meshes above. */
  readonly lib: LibModel | null;
  /** True while a library model is still loading and this is a stand-in. */
  readonly pending: boolean;
}

export interface LibModel {
  readonly name: string;
  readonly container: AssetContainer;
  readonly entry: ModelEntry;
  /** Scale, and the shift that puts the model's feet at the origin and its middle on it. */
  readonly scale: number;
  readonly shift: readonly [number, number, number];
  readonly clips: Readonly<Record<string, string>>;
  /** A package model made in place: still copies are instances, and it takes the player's colour. */
  readonly placed?: boolean;
}

export interface Mover {
  readonly node: TransformNode;
  readonly part: MovingPart;
  angle: number;
}

export interface Instance {
  readonly root: TransformNode;
  readonly movers: Mover[];
  readonly mounts: Map<MountName, TransformNode>;
  readonly asm: Assembly;
  clips: Map<string, AnimationGroup> | null;
  playing: string;
  dispose(): void;
}

/** How big a library model is when drawn: a size of one of its sides, in metres. */
export interface LibSize {
  readonly axis: "x" | "y" | "z" | "max";
  readonly metres: number;
}

/** Library models come in whatever size their artists chose; these set them to the game's scale. */
export const LIB_SIZES: Readonly<Record<string, LibSize>> = {
  kart: { axis: "z", metres: 2.6 },
  "kart-red": { axis: "z", metres: 2.6 },
  "pine-tree": { axis: "y", metres: 7 },
  "palm-tree": { axis: "y", metres: 7 },
  flag: { axis: "y", metres: 4 },
  "start-arch": { axis: "x", metres: 15.5 },
  "boost-pad": { axis: "x", metres: 5.5 },
  "wooden-gate": { axis: "x", metres: 7 },
  "thorn-bush": { axis: "max", metres: 1.6 },
  hero: { axis: "y", metres: 1.7 },
  explorer: { axis: "y", metres: 1.8 },
  cat: { axis: "y", metres: 1.2 },
  slime: { axis: "y", metres: 1.1 },
  crab: { axis: "max", metres: 1.3 },
  beetle: { axis: "max", metres: 1.3 },
};
/** Anything not listed (pickups and the like). */
export const LIB_DEFAULT: LibSize = { axis: "max", metres: 1 };

export const libScale = (name: string, extent: readonly [number, number, number]): number => {
  const size = LIB_SIZES[name] ?? LIB_DEFAULT;
  const e =
    size.axis === "x"
      ? extent[0]
      : size.axis === "y"
        ? extent[1]
        : size.axis === "z"
          ? extent[2]
          : Math.max(...extent);
  return e > 1e-6 ? size.metres / e : 1;
};

const BOX_MODEL: Model = {
  size: [0.5, 1, 0.5],
  parts: [{ s: "box", p: [0, 0.5, 0], size: [1, 1, 1], c: "#9a9aa8" }],
};

export class ModelCache {
  private readonly built = new Map<string, Assembly>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly loaded = new Map<string, LibModel | null>();
  /** Bumped whenever a library model finishes loading: objects built from stand-ins rebuild. */
  version = 0;

  constructor(
    private readonly scene: Scene,
    private readonly materials: Materials,
    private readonly models: PackageModelsFile,
    private readonly library: LibrarySource | null,
    private readonly onLoaded: () => void = () => {},
    /** Called with every glowing source mesh built (the look rig blooms them). */
    private readonly onGlow: (mesh: Mesh) => void = () => {},
    /** The bundle's assets (base64): a package's own glTF models load from these bytes. */
    private readonly assets: Readonly<Record<string, string>> = {},
  ) {}

  /** The package's glTF model of this id, if it is one. */
  private gltf(id: string): GltfModel | undefined {
    const m = this.models[id];
    return m && "gltf" in m ? m : undefined;
  }

  /** True for a model loaded from a file: a library one (`lib:`) or the package's own glTF. */
  isLibrary(id: string): boolean {
    return id.startsWith("lib:") || this.gltf(id) !== undefined;
  }

  /** The key a file model is loaded under: a library name, or `#` and the package's id. */
  private fileKey(id: string): string {
    return id.startsWith("lib:") ? id.slice(4) : `#${id}`;
  }

  /** Starts loading a file model (a no-op for any other id, or if it is loading already). */
  preload(id: string): Promise<void> {
    if (!this.isLibrary(id)) return Promise.resolve();
    const own = this.gltf(id);
    if (!own && !this.library) return Promise.resolve();
    const key = this.fileKey(id);
    let p = this.loading.get(key);
    if (!p) {
      p = (own ? this.loadPackage(id, own) : this.loadLibrary(key)).then((lib) => {
        this.loaded.set(key, lib);
        this.version++;
        this.onLoaded();
      });
      this.loading.set(key, p);
    }
    return p;
  }

  /** True when `id` can be drawn properly now (a primitive model, or a loaded file one). */
  ready(id: string): boolean {
    return !this.isLibrary(id) || this.loaded.has(this.fileKey(id));
  }

  /** Package models that failed to load (they show as a box): faults for the page. */
  readonly failures: string[] = [];

  get(id: string, tint?: string, tint2?: string): Assembly {
    const lib = this.isLibrary(id);
    const loaded = lib ? this.loaded.get(this.fileKey(id)) : undefined;
    const pending = lib && loaded === undefined;
    if (pending) void this.preload(id);
    const colours = `${id}|${tint ?? ""}|${tint2 ?? ""}`;
    const key = lib && !loaded ? `${id}#pending` : lib && !loaded?.placed ? id : colours;
    let asm = this.built.get(key);
    if (!asm) {
      asm =
        lib && loaded
          ? this.libAssembly(id, loaded, tint, tint2)
          : this.procAssembly(id, tint, tint2, pending);
      this.built.set(key, asm);
    }
    return asm;
  }

  private procAssembly(
    id: string,
    tint: string | undefined,
    tint2: string | undefined,
    pending: boolean,
  ): Assembly {
    const found = this.models[id];
    const model: Model = found && !("gltf" in found) ? found : BOX_MODEL;
    const build: ModelBuild = buildModel(model, tint, tint2);
    const lit = isEmpty(build.lit)
      ? null
      : makeLitMesh(this.scene, `${id}-lit`, build.lit, this.materials, "model");
    const glow = isEmpty(build.glow)
      ? null
      : makeMesh(this.scene, `${id}-glow`, build.glow, this.materials.glow);
    for (const m of [lit, glow]) if (m) m.isVisible = false;
    if (glow) this.onGlow(glow);
    const movers = build.moving.map((part) => {
      const mesh = part.glow
        ? makeMesh(this.scene, `${id}-${part.role}`, part.mesh, this.materials.glow)
        : makeLitMesh(this.scene, `${id}-${part.role}`, part.mesh, this.materials, "model");
      mesh.isVisible = false;
      if (part.glow) this.onGlow(mesh);
      return { part, mesh };
    });
    return {
      id,
      size: model.size,
      shadow: model.shadow ?? Math.max(model.size[0], model.size[2]) * 0.95,
      mountKind: model.mount,
      mounts: model.mounts ?? {},
      lit,
      glow,
      movers,
      lib: null,
      pending,
    };
  }

  private libAssembly(id: string, lib: LibModel, tint?: string, tint2?: string): Assembly {
    const own = this.gltf(id);
    const tinted = new Map<string, Material>();
    if (lib.placed)
      for (const [name, colour] of [
        ["tint", tint ?? own?.tint],
        ["tint2", tint2 ?? own?.tint2],
      ] as const) {
        const plain = colour && lib.container.materials.find((m) => m.name === name);
        const made = plain && plain.clone(`${id}-${name}-${colour}`);
        if (!made) continue;
        (made as PBRMaterial).albedoColor = Color3.FromHexString(colour).toLinearSpace();
        tinted.set(name, made);
      }
    return {
      tinted,
      id,
      size: own?.size ?? [1, 1, 1],
      shadow: own ? (own.shadow ?? Math.max(own.size[0], own.size[2]) * 0.95) : 0,
      mountKind: own?.mount,
      mounts: own?.mounts ?? {},
      lit: null,
      glow: null,
      movers: [],
      lib,
      pending: false,
    };
  }

  private async loadLibrary(name: string): Promise<LibModel | null> {
    const entry = this.library?.manifest.models[name];
    if (!this.library || !entry) return null;
    try {
      const container = await LoadAssetContainerAsync(
        fileUrl(this.library.baseUrl, entry.file),
        this.scene,
      );
      // measure one copy: its box decides the scale and the shift that stands it on the origin
      const probe = container.instantiateModelsToScene((s) => `probe:${name}:${s}`, false);
      const holder = new TransformNode(`probe-${name}`, this.scene);
      const facing = new TransformNode(`probe-${name}-facing`, this.scene);
      facing.parent = holder;
      facing.rotation.y = ((entry.yaw ?? 0) * Math.PI) / 180;
      for (const n of probe.rootNodes) n.parent = facing;
      holder.computeWorldMatrix(true);
      const { min, max } = holder.getHierarchyBoundingVectors(true);
      for (const g of probe.animationGroups) g.dispose();
      holder.dispose(false, false);
      for (const n of probe.rootNodes) n.dispose();
      const extent: [number, number, number] = [max.x - min.x, max.y - min.y, max.z - min.z];
      const scale = libScale(name, extent);
      return {
        name,
        container,
        entry,
        scale,
        shift: [(-(min.x + max.x) / 2) * scale, -min.y * scale, (-(min.z + max.z) / 2) * scale],
        clips: entry.animations ?? {},
      };
    } catch {
      return null;
    }
  }

  /**
   * A package's own model, from the bundle's bytes (checked by the package check): nothing is
   * fetched, so the page's CSP is unchanged. It stands on the origin, centred, at its own size
   * times `scale`, turned by `turn`.
   */
  private async loadPackage(id: string, own: GltfModel): Promise<LibModel | null> {
    const b64 = this.assets[own.gltf];
    if (b64 === undefined) {
      this.failures.push(`model ${id} has no file`);
      return null;
    }
    try {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const container = await LoadAssetContainerAsync(bytes, this.scene, {
        pluginExtension: ".glb",
      });
      mergeRigidParts(container);
      const entry: ModelEntry = {
        file: "",
        source: "package",
        ...(own.turn !== undefined ? { yaw: own.turn } : {}),
        ...(own.animations ? { animations: own.animations } : {}),
      };
      const probe = container.instantiateModelsToScene((s) => `probe:${id}:${s}`, false);
      const holder = new TransformNode(`probe-${id}`, this.scene);
      const facing = new TransformNode(`probe-${id}-facing`, this.scene);
      facing.parent = holder;
      facing.rotation.y = ((own.turn ?? 0) * Math.PI) / 180;
      for (const n of probe.rootNodes) n.parent = facing;
      holder.computeWorldMatrix(true);
      const { min, max } = holder.getHierarchyBoundingVectors(true);
      for (const g of probe.animationGroups) g.dispose();
      holder.dispose(false, false);
      for (const n of probe.rootNodes) n.dispose();
      const scale = own.scale ?? 1;
      return {
        name: id,
        container,
        entry,
        scale,
        shift: own.placed
          ? [0, 0, 0]
          : [(-(min.x + max.x) / 2) * scale, -min.y * scale, (-(min.z + max.z) / 2) * scale],
        clips: own.animations ?? {},
        ...(own.placed ? { placed: true } : {}),
      };
    } catch (e) {
      this.failures.push(
        `model ${id} could not be loaded (${e instanceof Error ? e.message : "?"})`,
      );
      return null;
    }
  }

  dispose(): void {
    for (const a of this.built.values()) {
      a.lit?.dispose();
      a.glow?.dispose();
      for (const m of a.movers) m.mesh.dispose();
      for (const m of a.tinted?.values() ?? []) m.dispose();
    }
    this.built.clear();
    for (const l of this.loaded.values()) l?.container.dispose();
    this.loaded.clear();
  }
}

/**
 * Joins a loaded model's parts that hang from the same node and share a material into one mesh
 * (a jointed figure is often dozens of small parts on a dozen joints): every copy of the model
 * then has far fewer meshes for the engine to cull, sort and draw each frame. Nothing an
 * animation moves, a skinned or morphing part or a part with children of its own is touched,
 * and a part missing a vertex attribute the others have gets a neutral one (no change to it).
 */
export function mergeRigidParts(container: AssetContainer): number {
  const animated = new Set<unknown>();
  for (const g of container.animationGroups)
    for (const t of g.targetedAnimations) animated.add(t.target);
  const groups = new Map<string, Mesh[]>();
  for (const m of container.meshes) {
    if (!(m instanceof Mesh) || !m.parent || !m.material || animated.has(m)) continue;
    if (m.skeleton || m.morphTargetManager || m.getChildren().length > 0) continue;
    if (m.getTotalVertices() === 0 || m.geometry === null) continue;
    const key = `${m.parent.uniqueId}|${m.material.uniqueId}|${m.isVisible}`;
    const list = groups.get(key);
    if (list) list.push(m);
    else groups.set(key, [m]);
  }
  let removed = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    try {
      const parts = list.map((m) => {
        const vd = VertexData.ExtractFromMesh(m, true, true);
        const q = m.rotationQuaternion ?? Quaternion.FromEulerVector(m.rotation);
        vd.transform(Matrix.Compose(m.scaling, q, m.position));
        return vd;
      });
      const [first, ...rest] = parts;
      first!.merge(rest, true, false, false, true);
      const keep = list[0]!;
      keep.position.setAll(0);
      keep.scaling.setAll(1);
      keep.rotation.setAll(0);
      keep.rotationQuaternion = null;
      first!.applyToMesh(keep, false);
      for (const m of list.slice(1)) {
        const at = container.meshes.indexOf(m);
        if (at >= 0) container.meshes.splice(at, 1);
        m.dispose(false, false);
        removed++;
      }
    } catch {
      // parts that can't be joined: keep them as they were
    }
  }
  return removed;
}

let serial = 0;

/** A tree of instances of an assembly, ready to be placed under a node and animated. */
export function instantiate(scene: Scene, asm: Assembly, parent: TransformNode | null): Instance {
  const root = new TransformNode(`${asm.id}#${++serial}`, scene);
  if (parent) root.parent = parent;
  const movers: Mover[] = [];
  const mounts = new Map<MountName, TransformNode>();
  let clips: Map<string, AnimationGroup> | null = null;
  const disposers: (() => void)[] = [];
  const attach = (src: Mesh, at: TransformNode): void => {
    const inst = src.createInstance(`${asm.id}-i`);
    inst.parent = at;
    inst.isPickable = false;
    inst.doNotSyncBoundingInfo = false;
  };

  if (asm.lib) {
    const lib = asm.lib;
    const holder = new TransformNode(`${lib.name}-holder`, scene);
    holder.parent = root;
    holder.scaling.setAll(lib.scale);
    holder.position.set(lib.shift[0], lib.shift[1], lib.shift[2]);
    const facing = new TransformNode(`${lib.name}-facing`, scene);
    facing.parent = holder;
    facing.rotation.y = ((lib.entry.yaw ?? 0) * Math.PI) / 180;
    // a still model in one colour is drawn as instances: a wood of them costs one tree
    const still = lib.placed && !asm.tinted?.size && lib.container.skeletons.length === 0;
    const copy = lib.container.instantiateModelsToScene(
      (s) => `${lib.name}#${serial}:${s}`,
      false,
      still ? { doNotInstantiate: false } : {},
    );
    for (const n of copy.rootNodes) n.parent = facing;
    if (asm.tinted?.size)
      for (const m of facing.getChildMeshes()) {
        const own = m.material && asm.tinted.get(m.material.name);
        if (own) m.material = own;
      }
    for (const m of facing.getChildMeshes()) (m as AbstractMesh).isPickable = false;
    clips = new Map();
    const byClip = new Map(lib.container.animationGroups.map((g, i) => [g.name, i]));
    for (const [kitName, clip] of Object.entries(lib.clips)) {
      const i = byClip.get(clip);
      const g = i === undefined ? undefined : copy.animationGroups[i];
      if (g) {
        g.stop();
        clips.set(kitName, g);
      }
    }
    for (const g of copy.animationGroups) if (![...clips.values()].includes(g)) g.stop();
    disposers.push(() => {
      for (const g of copy.animationGroups) g.dispose();
      for (const n of copy.rootNodes) n.dispose();
      for (const s of copy.skeletons) s.dispose();
    });
  } else {
    if (asm.lit) attach(asm.lit, root);
    if (asm.glow) attach(asm.glow, root);
    for (const m of asm.movers) {
      const node = new TransformNode(`${asm.id}-${m.part.role}`, scene);
      node.parent = root;
      node.position.set(m.part.centre[0], m.part.centre[1], m.part.centre[2]);
      attach(m.mesh, node);
      movers.push({ node, part: m.part, angle: 0 });
    }
  }
  for (const name of MOUNT_NAMES) {
    const p = asm.mounts[name];
    if (!p) continue;
    const node = new TransformNode(`${asm.id}-${name}`, scene);
    node.parent = root;
    node.position.set(p[0], p[1], p[2]);
    mounts.set(name, node);
  }
  return {
    root,
    movers,
    mounts,
    asm,
    clips,
    playing: "",
    dispose() {
      for (const d of disposers) d();
      root.dispose(false, false);
    },
  };
}

/** What the roles do, for a moving part at time `t` (seconds), moving `speed` m/s, steering `steer`. */
export function updateMover(
  m: Mover,
  t: number,
  dt: number,
  speed: number,
  steer: number,
  lively: number,
): void {
  const { part, node } = m;
  const rate = part.rate;
  switch (part.role) {
    case "wheel":
      m.angle += (speed / part.radius) * rate * dt;
      node.rotation.x = m.angle;
      break;
    case "steer":
      node.rotation.y = steer * (part.amp ?? 0.45);
      break;
    case "spin":
      node.rotation.y = t * rate * 2;
      break;
    case "bob":
      node.position.y = part.centre[1] + Math.sin(t * rate * 3) * (part.amp ?? 0.2);
      break;
    case "wiggle":
      node.rotation.y = Math.sin(t * rate * 7) * (part.amp ?? 0.2) * lively;
      break;
    case "sway":
      node.rotation.z = Math.sin(t * rate * 2.2) * (part.amp ?? 0.2);
      break;
    case "pulse": {
      const k = 1 + Math.sin(t * rate * 4) * (part.amp ?? 0.2);
      node.scaling.set(k, k, k);
      break;
    }
  }
}
