/**
 * A running game: takes a validated recipe and, frame by frame, turns input and what the
 * adapter's physics did into commands (see commands.ts). Deterministic: the same recipe,
 * inputs and observations always give the same commands, so the adapter, the auto-test bot
 * and the tests all drive games the same way.
 */
import { type GameInput, NO_INPUT, pressed } from "../input.ts";
import {
  type Vec3,
  add,
  clamp,
  distance,
  moveTowardVec,
  pointInBox,
  sub,
  yawOf,
} from "../math/vec3.ts";
import {
  INVULNERABLE_TIME,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  STOMP_BOUNCE_HEIGHT,
} from "../parts/body.ts";
import { type CameraState, initialCameraState, stepCamera } from "../parts/camera.ts";
import {
  type EnemyState,
  hitEnemy,
  inAttackRange,
  initialEnemyState,
  knockbackVelocity,
  nextPathIndex,
  resolveContact,
  stepEnemy,
} from "../parts/enemy.ts";
import {
  type Outcome,
  type RaceState,
  evaluateGoal,
  initialRaceState,
  passZone,
  timeLeft,
} from "../parts/goal.ts";
import {
  type BoostKind,
  type PickupEffect,
  type PickupState,
  collectPickup,
  initialPickupState,
  tickPickup,
} from "../parts/pickup.ts";
import { initialKartState, stepKart } from "../parts/player-kart.ts";
import {
  type MoveContext,
  type MoveResult,
  initialPlatformerState,
  jumpSpeed,
  stepPlatformer,
} from "../parts/player-platformer.ts";
import { initialTopdownState, stepTopdown } from "../parts/player-topdown.ts";
import {
  type ExpandedEnemy,
  type ExpandedLevelObject,
  type ExpandedPickup,
  type ExpandedRecipe,
  expandRecipe,
  goalTotals,
  isEnemy,
  matchesTarget,
} from "../recipe/expand.ts";
import type { Recipe, RuleAction } from "../recipe/schema.ts";
import type {
  FrameResult,
  GameEvent,
  HudState,
  KitCommand,
  KitFrameObservations,
} from "./commands.ts";
import { type RuleState, initialRuleState, matchEvent, matchTimers } from "./rules.ts";

/** Longest frame the session will simulate; longer gaps (a stall) are cut to this. */
export const MAX_FRAME_TIME = 0.1;
/** Extra reach when touching a pickup, metres. */
const PICKUP_REACH = 0.25;

/** A read-only view of a session, for the auto-test bot and tests. */
export interface SessionSnapshot {
  readonly elapsed: number;
  readonly outcome: Outcome;
  readonly reason: string | null;
  readonly score: number;
  readonly health: number;
  readonly lives: number;
  readonly laps: number;
  readonly collected: readonly string[];
  readonly defeated: readonly string[];
  readonly zonesEntered: readonly string[];
  readonly removed: readonly string[];
}

export interface GameSession {
  /** The recipe with `repeat` expanded: what the adapter builds the scene from. */
  readonly game: ExpandedRecipe;
  step(dt: number, input: GameInput, observations: KitFrameObservations): FrameResult;
  snapshot(): SessionSnapshot;
}

interface LevelRuntime {
  readonly obj: ExpandedLevelObject;
  position: Vec3;
  visible: boolean;
  removed: boolean;
  pathIndex: number;
  pathDir: 1 | -1;
  playerInside: boolean;
}

interface PickupRuntime {
  readonly entity: ExpandedPickup;
  visible: boolean;
  removed: boolean;
  state: PickupState;
}

interface EnemyRuntime {
  readonly entity: ExpandedEnemy;
  visible: boolean;
  removed: boolean;
  state: EnemyState;
}

type Controller = (input: GameInput, ctx: MoveContext, dt: number) => MoveResult<unknown>;

