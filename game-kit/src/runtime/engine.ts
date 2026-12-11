/**
 * A running game: takes a validated recipe and, frame by frame, turns input and what the
 * adapter's physics did into commands (see commands.ts). Deterministic: the same recipe,
 * inputs and observations always give the same commands, so the adapter, the auto-test bot
 * and the tests all drive games the same way.
 *
 * The session owns the core of every game (level objects, health, lives, boosts, respawning,
 * rules, the HUD and the outcome). Kit parts plug in through their definitions: the player
 * controller, the camera, each entity and the goal. It never switches on a part's name.
 */
import { type GameInput, NO_INPUT, pressed } from "../input.ts";
import { type Vec3, add, distance, lengthXZ, moveTowardVec, pointInBox } from "../math/vec3.ts";
import type { EntityThing, LevelView, MoveContext, PlayContext, Thing } from "../kit/context.ts";
import type { AnyEntityPart } from "../kit/define.ts";
import type { Registry } from "../kit/registry.ts";
import { recipeView } from "../kit/view.ts";
import { INVULNERABLE_TIME, PLAYER_HEIGHT, PLAYER_RADIUS, jumpSpeed } from "../parts/body.ts";
import { initialCameraState, stepCamera } from "../parts/camera-base.ts";
import { nextPathIndex } from "../math/path.ts";
import {
  type ExpandedLevelObject,
  type ExpandedRecipe,
  expandRecipeWith,
  matchesTarget,
} from "../recipe/expand.ts";
import type { Recipe, RuleAction } from "../recipe/schema.ts";
import type { BoostKind } from "../schema-helpers.ts";
import type {
  FrameResult,
  GameEvent,
  HudState,
  KitCommand,
  KitFrameObservations,
  Outcome,
} from "./commands.ts";
import { type RuleState, initialRuleState, matchEvent, matchTimers } from "./rules.ts";

/** Longest frame the session will simulate; longer gaps (a stall) are cut to this. */
export const MAX_FRAME_TIME = 0.1;

/**
 * The player animations the session asks for (`player.animation`). Generic on purpose, so
 * every player part gets them without code of its own; a model without one ignores it.
 */
export const PLAYER_ANIMATIONS = ["idle", "move", "jump", "fall", "attack", "hurt"] as const;
export type PlayerAnimation = (typeof PLAYER_ANIMATIONS)[number];
/** How long one-shot animations (attack, hurt) are held before movement takes over, seconds. */
export const ONE_SHOT_TIME = 0.3;
/** Ground speed below which the player counts as standing still, m/s. */
const MOVE_SPEED = 0.5;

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

interface LevelRuntime extends Thing {
  readonly obj: ExpandedLevelObject;
  position: Vec3;
  pathIndex: number;
  pathDir: 1 | -1;
  playerInside: boolean;
}

interface EntityRuntime extends EntityThing {
  readonly def: AnyEntityPart;
  readonly order: number;
}

type Ending = { outcome: "won" | "lost"; reason: string };

function lookup<T>(map: ReadonlyMap<string, T>, name: string, what: string): T {
  const def = map.get(name);
  if (!def) throw new Error(`unknown ${what} "${name}": validate the recipe with the same kit`);
  return def;
}

