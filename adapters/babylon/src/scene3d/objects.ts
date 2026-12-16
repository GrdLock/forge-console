/**
 * The moving things of a frame: racers, boxes, acorns, hazards. Each object id keeps a view (a
 * root node with the model's instances under it) that is moved, turned and animated every frame;
 * a view that is not in a frame goes back to a pool for the next object of the same kind, so a
 * race of eight karts and a few hundred boxes allocates nothing after the first frames.
 */
import { type AbstractMesh, type Quaternion, type Scene, TransformNode } from "./babylon3d.ts";
import { type Object3D, STATE } from "./lib.ts";
import {
  type Assembly,
  type Instance,
  MOUNT_NAMES,
  type ModelCache,
  type MountName,
  instantiate,
  mountsForKind,
  updateMover,
} from "./models.ts";
import { basisQuat } from "./vec.ts";

interface Attached {
  readonly inst: Instance;
}

interface View {
  key: string;
  version: number;
  readonly root: TransformNode;
  readonly body: TransformNode;
  readonly base: Instance;
  readonly attached: Attached[];
  readonly q: [number, number, number, number];
  stamp: number;
  scale: number;
  /** Footprint radius of the blob shadow and where it is (for the shadow layer). */
  shadow: number;
  lastEnabled: boolean;
  /** Every mesh of the view, for the sun's shadow (found once, after it is built). */
  meshes: AbstractMesh[];
}

export interface ShadowSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ux: number;
  readonly uy: number;
  readonly uz: number;
  readonly radius: number;
}

const keyOf = (o: Object3D): string =>
  `${o.model}|${o.parts?.join(",") ?? ""}|${o.tint ?? ""}|${o.tint2 ?? ""}`;

const MAX_POOL = 160;

export class ObjectLayer {
  private readonly live = new Map<string, View>();
  private readonly pool = new Map<string, View[]>();
  private poolSize = 0;
  private frame = 0;
  private readonly tmpQ: [number, number, number, number] = [0, 0, 0, 1];
  /** Spots for the blob shadows, rebuilt every update. */
  readonly spots: ShadowSpot[] = [];
  /** How many objects were drawn (in range) in the last update. */
  drawn = 0;

  constructor(
    private readonly scene: Scene,
    private readonly cache: ModelCache,
  ) {}

  private build(o: Object3D, key: string): View {
    const root = new TransformNode(`obj-${o.id}`, this.scene);
    root.rotationQuaternion = null;
    const body = new TransformNode(`body-${o.id}`, this.scene);
    body.parent = root;
    const base = instantiate(this.scene, this.cache.get(o.model, o.tint, o.tint2), body);
    const attached: Attached[] = [];
    const targets: Instance[] = [base];
    for (const partId of o.parts ?? []) {
      const asm = this.cache.get(partId, o.tint, o.tint2);
      const kind = asm.mountKind;
      const wanted = mountsForKind(kind);
      for (const target of targets) {
        const names = wanted.filter((n) => target.mounts.has(n));
        if (names.length === 0) continue;
        for (const name of names) {
          const inst = instantiate(this.scene, asm, target.mounts.get(name)!);
          attached.push({ inst });
          targets.push(inst);
        }
        break;
      }
    }
    return {
      key,
      version: this.cache.version,
      root,
      body,
      base,
      attached,
      q: [0, 0, 0, 1],
      stamp: 0,
      scale: 1,
      shadow: base.asm.shadow,
      lastEnabled: true,
      meshes: root.getChildMeshes(false) as AbstractMesh[],
    };
  }

