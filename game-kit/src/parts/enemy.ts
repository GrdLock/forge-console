/**
 * Enemies. They are kinematic: the kit moves them (the adapter just shows them where the
 * kit says), so their behaviour is the same on every engine and in the auto-test bot.
 */
import { z } from "zod";
import { defineEntity } from "../kit/define.ts";
import type { EntityThing, PlayContext } from "../kit/context.ts";
import { nextPathIndex } from "../math/path.ts";
import {
  type Vec3,
  add,
  distanceXZ,
  moveTowardVec,
  normalize,
  scale as scaleVec,
  sub,
  yawOf,
} from "../math/vec3.ts";
import { intSetting, setting, vec3Schema } from "../schema-helpers.ts";
import {
  ATTACK_RANGE,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  STOMP_BOUNCE_HEIGHT,
  jumpSpeed,
} from "./body.ts";

export { nextPathIndex } from "../math/path.ts";

export const enemySettings = z.strictObject({
  part: z.literal("enemy"),
  behaviour: z
    .enum(["patrol", "chase", "guard"])
    .default("patrol")
    .describe(
      "patrol: walks along `path`. chase: waits at home and runs at the player when near. guard: stands still",
    ),
  path: z
    .array(vec3Schema)
    .min(2)
    .max(16)
    .optional()
    .describe("Patrol points [x, y, z]; needed for patrol"),
  pathMode: z
    .enum(["pingpong", "loop"])
    .default("pingpong")
    .describe("pingpong: back and forth. loop: from the last point back to the first"),
  speed: setting(2.5, 0.5, 15, "Walking speed, m/s"),
  chaseSpeed: setting(3.5, 0.5, 15, "Running speed while chasing, m/s"),
  aggroRadius: setting(6, 1, 40, "A chaser starts chasing when the player is this close, metres"),
  giveUpRadius: setting(10, 1, 60, "A chaser gives up beyond this distance, metres"),
  damage: intSetting(1, 0, 5, "Health the player loses on touch"),
  knockback: setting(6, 0, 20, "How hard the player is pushed away on touch, m/s"),
  defeatBy: z
    .enum(["stomp", "attack", "none"])
    .default("stomp")
    .describe("stomp: jump on it. attack: press B next to it. none: can't be defeated"),
  health: intSetting(1, 1, 10, "Hits needed to defeat it"),
  points: intSetting(50, 0, 1000, "Points for defeating it"),
});
export type EnemySettings = z.output<typeof enemySettings>;

export type EnemyMode = "patrol" | "idle" | "chase" | "return" | "guard";

export interface EnemyState {
  readonly mode: EnemyMode;
  readonly position: Vec3;
  readonly home: Vec3;
  readonly yaw: number;
  readonly pathIndex: number;
  readonly pathDir: 1 | -1;
  readonly health: number;
  readonly defeated: boolean;
}

export function initialEnemyState(settings: EnemySettings, position: Vec3, yaw = 0): EnemyState {
  const start = settings.behaviour === "patrol" && settings.path ? settings.path[0]! : position;
  const mode: EnemyMode =
    settings.behaviour === "patrol" ? "patrol" : settings.behaviour === "chase" ? "idle" : "guard";
  return {
    mode,
    position: start,
    home: start,
    yaw,
    pathIndex: 1,
    pathDir: 1,
    health: settings.health,
    defeated: false,
  };
}

/** Move an enemy for one frame. */
export function stepEnemy(
  settings: EnemySettings,
  state: EnemyState,
  playerPosition: Vec3,
  dt: number,
): EnemyState {
  if (state.defeated || state.mode === "guard") return state;

  let { mode, pathIndex, pathDir } = state;
  const toPlayer = distanceXZ(state.position, playerPosition);

  if (settings.behaviour === "chase") {
    if ((mode === "idle" || mode === "return") && toPlayer <= settings.aggroRadius) mode = "chase";
    else if (mode === "chase" && toPlayer > settings.giveUpRadius) mode = "return";
  }

  let target: Vec3 = state.position;
  let speed = settings.speed;
  if (mode === "chase") {
    target = [playerPosition[0], state.position[1], playerPosition[2]];
    speed = settings.chaseSpeed;
  } else if (mode === "return") {
    target = state.home;
  } else if (mode === "patrol" && settings.path) {
    target = settings.path[pathIndex]!;
  }

  const position = moveTowardVec(state.position, target, speed * dt);
  const moved = sub(position, state.position);
  const yaw = Math.hypot(moved[0], moved[2]) > 1e-6 ? yawOf(moved) : state.yaw;

  const arrived = distanceXZ(position, target) < 1e-6 && Math.abs(position[1] - target[1]) < 1e-6;
  if (arrived && mode === "return") mode = "idle";
  if (arrived && mode === "patrol" && settings.path) {
    ({ pathIndex, pathDir } = nextPathIndex(
      settings.path.length,
      pathIndex,
      pathDir,
      settings.pathMode,
    ));
  }

  return { ...state, mode, position, yaw, pathIndex, pathDir };
}