/** Start a game from a recipe validated by the same registry's kit. */
export function startSession(recipe: Recipe, registry: Registry): GameSession {
  const game = expandRecipeWith(recipe, registry);
  const view = recipeView(game, registry);
  const controllerDef = lookup(registry.players, game.player.controller.part, "player part");
  const cameraDef = lookup(registry.cameras, game.camera.part, "camera part");
  const goalDef = lookup(registry.goals, game.goal.part, "goal part");
  const goal = goalDef.create(game.goal as never, view);
  const actionDefs = (action: RuleAction) => lookup(registry.actions, action.action, "action");

  const level: LevelRuntime[] = game.level.map((obj) => ({
    obj,
    id: obj.id,
    tag: obj.tag,
    position: obj.motion ? obj.motion.path[0]! : obj.position,
    visible: !obj.hidden,
    removed: false,
    pathIndex: 1,
    pathDir: 1,
    playerInside: false,
  }));
  // Sorted once by part priority, then recipe order: every phase runs in this order.
  const entities: EntityRuntime[] = game.entities
    .map((entity, order) => {
      const def = lookup(registry.entities, entity.part, "entity part");
      return {
        def,
        order,
        entity,
        id: entity.id,
        tag: entity.tag,
        visible: !entity.hidden,
        removed: false,
        state: def.init(entity as never),
      };
    })
    .sort((a, b) => (a.def.priority ?? 0) - (b.def.priority ?? 0) || a.order - b.order);

  const levelView: LevelView = {
    game,
    level: (id) => level.find((l) => l.obj.id === id),
  };

  const makeController = () => {
    let state = controllerDef.init(game.player.yaw);
    return (input: GameInput, ctx: MoveContext, dt: number) => {
      const r = controllerDef.step(game.player.controller as never, state, input, ctx, dt);
      state = r.state;
      return r;
    };
  };

  let controller = makeController();
  let camera = initialCameraState(cameraDef, game.camera as never, game.player.yaw);
  let rules: RuleState = initialRuleState(game.rules);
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
  let animation: PlayerAnimation | null = null;
  let oneShotLeft = 0;
  let hurtThisFrame = false;
  const boosts: Record<BoostKind, { multiplier: number; left: number }> = {
    speed: { multiplier: 1, left: 0 },
    jump: { multiplier: 1, left: 0 },
  };
  const collected: { id: string; tag: string }[] = [];
  const defeated: { id: string; tag: string }[] = [];
  const zonesEntered = new Set<string>();
  const removedIds = new Set<string>();

  // This frame's output and overrides; reset at the start of every step.
  let frameDt = 0;
  let observations: KitFrameObservations;
  let commands: KitCommand[] = [];
  let events: GameEvent[] = [];
  let velocityOverride: Vec3 | null = null;
  let ending: Ending | null = null;

  // Read through functions: parts change these during the frame, out of the compiler's sight.
  const frameEnding = (): Ending | null => ending;
  const frameVelocity = (): Vec3 | null => velocityOverride;

  const emit = (event: GameEvent) => {
    events.push(event);
    goal.onEvent?.(event, emit);
  };
  const remove = (thing: Thing) => {
    thing.removed = true;
    removedIds.add(thing.id);
    commands.push({ type: "remove", id: thing.id });
  };

  const ctx: PlayContext = {
    game,
    get elapsed() {
      return elapsed;
    },
    get dt() {
      return frameDt;
    },
    get player() {
      return observations.player;
    },
    command: (command) => commands.push(command),
    emit,
    addScore: (amount) => {
      score += amount;
    },
    heal: (amount) => {
      health = Math.min(game.player.health, health + amount);
    },
    damage: (amount) => {
      health -= amount;
    },
    hurt: (amount, push) => {
      if (invulnerable > 0 || amount <= 0) return;
      health -= amount;
      invulnerable = INVULNERABLE_TIME;
      hurtThisFrame = true;
      emit({ type: "player.hurt" });
      if (push) velocityOverride = push;
    },
    addLives: (amount) => {
      lives += amount;
    },
    boost: (kind, multiplier, seconds) => {
      boosts[kind] = { multiplier, left: seconds };
    },
    bounce: (velocity) => {
      velocityOverride = velocity;
    },
    collected: (thing) => {
      collected.push({ id: thing.id, tag: thing.tag });
      emit({ type: "pickup.collected", id: thing.id, tag: thing.tag });
    },
    defeated: (thing) => {
      defeated.push({ id: thing.id, tag: thing.tag });
      emit({ type: "enemy.defeated", id: thing.id, tag: thing.tag });
      remove(thing);
    },
    setVisible: (thing, visible) => {
      thing.visible = visible;
      commands.push({ type: "visible", id: thing.id, visible });
    },
    remove,
    find: (target) => [
      ...level.filter((l) => !l.removed && matchesTarget(l, target)),
      ...entities.filter((e) => !e.removed && matchesTarget(e, target)),
    ],
    end: (result, why) => {
      ending ??= { outcome: result, reason: why };
    },
  };

  const countMatching = (list: { id: string; tag: string }[], target: string | undefined) =>
    target === undefined ? list.length : list.filter((t) => matchesTarget(t, target)).length;

  /** Where the player comes back after losing a life. */
  const respawnPoint = (): { position: Vec3; yaw: number } =>
    goal.respawnPoint?.(levelView) ?? { position: game.player.spawn, yaw: game.player.yaw };

  function step(dt: number, input: GameInput, obs: KitFrameObservations): FrameResult {
    if (outcome !== "running") return { commands: [], events: [], outcome };
    dt = Math.min(Math.max(dt, 0), MAX_FRAME_TIME);

    frameDt = dt;
    observations = obs;
    commands = [];
    events = [];
    velocityOverride = null;
    ending = null;
    hurtThisFrame = false;
    const player = obs.player;
    const mid = add(player.position, [0, PLAYER_HEIGHT / 2, 0]);
    let respawn = false;
    const attacked = controllerDef.canAttack && pressed(input, prevInput, "b");

    if (!started) {
      started = true;
      emit({ type: "game.start" });
    }
    elapsed += dt;
    invulnerable = Math.max(0, invulnerable - dt);
    for (const b of Object.values(boosts)) {
      b.left = Math.max(0, b.left - dt);
      if (b.left === 0) b.multiplier = 1;
    }

    // Kinematic level objects (moving platforms), then the entities' own updates.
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
    for (const e of entities) if (!e.removed) e.def.update?.(e as never, ctx);

    if (player.position[1] < game.world.killY) {
      emit({ type: "player.fell" });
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
          ctx.hurt(1, [0, jumpSpeed(1.5, game.world.gravity), 0]);
      }

      // Zones: entering one is an event (the goal may react, e.g. race checkpoints).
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
          emit({ type: "zone.entered", id: l.obj.id, tag: l.obj.tag });
        }
        l.playerInside = inside;
      }

      // Entities touching the player, then the player's attack.
      for (const e of entities) if (e.visible && !e.removed) e.def.touch?.(e as never, ctx);
      if (attacked)
        for (const e of entities) if (e.visible && !e.removed) e.def.hit?.(e as never, ctx);
    }

    // Rules: timers first, then this frame's events in the order they happened. Events the
    // actions cause are not fed back, so rules can't loop.
    const actions: RuleAction[] = [];
    let match = matchTimers(game.rules, rules, elapsed);
    rules = match.state;
    actions.push(...match.actions);
    for (const event of [...events]) {
      match = matchEvent(game.rules, rules, event);
      rules = match.state;
      actions.push(...match.actions);
    }
    for (const action of actions) actionDefs(action).run(action as never, ctx);

    // Out of health or fallen off: lose a life.
    let result = frameEnding();
    if (health <= 0) respawn = true;
    if (respawn) {
      lives -= 1;
      if (lives <= 0) {
        lives = 0;
        result ??= { outcome: "lost", reason: "out of lives" };
      } else {
        health = game.player.health;
        invulnerable = INVULNERABLE_TIME;
      }
    }

    // The player: respawn, or move with the controller.
    let target: Vec3 = player.position;
    if (respawn && !result) {
      const at = respawnPoint();
      controller = makeController();
      facingYaw = at.yaw;
      target = at.position;
      commands.push({ type: "player.teleport", position: at.position, yaw: at.yaw });
      playAnimation("idle", 0);
    } else if (!result) {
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
      const velocity = frameVelocity() ?? r.velocity;
      commands.push({ type: "player.velocity", velocity });
      commands.push({ type: "player.facing", yaw: facingYaw });
      oneShotLeft = Math.max(0, oneShotLeft - dt);
      if (hurtThisFrame) playAnimation("hurt", ONE_SHOT_TIME);
      else if (attacked) playAnimation("attack", ONE_SHOT_TIME);
      else if (oneShotLeft === 0) {
        const airborne = r.jumped || !player.grounded;
        playAnimation(
          airborne
            ? velocity[1] > 0
              ? "jump"
              : "fall"
            : lengthXZ(velocity) > MOVE_SPEED
              ? "move"
              : "idle",
          0,
        );
      }
    }

    // Win or lose.
    const now = result?.outcome ?? goal.evaluate(elapsed);
    if (now !== "running") {
      outcome = now;
      reason = result?.reason ?? (now === "won" ? "goal reached" : "time ran out");
      commands.push({ type: "outcome", outcome: now, reason });
    }

    const cam = stepCamera(
      cameraDef,
      game.camera as never,
      camera,
      { position: target, yaw: facingYaw },
      input,
      dt,
    );
    camera = cam.state;
    commands.push({ type: "camera", ...cam.pose });
    commands.push({ type: "hud", hud: hudState() });

    prevInput = input;
    return { commands, events, outcome };
  }

  /** Ask for a player animation if it isn't already playing. */
  function playAnimation(name: PlayerAnimation, hold: number) {
    oneShotLeft = hold;
    if (name === animation && hold === 0) return;
    animation = name;
    commands.push({ type: "player.animation", name, loop: hold === 0 && name !== "jump" });
  }

  function hudState(): HudState {
    const hud = game.hud;
    const counter = hud.counter;
    return {
      score: hud.score ? score : null,
      health: hud.health ? { current: Math.max(0, health), max: game.player.health } : null,
      lives: hud.lives ? lives : null,
      timeLeft: hud.timer ? goal.timeLeft(elapsed) : null,
      counter: counter
        ? { label: counter.label, value: countMatching(collected, counter.target) }
        : null,
      laps: goal.laps?.() ?? null,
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
      laps: goal.laps?.().done ?? 0,
      collected: collected.map((c) => c.id),
      defeated: defeated.map((d) => d.id),
      zonesEntered: [...zonesEntered],
      removed: [...removedIds],
    }),
  };
}
