/**
 * A running game: the kit session, the Babylon scene and the loop between them.
 *
 * Every fixed tick (60 per second): observe the player and the physics objects, call
 * `session.step`, carry out the commands, move the player, step Havok. Rendering happens
 * once per screen frame, after however many ticks fit (at most 5, so a stall can't spiral).
 * `stepFrame` runs one tick without rendering, for tests and the auto-test bot.
 */
import {
  type ExpandedRecipe,
  type FrameResult,
  type GameInput,
  type GameSession,
  type HudState,
  type KitCommand,
  type KitFrameObservations,
  MAIN_LEVEL,
  NO_INPUT,
  type Outcome,
  type Recipe,
  type Vec3,
  createSession,
  levelContent,
  pressed,
} from "@forge/game-kit";
import { type Animated, animate } from "./animation.ts";
import { NO_SOUND, type SoundPlayer } from "./audio.ts";
import { type AbstractEngine, FreeCamera, Scene, type TransformNode, Vector3 } from "./babylon.ts";
import { type CommandTarget, applyCommand } from "./commands.ts";
import { type Hud, NO_HUD } from "./hud.ts";
import type { InputSource } from "./input/browser-input.ts";
import { type Havok, attachPhysics, stepPhysics } from "./physics/havok.ts";
import { PhysicsObjects } from "./physics/objects.ts";
import { type PlayerBody, createPlayerBody } from "./physics/player-body.ts";
import { type AssetResolver, NO_ASSETS, buildPlayer } from "./world/actors.ts";
import { DEG, toVector } from "./world/convert.ts";
import { Level } from "./world/level.ts";
import { Materials } from "./world/materials.ts";
import { applySky } from "./world/sky.ts";

/** Length of one tick, seconds. */
export const TICK = 1 / 60;
/** Most ticks run before one render; beyond that the game slows down instead of stalling. */
export const MAX_TICKS_PER_FRAME = 5;

export interface GameOptions {
  /** A Babylon engine on the game's canvas (or a NullEngine in tests). */
  readonly engine: AbstractEngine;
  /** A recipe validated with `validateRecipe`. */
  readonly recipe: Recipe;
  readonly havok: Havok;
  /** Where input comes from when the game runs its own loop (`run`). */
  readonly input?: InputSource;
  readonly hud?: Hud;
  readonly sound?: SoundPlayer;
  readonly assets?: AssetResolver;
  /** Called after every tick with what happened. */
  readonly onFrame?: (result: FrameResult) => void;
}

export interface RunningGame {
  readonly scene: Scene;
  readonly session: GameSession;
  readonly game: ExpandedRecipe;
  /** Run one tick with this input (no rendering). */
  stepFrame(input?: GameInput): FrameResult;
  /** Start the render loop, reading input from `options.input`. */
  run(): void;
  /** Stop the render loop. */
  stop(): void;
  readonly paused: boolean;
  pause(): void;
  resume(): void;
  /** Start the same recipe again from the beginning. */
  restart(): void;
  /** What the kit was told last tick. */
  readonly lastObservations: KitFrameObservations | null;
  /** The id of the level in the scene, or null after `level.unload`. */
  readonly levelId: string | null;
  /** Carry out a command as if the kit had sent it (tests and tools). */
  apply(command: KitCommand): void;
  /** Put the player's feet somewhere, standing still (tests and the auto-test bot). */
  placePlayer(feet: Vec3): void;
  /** A level object or entity's scene node, for tests and tools. */
  node(id: string): TransformNode | undefined;
  readonly player: { readonly feet: Vec3; readonly animation: string | null; readonly yaw: number };
  dispose(): void;
}

interface World {
  readonly session: GameSession;
  readonly materials: Materials;
  level: Level | null;
  readonly body: PlayerBody;
  readonly playerRoot: TransformNode;
  readonly playerAnim: Animated;
  readonly anims: Map<string, Animated>;
  readonly objects: PhysicsObjects;
  outcome: Outcome;
  lastHud: HudState | null;
}