export type ContactResult = "none" | "stomp" | "hurt";

/**
 * What happens when the player and an enemy meet this frame. Positions are feet; the enemy is
 * `size` metres tall and wide.
 */
export function resolveContact(
  settings: EnemySettings,
  enemy: EnemyState,
  size: number,
  player: { position: Vec3; velocity: Vec3 },
): ContactResult {
  if (enemy.defeated) return "none";
  const touching =
    distanceXZ(player.position, enemy.position) < size / 2 + PLAYER_RADIUS &&
    player.position[1] < enemy.position[1] + size &&
    player.position[1] + PLAYER_HEIGHT > enemy.position[1];
  if (!touching) return "none";
  const fromAbove = player.velocity[1] < 0 && player.position[1] >= enemy.position[1] + size / 2;
  if (fromAbove && settings.defeatBy === "stomp") return "stomp";
  return "hurt";
}

/** Whether a B-button attack from the player reaches this enemy. */
export function inAttackRange(enemy: EnemyState, size: number, playerPosition: Vec3): boolean {
  return (
    !enemy.defeated &&
    distanceXZ(playerPosition, enemy.position) <= ATTACK_RANGE + size / 2 &&
    Math.abs(playerPosition[1] - enemy.position[1]) <= PLAYER_HEIGHT
  );
}

/** Take one hit. */
export function hitEnemy(state: EnemyState): { state: EnemyState; defeated: boolean } {
  if (state.defeated) return { state, defeated: false };
  const health = state.health - 1;
  const defeated = health <= 0;
  return { state: { ...state, health, defeated }, defeated };
}

/** Velocity that pushes the player away from an enemy that hurt them. */
export function knockbackVelocity(
  settings: EnemySettings,
  enemy: EnemyState,
  playerPosition: Vec3,
): Vec3 {
  let away = normalize([
    playerPosition[0] - enemy.position[0],
    0,
    playerPosition[2] - enemy.position[2],
  ]);
  if (away[0] === 0 && away[2] === 0) away = [0, 0, -1];
  const push = scaleVec(away, settings.knockback);
  return [push[0], settings.knockback > 0 ? 4 : 0, push[2]];
}

/** Defeat an enemy: points, then the core records it, emits `enemy.defeated` and removes it. */
function defeat(thing: EntityThing<EnemySettings>, ctx: PlayContext) {
  ctx.addScore(thing.entity.points);
  ctx.defeated(thing);
}

export const enemyPart = defineEntity({
  settings: enemySettings,
  description: "An enemy that patrols, chases or guards; hurts on touch; defeated by stomping or B",
  base: {
    position: vec3Schema
      .optional()
      .describe("Where it stands [x, y, z] (its feet); patrol enemies start on their path"),
  },
  traits: { defeatable: (e) => e.defeatBy !== "none" },
  priority: 1,
  init: (e): EnemyState => initialEnemyState(e, e.position ?? [0, 0, 0], e.yaw),
  update(thing, ctx) {
    if (!thing.visible || thing.state.defeated) return;
    thing.state = stepEnemy(thing.entity, thing.state, ctx.player.position, ctx.dt);
    ctx.command({
      type: "move",
      id: thing.id,
      position: thing.state.position,
      yaw: thing.state.yaw,
    });
  },
  touch(thing, ctx) {
    const { entity, state } = thing;
    const player = ctx.player;
    const contact = resolveContact(entity, state, entity.scale, player);
    if (contact === "stomp") {
      const r = hitEnemy(state);
      thing.state = r.state;
      if (r.defeated) defeat(thing, ctx);
      ctx.bounce([
        player.velocity[0],
        jumpSpeed(STOMP_BOUNCE_HEIGHT, ctx.game.world.gravity),
        player.velocity[2],
      ]);
    } else if (contact === "hurt") {
      ctx.hurt(entity.damage, knockbackVelocity(entity, state, player.position));
    }
  },
  hit(thing, ctx) {
    const { entity } = thing;
    if (entity.defeatBy !== "attack") return;
    if (!inAttackRange(thing.state, entity.scale, ctx.player.position)) return;
    const r = hitEnemy(thing.state);
    thing.state = r.state;
    if (r.defeated) defeat(thing, ctx);
  },
  offset: (e, by) => (e.path ? { ...e, path: e.path.map((p) => add(p, by)) } : e),
  check(e, _view, err) {
    if (e.behaviour === "patrol" && !e.path)
      err(
        `${e.source}.path`,
        "missing_path",
        `${e.source} patrols, so it needs a path of at least 2 points`,
      );
    if (e.behaviour !== "patrol" && !e.position)
      err(`${e.source}.position`, "missing_position", `${e.source} needs a position`);
    if (e.giveUpRadius < e.aggroRadius)
      err(
        `${e.source}.giveUpRadius`,
        "radius_order",
        `${e.source}.giveUpRadius (${e.giveUpRadius}) must be at least aggroRadius (${e.aggroRadius})`,
      );
  },
});
