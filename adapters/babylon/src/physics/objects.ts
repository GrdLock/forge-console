/**
 * Physics objects (crates, thrown things): created by `physics.spawn`, moved by Havok, pushed
 * by `physics.push`, and reported back to the kit each tick with what they touched. Recipe
 * format v1 never spawns one; they are here so later formats can.
 */
import {
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  type KitCommand,
  type PhysicsBodyObservation,
  type PhysicsContact,
  type PhysicsObservations,
  type Vec3,
} from "@forge/game-kit";
import {
  type IPhysicsCollisionEvent,
  type Mesh,
  PhysicsAggregate,
  type PhysicsBody,
  PhysicsMotionType,
  type Scene,
  Vector3,
} from "../babylon.ts";
import { fromQuaternion, fromVector, toRadians, toVector } from "../world/convert.ts";
import { type AssetResolver, NO_ASSETS } from "../world/actors.ts";
import type { Materials } from "../world/materials.ts";
import { buildShape, physicsShapeFor } from "../world/shapes.ts";

type SpawnCommand = Extract<KitCommand, { type: "physics.spawn" }>;
type PushCommand = Extract<KitCommand, { type: "physics.push" }>;

interface PhysicsObject {
  readonly id: string;
  readonly mesh: Mesh;
  readonly aggregate: PhysicsAggregate;
  /** Rough size, for touching the player. */
  readonly radius: number;
  touchingPlayer: boolean;
}

export class PhysicsObjects {
  private readonly objects = new Map<string, PhysicsObject>();
  private readonly byBody = new Map<PhysicsBody, string>();
  private contacts: PhysicsContact[] = [];

  /** `nameOf` names the level thing a body belongs to, for contacts with the level. */
  constructor(
    private readonly scene: Scene,
    private readonly materials: Materials,
    private readonly nameOf: (body: PhysicsBody) => string | undefined,
    private readonly assets: AssetResolver = NO_ASSETS,
  ) {}

  has(id: string): boolean {
    return this.objects.has(id);
  }

  spawn(c: SpawnCommand): void {
    this.remove(c.id);
    const mesh = buildShape(c.id, c.shape, c.size, this.scene);
    mesh.position = toVector(c.position);
    mesh.rotation = toRadians(c.rotation);
    mesh.material = c.model ? this.materials.forAsset(c.model) : this.materials.get(c.material);
    mesh.metadata = { forgeId: c.id };
    const model = c.model ? this.assets.model(c.model, c.size[1], this.scene) : null;
    if (model) {
      model.parent = mesh;
      model.position.y = -c.size[1] / 2;
      mesh.isVisible = false;
    }
    const aggregate = new PhysicsAggregate(
      mesh,
      physicsShapeFor(c.shape),
      { mass: c.mass, friction: 0.6, restitution: 0.2 },
      this.scene,
    );
    aggregate.body.setCollisionCallbackEnabled(true);
    aggregate.body.getCollisionObservable().add((e) => this.onCollision(c.id, e));
    this.objects.set(c.id, {
      id: c.id,
      mesh,
      aggregate,
      radius: Math.max(...c.size) / 2,
      touchingPlayer: false,
    });
    this.byBody.set(aggregate.body, c.id);
  }

  push(c: PushCommand): void {
    const o = this.objects.get(c.id);
    if (!o) return;
    const point = c.point ? toVector(c.point) : o.mesh.position;
    o.aggregate.body.applyImpulse(toVector(c.impulse), point);
  }

  setVisible(id: string, visible: boolean): void {
    const o = this.objects.get(id);
    if (!o) return;
    o.mesh.setEnabled(visible);
    // Hidden: frozen in place and passed through (a trigger shape doesn't collide).
    o.aggregate.body.setMotionType(
      visible ? PhysicsMotionType.DYNAMIC : PhysicsMotionType.ANIMATED,
    );
    o.aggregate.shape.isTrigger = !visible;
  }

  remove(id: string): void {
    const o = this.objects.get(id);
    if (!o) return;
    this.byBody.delete(o.aggregate.body);
    o.aggregate.dispose();
    o.mesh.dispose();
    this.objects.delete(id);
  }

  /** Bodies now, and contacts since the last call (which clears them). */
  observe(playerFeet: Vec3): PhysicsObservations | undefined {
    if (this.objects.size === 0 && this.contacts.length === 0) return undefined;
    const bodies: PhysicsBodyObservation[] = [];
    for (const o of this.objects.values()) {
      // Physics objects have no parent, so their position is already in world space (and
      // fresh after each physics step, unlike the world matrix, which updates on render).
      const position = fromVector(o.mesh.position);
      const v = o.aggregate.body.getLinearVelocity();
      bodies.push({
        id: o.id,
        position,
        rotation: o.mesh.rotationQuaternion ? fromQuaternion(o.mesh.rotationQuaternion) : [0, 0, 0],
        velocity: [v.x, v.y, v.z],
      });
      const touching = touchesPlayer(position, o.radius, playerFeet);
      if (touching && !o.touchingPlayer)
        this.contacts.push({ id: o.id, with: null, withPlayer: true, impulse: 0 });
      o.touchingPlayer = touching;
    }
    const contacts = this.contacts;
    this.contacts = [];
    return { bodies, contacts };
  }

  dispose(): void {
    for (const id of [...this.objects.keys()]) this.remove(id);
    this.contacts = [];
  }

  private onCollision(id: string, e: IPhysicsCollisionEvent): void {
    if (e.type !== "COLLISION_STARTED") return;
    const other =
      e.collidedAgainst === this.objects.get(id)?.aggregate.body ? e.collider : e.collidedAgainst;
    const otherId = this.byBody.get(other) ?? this.nameOf(other) ?? null;
    this.contacts.push({ id, with: otherId, withPlayer: false, impulse: e.impulse ?? 0 });
  }
}

/** The character controller stops a little short of what it pushes, metres. */
const TOUCH_GAP = 0.15;

/** Whether a body of this rough radius touches the player's capsule. */
function touchesPlayer(centre: Vec3, radius: number, feet: Vec3): boolean {
  const y = Math.min(
    Math.max(centre[1], feet[1] + PLAYER_RADIUS),
    feet[1] + PLAYER_HEIGHT - PLAYER_RADIUS,
  );
  const d = Vector3.Distance(toVector(centre), new Vector3(feet[0], y, feet[2]));
  return d <= radius + PLAYER_RADIUS + TOUCH_GAP;
}