export function createGame(options: GameOptions): RunningGame {
  const { engine, recipe, havok } = options;
  const hud = options.hud ?? NO_HUD;
  const sound = options.sound ?? NO_SOUND;
  const assets = options.assets ?? NO_ASSETS;

  const scene = new Scene(engine);
  const camera = new FreeCamera("camera", new Vector3(0, 5, -10), scene);
  camera.minZ = 0.1;
  camera.maxZ = 1000;
  camera.inputs.clear();

  let world: World;
  let lastObservations: KitFrameObservations | null = null;
  let prevInput: GameInput = NO_INPUT;
  let prevStart = false;
  let paused = false;
  let running = false;
  let accumulator = 0;

  function build(): World {
    const session = createSession(recipe);
    const game = session.game;
    applySky(scene, game.world.sky);
    attachPhysics(scene, havok, game.world.gravity);
    const materials = new Materials(scene);
    const content = levelContent(game, MAIN_LEVEL)!;
    const level = new Level(content, scene, materials, assets);
    const body = createPlayerBody(scene, content.spawn);
    const player = buildPlayer(scene, materials, assets, game.player.model);
    player.root.position = toVector(content.spawn);
    player.root.rotation.y = content.yaw * DEG;
    const w: World = {
      session,
      materials,
      level,
      body,
      playerRoot: player.root,
      playerAnim: animate(player.model),
      anims: new Map(),
      objects: new PhysicsObjects(scene, materials, (b) => w.level?.idOfBody(b)),
      outcome: "running",
      lastHud: null,
    };
    hud.reset();
    sound.music(game.world.music);
    return w;
  }

  function teardown(w: World): void {
    w.objects.dispose();
    w.level?.dispose();
    w.body.dispose();
    w.playerRoot.dispose(false, false);
    w.materials.dispose();
    scene.lights.slice().forEach((l) => l.dispose());
    scene.disablePhysicsEngine();
  }

  const animOf = (id: string): Animated | undefined => {
    const existing = world.anims.get(id);
    if (existing) return existing;
    const model = world.level?.things.get(id)?.node.getChildren()[0] as TransformNode | undefined;
    if (!model) return undefined;
    const a = animate(model);
    world.anims.set(id, a);
    return a;
  };

  const target: CommandTarget = {
    playerVelocity: (v) => world.body.setVelocity(v),
    playerFacing: (yaw) => {
      world.playerRoot.rotation.y = yaw * DEG;
    },
    playerTeleport: (position, yaw) => {
      world.body.teleport(position);
      world.playerRoot.position = toVector(position);
      world.playerRoot.rotation.y = yaw * DEG;
    },
    playerAnimation: (name, loop) => world.playerAnim.play(name, loop),
    move: (id, position, yaw) => world.level?.move(id, position, yaw),
    visible: (id, visible) => {
      if (world.objects.has(id)) world.objects.setVisible(id, visible);
      else world.level?.setVisible(id, visible);
    },
    remove: (id) => {
      world.anims.delete(id);
      if (world.objects.has(id)) world.objects.remove(id);
      else world.level?.remove(id);
    },
    animation: (id, name, loop) => animOf(id)?.play(name, loop),
    camera: (position, lookAt, fov) => {
      camera.position = toVector(position);
      camera.setTarget(toVector(lookAt));
      camera.fov = fov * DEG;
    },
    sound: (s) => sound.play(s),
    message: (text, seconds) => hud.message(text, seconds),
    hud: (h) => {
      world.lastHud = h;
      hud.show(h);
    },
    outcome: (outcome, reason) => {
      world.outcome = outcome;
      hud.outcome(outcome, reason);
    },
    physicsSpawn: (c) => world.objects.spawn(c),
    physicsPush: (c) => world.objects.push(c),
    levelLoad: (id) => {
      const content = levelContent(world.session.game, id);
      if (!content) return;
      target.levelUnload(world.level?.id ?? id);
      world.level = new Level(content, scene, world.materials, assets);
      target.playerTeleport(content.spawn, content.yaw);
    },
    levelUnload: (id) => {
      if (world.level?.id !== id) return;
      world.objects.dispose();
      world.anims.clear();
      world.level.dispose();
      world.level = null;
    },
  };

  function stepFrame(input: GameInput = NO_INPUT): FrameResult {
    const physics = world.objects.observe(world.body.feet);
    const observations: KitFrameObservations = {
      player: world.body.observe(TICK),
      ...(physics ? { physics } : {}),
    };
    lastObservations = observations;
    const result = world.session.step(TICK, input, observations);
    for (const c of result.commands) applyCommand(target, c);
    world.body.step(TICK, world.level?.carry(world.body.feet));
    world.level?.settle();
    stepPhysics(scene, TICK);
    world.playerRoot.position = toVector(world.body.feet);
    options.onFrame?.(result);
    return result;
  }

  function animateFrame(dt: number): void {
    world.level?.animate(dt);
    world.playerAnim.update(dt);
    for (const a of world.anims.values()) a.update(dt);
    hud.update(dt);
  }

  function frame(): void {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.25);
    const input = options.input?.read() ?? NO_INPUT;
    const start = options.input?.start ?? false;
    if (start && !prevStart && world.outcome === "running") paused = !paused;
    prevStart = start;
    if (world.outcome !== "running" && pressed(input, prevInput, "a")) game.restart();
    else if (!paused && world.outcome === "running") {
      accumulator += dt;
      let ticks = 0;
      while (accumulator >= TICK && ticks < MAX_TICKS_PER_FRAME) {
        stepFrame(input);
        accumulator -= TICK;
        ticks++;
      }
      if (ticks === MAX_TICKS_PER_FRAME) accumulator = 0;
    }
    prevInput = input;
    animateFrame(dt);
    scene.render();
  }

  world = build();

  const game: RunningGame = {
    scene,
    get session() {
      return world.session;
    },
    get game() {
      return world.session.game;
    },
    stepFrame,
    run() {
      if (running) return;
      running = true;
      engine.runRenderLoop(frame);
    },
    stop() {
      running = false;
      engine.stopRenderLoop(frame);
    },
    get paused() {
      return paused;
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    restart() {
      teardown(world);
      world = build();
      lastObservations = null;
      accumulator = 0;
      paused = false;
    },
    get lastObservations() {
      return lastObservations;
    },
    get levelId() {
      return world.level?.id ?? null;
    },
    apply: (command) => applyCommand(target, command),
    placePlayer: (feet) => target.playerTeleport(feet, world.playerRoot.rotation.y / DEG),
    node: (id) => world.level?.things.get(id)?.node,
    get player() {
      return {
        feet: world.body.feet,
        animation: world.playerAnim.current,
        yaw: world.playerRoot.rotation.y / DEG,
      };
    },
    dispose() {
      game.stop();
      teardown(world);
      sound.dispose();
      hud.dispose();
      options.input?.dispose();
      scene.dispose();
    },
  };
  return game;
}