function makeController(game: ExpandedRecipe): Controller {
  const c = game.player.controller;
  const yaw = game.player.yaw;
  switch (c.part) {
    case "player.platformer": {
      let state = initialPlatformerState(yaw);
      return (input, ctx, dt) => {
        const r = stepPlatformer(c, state, input, ctx, dt);
        state = r.state;
        return r;
      };
    }
    case "player.topdown": {
      let state = initialTopdownState(yaw);
      return (input, ctx, dt) => {
        const r = stepTopdown(c, state, input, ctx, dt);
        state = r.state;
        return r;
      };
    }
    case "player.kart": {
      let state = initialKartState(yaw);
      return (input, ctx, dt) => {
        const r = stepKart(c, state, input, ctx, dt);
        state = r.state;
        return r;
      };
    }
  }
}

/** Start a game from a validated recipe (see validateRecipe). */
export function createSession(recipe: Recipe): GameSession {
  const game = expandRecipe(recipe);
  const totals = goalTotals(game);
  const goal = game.goal;

  const level: LevelRuntime[] = game.level.map((obj) => ({
    obj,
    position: obj.motion ? obj.motion.path[0]! : obj.position,
    visible: !obj.hidden,
    removed: false,
    pathIndex: 1,
    pathDir: 1,
    playerInside: false,
  }));
  const pickups: PickupRuntime[] = [];
  const enemies: EnemyRuntime[] = [];
  for (const entity of game.entities) {
    if (isEnemy(entity)) {
      enemies.push({
        entity,
        visible: !entity.hidden,
        removed: false,
        state: initialEnemyState(entity, entity.position ?? [0, 0, 0], entity.yaw),
      });
    } else {
      pickups.push({
        entity,
        visible: !entity.hidden,
        removed: false,
        state: initialPickupState(),
      });
    }
  }

  let controller = makeController(game);
  let camera: CameraState = initialCameraState(game.camera, game.player.yaw);
  let rules: RuleState = initialRuleState(game.rules);
  let race: RaceState = initialRaceState();
  let prevInput: GameInput = NO_INPUT;

  let started = false;
  let elapsed = 0;
  let outcome: Outcome = "running";
  let reason: string | null = null;
  let score = 0;
  let health = game.player.health;
  let lives = game.player.lives;
  let invulnerable = 0;
  let facingYaw = game.player.yaw;
  const boosts: Record<BoostKind, { multiplier: number; left: number }> = {
    speed: { multiplier: 1, left: 0 },
    jump: { multiplier: 1, left: 0 },
  };
  const collected: { id: string; tag: string }[] = [];
  const defeated: { id: string; tag: string }[] = [];
  const zonesEntered = new Set<string>();
  const removedIds = new Set<string>();

  const findTargets = (target: string) => ({
    level: level.filter((l) => !l.removed && matchesTarget(l.obj, target)),
    pickups: pickups.filter((p) => !p.removed && matchesTarget(p.entity, target)),
    enemies: enemies.filter((e) => !e.removed && matchesTarget(e.entity, target)),
  });

  const countMatching = (list: { id: string; tag: string }[], target: string | undefined) =>
    target === undefined ? list.length : list.filter((t) => matchesTarget(t, target)).length;

  /** Where the player comes back after losing a life. */
  function respawnPoint(): { position: Vec3; yaw: number } {
    if (goal.part === "goal.race" && race.lastCheckpoint !== null) {
      const zone = level.find((l) => l.obj.id === race.lastCheckpoint)!;
      const next = level.find((l) => l.obj.id === goal.checkpoints[race.next]);
      const position: Vec3 = [
        zone.position[0],
        zone.position[1] - zone.obj.size[1] / 2 + 0.5,
        zone.position[2],
      ];
      const yaw = next ? yawOf(sub(next.position, zone.position)) : game.player.yaw;
      return { position, yaw };
    }
    return { position: game.player.spawn, yaw: game.player.yaw };
  }

  function step(dt: number, input: GameInput, obs: KitFrameObservations): FrameResult {
    if (outcome !== "running") return { commands: [], events: [], outcome };
    dt = Math.min(Math.max(dt, 0), MAX_FRAME_TIME);

    const commands: KitCommand[] = [];
    const events: GameEvent[] = [];
    const player = obs.player;
    const mid = add(player.position, [0, PLAYER_HEIGHT / 2, 0]);
    let velocityOverride: Vec3 | null = null;
    let respawn = false;

    if (!started) {
      started = true;
      events.push({ type: "game.start" });
    }
    elapsed += dt;
    invulnerable = Math.max(0, invulnerable - dt);
    for (const b of Object.values(boosts)) {
      b.left = Math.max(0, b.left - dt);
      if (b.left === 0) b.multiplier = 1;
    }

    // Kinematic things: moving platforms and enemies.
    for (const l of level) {
      const m = l.obj.motion;
      if (!m || l.removed) continue;
      const target = m.path[l.pathIndex]!;
      l.position = moveTowardVec(l.position, target, m.speed * dt);
      if (distance(l.position, target) < 1e-6) {
        const next = nextPathIndex(m.path.length, l.pathIndex, l.pathDir, m.mode);
        l.pathIndex = next.pathIndex;
        l.pathDir = next.pathDir;
      }
      commands.push({ type: "move", id: l.obj.id, position: l.position, yaw: l.obj.rotation[1] });
    }
    for (const e of enemies) {
      if (!e.visible || e.removed || e.state.defeated) continue;
      e.state = stepEnemy(e.entity, e.state, player.position, dt);
      commands.push({
        type: "move",
        id: e.entity.id,
        position: e.state.position,
        yaw: e.state.yaw,
      });
    }
    for (const p of pickups) {
      if (p.removed) continue;
      const r = tickPickup(p.entity, p.state, dt);
      p.state = r.state;
      if (r.respawned && p.visible)
        commands.push({ type: "visible", id: p.entity.id, visible: true });
    }

    const hurt = (amount: number, push: Vec3 | null) => {
      if (invulnerable > 0 || amount <= 0) return;
      health -= amount;
      invulnerable = INVULNERABLE_TIME;
      events.push({ type: "player.hurt" });
      if (push) velocityOverride = push;
    };

    const defeat = (e: EnemyRuntime) => {
      score += e.entity.points;
      defeated.push({ id: e.entity.id, tag: e.entity.tag });
      events.push({ type: "enemy.defeated", id: e.entity.id, tag: e.entity.tag });
      e.removed = true;
      removedIds.add(e.entity.id);
      commands.push({ type: "remove", id: e.entity.id });
    };

    const applyEffect = (effect: PickupEffect) => {
      switch (effect.type) {
        case "score":
          score += effect.amount;
          break;
        case "heal":
          health = Math.min(game.player.health, health + effect.amount);
          break;
        case "life":
          lives += effect.amount;
          break;
        case "boost":
          boosts[effect.kind] = { multiplier: effect.multiplier, left: effect.seconds };
          break;
      }
    };

    if (player.position[1] < game.world.killY) {
      events.push({ type: "player.fell" });
      respawn = true;
    } else {
      // Hazards hurt on touch and bounce the player up.
      for (const l of level) {
        if (l.obj.role !== "hazard" || !l.visible || l.removed) continue;
        const margin: Vec3 = [PLAYER_RADIUS, 0.1, PLAYER_RADIUS];
        const yaw = l.obj.rotation[1];
        if (
          pointInBox(player.position, l.position, l.obj.size, yaw, margin) ||
          pointInBox(mid, l.position, l.obj.size, yaw, margin)
        )
          hurt(1, [0, jumpSpeed(1.5, game.world.gravity), 0]);
      }

      // Zones: entering one is an event; race checkpoints count laps.
      for (const l of level) {
        if (l.obj.role !== "zone" || l.removed) continue;
        const inside =
          l.visible &&
          pointInBox(mid, l.position, l.obj.size, l.obj.rotation[1], [
            PLAYER_RADIUS,
            PLAYER_HEIGHT / 2,
            PLAYER_RADIUS,
          ]);
        if (inside && !l.playerInside) {
          zonesEntered.add(l.obj.id);
          events.push({ type: "zone.entered", id: l.obj.id, tag: l.obj.tag });
          if (goal.part === "goal.race") {
            const r = passZone(goal.checkpoints, race, l.obj.id);
            race = r.race;
            if (r.passed) events.push({ type: "checkpoint.passed", id: l.obj.id, tag: l.obj.tag });
            if (r.lapCompleted) events.push({ type: "lap.completed" });
          }
        }
        l.playerInside = inside;
      }

      // Pickups.
      for (const p of pickups) {
        if (!p.visible || p.removed || !p.state.available) continue;
        const size = p.entity.scale;
        const center = add(p.entity.position, [0, size / 2, 0]);
        // Distance from the pickup to the nearest point on the player's body (a capsule).
        const bodyY = clamp(
          center[1],
          player.position[1] + PLAYER_RADIUS,
          player.position[1] + PLAYER_HEIGHT - PLAYER_RADIUS,
        );
        const nearest: Vec3 = [player.position[0], bodyY, player.position[2]];
        if (distance(nearest, center) > PLAYER_RADIUS + size / 2 + PICKUP_REACH) continue;
        const r = collectPickup(p.entity, p.state);
        p.state = r.state;
        r.effects.forEach(applyEffect);
        collected.push({ id: p.entity.id, tag: p.entity.tag });
        events.push({ type: "pickup.collected", id: p.entity.id, tag: p.entity.tag });
        if (r.gone) {
          p.removed = true;
          removedIds.add(p.entity.id);
          commands.push({ type: "remove", id: p.entity.id });
        } else {
          commands.push({ type: "visible", id: p.entity.id, visible: false });
        }
      }

      // Enemies: stomp or get hurt.
      for (const e of enemies) {
        if (!e.visible || e.removed) continue;
        const contact = resolveContact(e.entity, e.state, e.entity.scale, player);
        if (contact === "stomp") {
          const r = hitEnemy(e.state);
          e.state = r.state;
          if (r.defeated) defeat(e);
          velocityOverride = [
            player.velocity[0],
            jumpSpeed(STOMP_BOUNCE_HEIGHT, game.world.gravity),
            player.velocity[2],
          ];
        } else if (contact === "hurt") {
          hurt(e.entity.damage, knockbackVelocity(e.entity, e.state, player.position));
        }
      }

      // Attack with B (not while driving).
      if (game.player.controller.part !== "player.kart" && pressed(input, prevInput, "b")) {
        for (const e of enemies) {
          if (!e.visible || e.removed || e.entity.defeatBy !== "attack") continue;
          if (!inAttackRange(e.state, e.entity.scale, player.position)) continue;
          const r = hitEnemy(e.state);
          e.state = r.state;
          if (r.defeated) defeat(e);
        }
      }
    }

    // Rules: timers first, then this frame's events in the order they happened.
    const actions: RuleAction[] = [];
    let match = matchTimers(game.rules, rules, elapsed);
    rules = match.state;
    actions.push(...match.actions);
    for (const event of events) {
      match = matchEvent(game.rules, rules, event);
      rules = match.state;
      actions.push(...match.actions);
    }
    let forced: { outcome: "won" | "lost"; reason: string } | null = null;
    for (const action of actions) {
      const done = runAction(action);
      if (done && !forced) forced = done;
    }

    function runAction(action: RuleAction): { outcome: "won" | "lost"; reason: string } | null {
      switch (action.action) {
        case "addScore":
          score += action.amount;
          break;
        case "heal":
          health = Math.min(game.player.health, health + action.amount);
          break;
        case "damage":
          health -= action.amount;
          break;
        case "show":
        case "hide": {
          const visible = action.action === "show";
          const t = findTargets(action.target);
          for (const thing of [...t.level, ...t.pickups, ...t.enemies]) {
            thing.visible = visible;
            const id = "obj" in thing ? thing.obj.id : thing.entity.id;
            commands.push({ type: "visible", id, visible });
          }
          break;
        }
        case "despawn": {
          const t = findTargets(action.target);
          for (const thing of [...t.level, ...t.pickups, ...t.enemies]) {
            thing.removed = true;
            const id = "obj" in thing ? thing.obj.id : thing.entity.id;
            removedIds.add(id);
            commands.push({ type: "remove", id });
          }
          break;
        }
        case "boost":
          boosts[action.kind] = { multiplier: action.multiplier, left: action.seconds };
          break;
        case "message":
          commands.push({ type: "message", text: action.text, seconds: action.seconds });
          break;
        case "sound":
          commands.push({ type: "sound", sound: action.sound });
          break;
        case "win":
          return { outcome: "won", reason: "a rule" };
        case "lose":
          return { outcome: "lost", reason: "a rule" };
      }
      return null;
    }

    // Out of health or fallen off: lose a life.
    if (health <= 0) respawn = true;
    if (respawn) {
      lives -= 1;
      if (lives <= 0) {
        lives = 0;
        forced ??= { outcome: "lost", reason: "out of lives" };
      } else {
        health = game.player.health;
        invulnerable = INVULNERABLE_TIME;
      }
    }

    // The player: respawn, or move with the controller.
    let target: Vec3 = player.position;
    if (respawn && !forced) {
      const at = respawnPoint();
      controller = makeController(game);
      facingYaw = at.yaw;
      target = at.position;
      commands.push({ type: "player.teleport", position: at.position, yaw: at.yaw });
    } else if (!forced) {
      const r = controller(
        input,
        {
          velocity: player.velocity,
          grounded: player.grounded,
          gravity: game.world.gravity,
          cameraYaw: camera.yaw,
          speedMultiplier: boosts.speed.multiplier,
          jumpMultiplier: boosts.jump.multiplier,
        },
        dt,
      );
      facingYaw = r.facingYaw;
      commands.push({ type: "player.velocity", velocity: velocityOverride ?? r.velocity });
      commands.push({ type: "player.facing", yaw: facingYaw });
    }

    // Win or lose.
    const result =
      forced?.outcome ??
      evaluateGoal(
        goal,
        {
          elapsed,
          zonesEntered,
          collected: goal.part === "goal.collect" ? countMatching(collected, goal.target) : 0,
          defeated: goal.part === "goal.defeat" ? countMatching(defeated, goal.target) : 0,
          laps: race.laps,
        },
        totals,
      );
    if (result !== "running") {
      outcome = result;
      reason = forced?.reason ?? (result === "won" ? "goal reached" : "time ran out");
      commands.push({ type: "outcome", outcome: result, reason });
    }

    const cam = stepCamera(game.camera, camera, { position: target, yaw: facingYaw }, input, dt);
    camera = cam.state;
    commands.push({ type: "camera", ...cam.pose });
    commands.push({ type: "hud", hud: hudState() });

    prevInput = input;
    return { commands, events, outcome };
  }

  function hudState(): HudState {
    const hud = game.hud;
    const counter = hud.counter;
    return {
      score: hud.score ? score : null,
      health: hud.health ? { current: Math.max(0, health), max: game.player.health } : null,
      lives: hud.lives ? lives : null,
      timeLeft: hud.timer ? timeLeft(goal, elapsed) : null,
      counter: counter
        ? { label: counter.label, value: countMatching(collected, counter.target) }
        : null,
      laps: goal.part === "goal.race" ? { done: race.laps, total: goal.laps } : null,
    };
  }

  return {
    game,
    step,
    snapshot: () => ({
      elapsed,
      outcome,
      reason,
      score,
      health,
      lives,
      laps: race.laps,
      collected: collected.map((c) => c.id),
      defeated: defeated.map((d) => d.id),
      zonesEntered: [...zonesEntered],
      removed: [...removedIds],
    }),
  };
}