  /**
   * Adds to `out` the meshes of the nearest objects within `r` of (x, z), up to `budget` meshes
   * in all: what the sun's shadow draws. Each mesh is a draw call, so the near ones win.
   */
  castersNear(x: number, z: number, r: number, budget: number, out: AbstractMesh[]): void {
    const near = this.nearScratch;
    let n = 0;
    const r2 = r * r;
    for (const v of this.live.values()) {
      if (!v.lastEnabled) continue;
      const p = v.root.position;
      const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d2 > r2) continue;
      // insertion into a list kept nearest first (it is short, and nothing is allocated)
      let at = n++;
      if (at >= near.length) near.push({ v, d2 });
      while (at > 0 && near[at - 1]!.d2 > d2) {
        near[at]!.v = near[at - 1]!.v;
        near[at]!.d2 = near[at - 1]!.d2;
        at--;
      }
      near[at]!.v = v;
      near[at]!.d2 = d2;
    }
    let left = budget;
    for (let i = 0; i < n && left > 0; i++) {
      for (const m of near[i]!.v.meshes) {
        if (left-- <= 0) break;
        out.push(m);
      }
    }
  }

  private readonly nearScratch: { v: View; d2: number }[] = [];

  private destroy(v: View): void {
    for (const a of v.attached) a.inst.dispose();
    v.base.dispose();
    v.body.dispose(false, false);
    v.root.dispose(false, false);
  }

  private acquire(o: Object3D, key: string): View {
    const list = this.pool.get(key);
    const v = list?.pop();
    if (v) {
      this.poolSize--;
      v.root.setEnabled(true);
      return v;
    }
    return this.build(o, key);
  }

  private release(v: View): void {
    v.root.setEnabled(false);
    if (v.version !== this.cache.version || this.poolSize >= MAX_POOL) {
      this.destroy(v);
      return;
    }
    let list = this.pool.get(v.key);
    if (!list) this.pool.set(v.key, (list = []));
    list.push(v);
    this.poolSize++;
  }

  /** Places and animates every object of a frame. */
  update(
    objects: readonly Object3D[],
    cam: { x: number; y: number; z: number },
    cullDistance: number,
    t: number,
    dt: number,
    /** Whether a thing there can be seen at all (inside a building: walls and floors). */
    sees?: (x: number, y: number, z: number) => boolean,
  ): void {
    this.frame++;
    this.spots.length = 0;
    this.drawn = 0;
    const cull2 = cullDistance * cullDistance;
    for (const o of objects) {
      const key = keyOf(o);
      let v = this.live.get(o.id);
      if (v && (v.key !== key || (v.version !== this.cache.version && this.needsRebuild(v)))) {
        this.destroy(v);
        this.live.delete(o.id);
        v = undefined;
      }
      if (!v) {
        v = this.acquire(o, key);
        this.live.set(o.id, v);
      }
      v.stamp = this.frame;
      const dx = o.x - cam.x;
      const dy = o.y - cam.y;
      const dz = o.z - cam.z;
      const near = dx * dx + dy * dy + dz * dz <= cull2 && (!sees || sees(o.x, o.y, o.z));
      if (near !== v.lastEnabled) {
        v.root.setEnabled(near);
        v.lastEnabled = near;
        // a hidden figure's clip would still move its joints every frame: stop it until it shows
        if (!near) for (const inst of [v.base, ...v.attached.map((a) => a.inst)]) stopClip(inst);
      }
      if (!near) continue;
      this.drawn++;
      this.pose(v, o, t, dt);
    }
    for (const [id, v] of this.live) {
      if (v.stamp !== this.frame) {
        this.live.delete(id);
        this.release(v);
      }
    }
  }

  /** Library models that were stand-ins when this view was built are worth rebuilding. */
  private needsRebuild(v: View): boolean {
    const standIn = (a: Assembly): boolean => a.pending;
    return standIn(v.base.asm) || v.attached.some((a) => standIn(a.inst.asm));
  }

  private pose(v: View, o: Object3D, t: number, dt: number): void {
    const root = v.root;
    root.position.set(o.x, o.y, o.z);
    const q: [number, number, number, number] = basisQuat(o.f, o.u, this.tmpQ);
    let rq: Quaternion | null = root.rotationQuaternion;
    if (!rq) {
      root.rotationQuaternion = rq = (
        root.rotation as unknown as { toQuaternion(): Quaternion }
      ).toQuaternion();
    }
    rq.x = q[0];
    rq.y = q[1];
    rq.z = q[2];
    rq.w = q[3];
    const sc = o.scale ?? 1;
    if (sc !== v.scale) {
      root.scaling.setAll(sc);
      v.scale = sc;
    }
    const time = o.t ?? t;
    const state = o.state ?? "idle";
    const body = v.body;
    body.position.y = 0;
    body.rotation.set(0, 0, 0);
    body.scaling.set(1, 1, 1);
    let lively = 1;
    switch (state) {
      case "spin":
        body.rotation.y = time * 11;
        lively = 1.6;
        break;
      case "happy":
        body.position.y = Math.abs(Math.sin(time * 8)) * 0.28;
        lively = 1.8;
        break;
      case "sad":
        body.rotation.x = 0.12;
        body.scaling.y = 0.93;
        lively = 0.3;
        break;
      case "drift":
        body.rotation.z = -(o.steer ?? 0) * 0.14;
        lively = 1.5;
        break;
      case STATE.boost:
        body.scaling.z = 1.06;
        lively = 1.6;
        break;
      case "drive":
        lively = 1.2;
        break;
      case "idle":
        lively = 0.55;
        break;
      case "air":
        break;
    }
    const speed = o.speed ?? 0;
    const steer = o.steer ?? 0;
    this.animate(v.base, time, dt, speed, steer, lively, state);
    for (const a of v.attached) this.animate(a.inst, time, dt, speed, steer, lively, state);
    // the front wheels turn with the wheel
    for (const name of ["wheelFL", "wheelFR"] as const) {
      const node = v.base.mounts.get(name);
      if (node) node.rotation.y = steer * 0.45;
    }
    if (v.shadow > 0.01) {
      this.spots.push({
        x: o.x,
        y: o.y,
        z: o.z,
        ux: o.u[0],
        uy: o.u[1],
        uz: o.u[2],
        radius: v.shadow * sc,
      });
    }
  }

  private animate(
    inst: Instance,
    t: number,
    dt: number,
    speed: number,
    steer: number,
    lively: number,
    state: string,
  ): void {
    for (const m of inst.movers) updateMover(m, t, dt, speed, steer, lively);
    const clips = inst.clips;
    if (clips && clips.size > 0) {
      // a figure's own clip for its state (walk, reach, scare...), else a kart's move or idle
      const want = clips.has(state)
        ? state
        : state === "drive" || state === STATE.boost || state === "drift" || state === "walk"
          ? "move"
          : state === STATE.air
            ? "jump"
            : "idle";
      const name = clips.has(want) ? want : clips.has("idle") ? "idle" : [...clips.keys()][0]!;
      if (inst.playing !== name) {
        clips.get(inst.playing)?.stop();
        clips.get(name)?.start(true);
        inst.playing = name;
      }
    }
  }

  clear(): void {
    for (const v of this.live.values()) this.destroy(v);
    this.live.clear();
    for (const list of this.pool.values()) for (const v of list) this.destroy(v);
    this.pool.clear();
    this.poolSize = 0;
  }
}

/** Stops an instance's clip; the next pose starts the one its state wants again. */
function stopClip(inst: Instance): void {
  if (!inst.clips || inst.playing === "") return;
  inst.clips.get(inst.playing)?.stop();
  inst.playing = "";
}

export { MOUNT_NAMES, type MountName };
