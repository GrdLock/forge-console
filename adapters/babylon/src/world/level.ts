/**
 * Builds a level (see `levelContent` in game-kit) into the scene and keeps track of its
 * things so commands can move, show, hide and remove them by id.
 *
 * - solid: drawn, with a static Havok body; one with `motion` gets an animated (kinematic)
 *   body that the kit's `move` commands drive, so it carries whoever stands on it
 * - hazard, decor: drawn, no body (the kit does hazard touches)
 * - zone: invisible and bodiless, unless it has a model to show
 * - an object with a library model shows the model (fitted to its height, standing on the
 *   bottom of its box) and keeps the plain shape, unseen, for collisions and touches
 * - entities: drawn, no body (the kit moves them and tests touches)
 *
 * Hidden things are disabled and lose their body until shown again.
 */
import type { ExpandedEntity, ExpandedLevelObject, LevelContent, Vec3 } from "@forge/game-kit";
import {
  type AbstractMesh,
  type Mesh,
  PhysicsAggregate,
  type PhysicsBody,
  PhysicsMotionType,
  PhysicsPrestepType,
  type Scene,
  TransformNode,
} from "../babylon.ts";
import { animationsOf } from "../library/models.ts";
import { type AssetResolver, buildEntityModel } from "./actors.ts";
import { DEG, toRadians, toVector } from "./convert.ts";
import { type Lighting, NO_LIGHTING_EXTRAS } from "./lighting.ts";
import type { Materials } from "./materials.ts";
import { buildShape, physicsShapeFor } from "./shapes.ts";

export interface LevelThing {
  readonly id: string;
  readonly node: TransformNode;
  /** Whether it has a body when visible. */
  readonly solid: boolean;
  readonly kinematic: boolean;
  aggregate: PhysicsAggregate | null;
  visible: boolean;
  /** Adapter hints from entity settings (`spin`, `bob`), when present. */
  readonly spin: boolean;
  readonly bob: boolean;
  /** Where the kit last put it (feet for entities, centre for level objects). */
  position: Vec3;
  yaw: number;
  /** Half its size, for level objects (rotation ignored). */
  readonly half: Vec3;
  /** How far the last `move` took it. */
  moved: Vec3;
}

/** How close feet must be to a platform's top to ride it, metres. */
const RIDE_TOLERANCE = 0.15;

/** Spin speed for pickups that ask for it, degrees per second. */
const SPIN_SPEED = 90;
const BOB_HEIGHT = 0.15;
const BOB_SPEED = 2.5;

export class Level {
  readonly things = new Map<string, LevelThing>();
  private readonly bodyIds = new Map<PhysicsBody, string>();
  private readonly root: TransformNode;
  private time = 0;

  constructor(
    readonly content: LevelContent,
    private readonly scene: Scene,
    private readonly materials: Materials,
    private readonly assets: AssetResolver,
    private readonly lighting: Lighting = NO_LIGHTING_EXTRAS,
  ) {
    this.root = new TransformNode(`level:${content.id}`, scene);
    for (const obj of content.level) this.addObject(obj);
    for (const entity of content.entities) this.addEntity(entity);
  }

  get id(): string {
    return this.content.id;
  }

  /** The id of the level thing a body belongs to, if any. */
  idOfBody(body: PhysicsBody): string | undefined {
    return this.bodyIds.get(body);
  }

  move(id: string, position: Vec3, yaw: number): void {
    const t = this.things.get(id);
    if (!t) return;
    t.moved = [
      position[0] - t.position[0],
      position[1] - t.position[1],
      position[2] - t.position[2],
    ];
    t.position = position;
    t.yaw = yaw;
    // A kinematic body follows its mesh (action pre-step), so moving the mesh is enough.
    t.node.position.copyFrom(toVector(position));
    if (!t.solid) t.node.rotation.y = yaw * DEG;
  }

  setVisible(id: string, visible: boolean): void {
    const t = this.things.get(id);
    if (!t || t.visible === visible) return;
    t.visible = visible;
    t.node.setEnabled(visible);
    if (visible && t.solid) {
      if (t.kinematic) t.node.position.copyFrom(toVector(t.position));
      this.addBody(t);
    } else this.removeBody(t);
  }

  remove(id: string): void {
    const t = this.things.get(id);
    if (!t) return;
    this.removeBody(t);
    t.node.dispose(false, false);
    this.things.delete(id);
  }

  /**
   * How far the moving platform under these feet moved this tick, so the player rides it.
   * Checked against where the platform was before its move. Rotation is ignored.
   */
  carry(feet: Vec3): Vec3 | null {
    for (const t of this.things.values()) {
      if (!t.kinematic || !t.visible) continue;
      const [dx, dy, dz] = t.moved;
      const was: Vec3 = [t.position[0] - dx, t.position[1] - dy, t.position[2] - dz];
      const top = was[1] + t.half[1];
      if (
        Math.abs(feet[1] - top) <= RIDE_TOLERANCE &&
        Math.abs(feet[0] - was[0]) <= t.half[0] &&
        Math.abs(feet[2] - was[2]) <= t.half[2]
      )
        return t.moved;
    }
    return null;
  }

  /** Forget last tick's moves (called once per tick, after the player has been carried). */
  settle(): void {
    for (const t of this.things.values()) t.moved = [0, 0, 0];
  }

  /** Per render frame: spin and bob the things whose settings ask for it. */
  animate(dt: number): void {
    this.time += dt;
    for (const t of this.things.values()) {
      if (!t.visible) continue;
      const model = t.node.getChildren()[0] as TransformNode | undefined;
      if (!model) continue;
      if (t.spin) model.rotation.y += SPIN_SPEED * DEG * dt;
      if (t.bob) model.position.y = BOB_HEIGHT * (1 + Math.sin(this.time * BOB_SPEED));
    }
  }

  dispose(): void {
    for (const t of this.things.values()) this.removeBody(t);
    this.things.clear();
    this.root.dispose(false, false);
  }

  private addObject(obj: ExpandedLevelObject): void {
    const start = obj.motion ? obj.motion.path[0]! : obj.position;
    const drawn = obj.role !== "zone" || obj.model !== undefined;
    const mesh: Mesh = buildShape(obj.id, obj.shape, obj.size, this.scene);
    mesh.parent = this.root;
    mesh.position = toVector(start);
    mesh.rotation = toRadians(obj.rotation);
    if (obj.role === "zone") mesh.material = this.materials.forAsset(obj.model ?? obj.id, 0.35);
    else
      mesh.material = obj.model
        ? this.materials.forAsset(obj.model)
        : this.materials.get(obj.material);
    mesh.isVisible = drawn;
    mesh.isPickable = false;
    const model = obj.model ? this.assets.model(obj.model, obj.size[1], this.scene) : null;
    if (model) {
      // The model stands on the bottom of the box and turns with it.
      model.parent = mesh;
      model.position.y = -obj.size[1] / 2;
      mesh.isVisible = false;
      this.lighting.castFrom(model);
    } else if (drawn && obj.role !== "zone") {
      this.lighting.receiveOn(mesh);
      this.lighting.castFrom(mesh);
    }
    const solid = obj.role === "solid";
    const thing: LevelThing = {
      id: obj.id,
      node: mesh,
      solid,
      kinematic: solid && obj.motion !== undefined,
      aggregate: null,
      visible: !obj.hidden,
      spin: false,
      bob: false,
      position: start,
      yaw: obj.rotation[1],
      half: [obj.size[0] / 2, obj.size[1] / 2, obj.size[2] / 2],
      moved: [0, 0, 0],
    };
    mesh.metadata = { forgeId: obj.id, shape: obj.shape };
    this.things.set(obj.id, thing);
    mesh.setEnabled(thing.visible);
    if (solid && thing.visible) this.addBody(thing);
  }

  private addEntity(entity: ExpandedEntity): void {
    const node = new TransformNode(entity.id, this.scene);
    node.parent = this.root;
    const position = entity.position ?? [0, 0, 0];
    node.position = toVector(position);
    node.rotation.y = entity.yaw * DEG;
    const model = buildEntityModel(
      entity.id,
      this.scene,
      this.materials,
      this.assets,
      entity.model,
      entity.scale,
    );
    model.parent = node;
    this.lighting.castFrom(model);
    // Library creatures loop their walk (or idle) while the kit moves them.
    const groups = animationsOf(model);
    (groups.find((g) => g.name === "move") ?? groups.find((g) => g.name === "idle"))?.start(true);
    const hints = entity as unknown as { spin?: unknown; bob?: unknown };
    const thing: LevelThing = {
      id: entity.id,
      node,
      solid: false,
      kinematic: false,
      aggregate: null,
      visible: !entity.hidden,
      spin: hints.spin === true,
      bob: hints.bob === true,
      position,
      yaw: entity.yaw,
      half: [0, 0, 0],
      moved: [0, 0, 0],
    };
    node.metadata = { forgeId: entity.id };
    node.setEnabled(thing.visible);
    this.things.set(entity.id, thing);
  }

  private addBody(t: LevelThing): void {
    if (t.aggregate) return;
    const mesh = t.node as AbstractMesh;
    const shape = (mesh.metadata as { shape: Parameters<typeof physicsShapeFor>[0] }).shape;
    const aggregate = new PhysicsAggregate(
      mesh,
      physicsShapeFor(shape),
      { mass: 0, friction: 0.6 },
      this.scene,
    );
    if (t.kinematic) {
      aggregate.body.setMotionType(PhysicsMotionType.ANIMATED);
      aggregate.body.setPrestepType(PhysicsPrestepType.ACTION);
      aggregate.body.disablePreStep = false;
    }
    t.aggregate = aggregate;
    this.bodyIds.set(aggregate.body, t.id);
  }

  private removeBody(t: LevelThing): void {
    if (!t.aggregate) return;
    this.bodyIds.delete(t.aggregate.body);
    t.aggregate.dispose();
    t.aggregate = null;
  }
}
