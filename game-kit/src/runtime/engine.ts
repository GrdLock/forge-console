/**
 * A running game: takes a validated recipe and, frame by frame, turns input and what the
 * adapter's physics did into commands (see commands.ts). Deterministic: the same recipe,
 * inputs and observations always give the same commands, so the adapter, the auto-test bot
 * and the tests all drive games the same way.
 *
 * The session owns the core of every game (level objects, health, lives, boosts, respawning,
 * rules, the HUD and the outcome) and, from format 2, variables, levels, menus, save data and
 * scripts. Kit parts plug in through their definitions: the player controller, the camera,
 * each entity, each level's goal and the rule actions. It never switches on a part's name.
 */
import { type GameInput, NO_INPUT, pressed } from "../input.ts";
import { type Vec3, add, distance, lengthXZ, moveTowardVec, pointInBox } from "../math/vec3.ts";
import type {
  EntityThing,
  GoalRuntime,
  LevelView,
  MoveContext,
  PlayContext,
  Thing,
} from "../kit/context.ts";
import type { ActionDef, AnyEntityPart } from "../kit/define.ts";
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
import {
  type ActionSettings,
  type Comparison,
  type Condition,
  type Menu,
  type Recipe,
  type Rule,
  type RuleAction,
  isIf,
} from "../recipe/schema.ts";
import { parseScript, stringLiterals } from "../script/parse.ts";
import { runScript } from "../script/run.ts";
import type { BoostKind } from "../schema-helpers.ts";
import type {
  FrameResult,
  GameEvent,
  HudState,
  KitCommand,
  KitFrameObservations,
  Outcome,
  SaveData,
} from "./commands.ts";
import { MAIN_LEVEL, type LevelContent, allLevels, scopedGame } from "./levels.ts";
import {
  type RuleGate,
  type RuleState,
  initialRuleState,
  matchConditions,
  matchEvent,
  matchTimers,
} from "./rules.ts";
import { cleanSaveData } from "./save.ts";
import { type ScriptGame, scriptGlobals } from "./script-host.ts";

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
/** Steps one script run may take, and all script runs in one frame together. */
export const SCRIPT_STEPS_PER_RUN = 5000;
export const SCRIPT_STEPS_PER_FRAME = 20_000;
/** How far the stick must be pushed to move a menu's highlight. */
const MENU_STICK = 0.5;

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
  /** The level the player is in ("main" in a format 1 game). */
  readonly level: string;
  /** The open menu's id, or null. */
  readonly menu: string | null;
  readonly variables: Readonly<Record<string, number>>;
  readonly best: number;
  /** What went wrong in scripts, newest last: "<script>: line L, column C: …". */
  readonly scriptErrors: readonly string[];
}

export interface SessionOptions {
  /** Save data from an earlier play (anything; it is checked, and ignored if broken). */
  readonly saved?: unknown;
}

export interface GameSession {
  /** The recipe with `repeat` expanded: what the adapter builds the scene from. */
  readonly game: ExpandedRecipe;
  step(dt: number, input: GameInput, observations: KitFrameObservations): FrameResult;
  snapshot(): SessionSnapshot;
  /** What this game would save now. */
  saveData(): SaveData;
}

interface LevelRuntime extends Thing {
  readonly obj: ExpandedLevelObject;
  readonly levelId: string;
  position: Vec3;
  pathIndex: number;
  pathDir: 1 | -1;
  playerInside: boolean;
}

interface EntityRuntime extends EntityThing {
  readonly def: AnyEntityPart;
  readonly order: number;
  readonly levelId: string;
}

type Ending = { outcome: "won" | "lost"; reason: string };

function lookup<T>(map: ReadonlyMap<string, T>, name: string, what: string): T {
  const def = map.get(name);
  if (!def) throw new Error(`unknown ${what} "${name}": validate the recipe with the same kit`);
  return def;
}

/** Start a game from a recipe validated by the same registry's kit. */
export function startSession(
  recipe: Recipe,
  registry: Registry,
  options: SessionOptions = {},
): GameSession {
  const game = expandRecipeWith(recipe, registry);
  const view = recipeView(game, registry);
  const controllerDef = lookup(registry.players, game.player.controller.part, "player part");
  const cameraDef = lookup(registry.cameras, game.camera.part, "camera part");
  const actionDef = (action: ActionSettings) => lookup(registry.actions, action.action, "action");

  const levels = allLevels(game);
  const multiLevel = levels.length > 1;
  const level: LevelRuntime[] = levels.flatMap((content) =>
    content.level.map((obj) => ({
      obj,
      levelId: content.id,
      id: obj.id,
      tag: obj.tag,
      position: obj.motion ? obj.motion.path[0]! : obj.position,
      visible: !obj.hidden,
      removed: false,
      pathIndex: 1,
      pathDir: 1 as const,
      playerInside: false,
    })),
  );
  // Sorted once by part priority, then recipe order: every phase runs in this order.
  const entities: EntityRuntime[] = levels
    .flatMap((content) => content.entities.map((entity) => ({ entity, levelId: content.id })))
    .map(({ entity, levelId }, order) => {
      const def = lookup(registry.entities, entity.part, "entity part");
      return {
        def,
        order,
        levelId,
        entity,
        id: entity.id,
        tag: entity.tag,
        visible: !entity.hidden,
        removed: false,
        state: def.init(entity as never),
      };
    })
    .sort((a, b) => (a.def.priority ?? 0) - (b.def.priority ?? 0) || a.order - b.order);
  const levelOf = new Map<Thing, string>([
    ...level.map((l) => [l, l.levelId] as const),
    ...entities.map((e) => [e, e.levelId] as const),
  ]);

  // Each level's goal sees only that level (its pickups, enemies and zones).
  const goals = new Map<string, GoalRuntime | null>(
    levels.map((content) => {
      if (!content.goal) return [content.id, null];
      const def = lookup(registry.goals, content.goal.part, "goal part");
      return [
        content.id,
        def.create(content.goal as never, recipeView(game, registry, content.id)),
      ];
    }),
  );
  const levelViews = new Map<string, LevelView>(
    levels.map((content) => [
      content.id,
      {
        game: scopedGame(game, content),
        level: (id: string) => level.find((l) => l.obj.id === id && l.levelId === content.id),
      },
    ]),
  );

  // Variables, and save data from an earlier play.
  const varDefs = game.variables ?? {};
  const vars = new Map<string, number>();
  const clampVar = (name: string, value: number) => {
    const def = varDefs[name]!;
    return Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, value));
  };
  for (const [name, def] of Object.entries(varDefs)) vars.set(name, def.initial);
  const saveWanted = game.save !== undefined || Object.values(varDefs).some((def) => def.save);
  const saved = saveWanted ? cleanSaveData(options.saved) : null;
  let best = 0;
  let savedLevel: number | null = null;
  if (saved) {
    for (const [name, def] of Object.entries(varDefs))
      if (def.save && saved[name] !== undefined) vars.set(name, clampVar(name, saved[name]));
    if (game.save?.bestScore && saved.best !== undefined) best = saved.best;
    const at = saved.level;
    if (
      game.save?.level &&
      at !== undefined &&
      Number.isInteger(at) &&
      at > 0 &&
      at < levels.length
    )
      savedLevel = at;
  }

  // Scripts are parsed once; the recipe was validated, so they parse.
  const scripts = new Map(
    Object.entries(game.scripts ?? {}).map(([name, source]) => {
      const program = parseScript(source);
      return [name, { program, literals: new Set(stringLiterals(program)) }] as const;
    }),
  );

  let current: LevelContent = levels[0]!;
  let here = level.filter((l) => l.levelId === current.id);
  let hereEntities = entities.filter((e) => e.levelId === current.id);
  let goal = goals.get(current.id) ?? null;
  let levelStart = 0;
  const completedLevels = new Set<string>();

  const makeController = (yaw: number) => {
    let state = controllerDef.init(yaw);
    return (input: GameInput, ctx: MoveContext, dt: number) => {
      const r = controllerDef.step(game.player.controller as never, state, input, ctx, dt);
      state = r.state;
      return r;
    };
  };

  let controller = makeController(game.player.yaw);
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
  let menu: { def: Menu; selected: number } | null = null;
  let pendingLevel: string | null = savedLevel !== null ? levels[savedLevel]!.id : null;
  /** Events for next frame's rules (level changes happen after this frame's rules ran). */
  const queued: GameEvent[] =
    multiLevel && pendingLevel === null
      ? [{ type: "level.started", id: MAIN_LEVEL, tag: MAIN_LEVEL }]
      : [];
  const scriptErrors: string[] = [];
  let scriptSteps = SCRIPT_STEPS_PER_FRAME;
  let seed = 0x9e3779b9;

  // This frame's output and overrides; reset at the start of every step.
  let frameDt = 0;
  let observations: KitFrameObservations;
  let commands: KitCommand[] = [];
  let events: GameEvent[] = [];
  let velocityOverride: Vec3 | null = null;
  let ending: Ending | null = null;
  let currentEvent: GameEvent | null = null;

  // Read through functions: parts change these during the frame, out of the compiler's sight.
  const frameEnding = (): Ending | null => ending;
  const frameVelocity = (): Vec3 | null => velocityOverride;

  const emit = (event: GameEvent) => {
    events.push(event);
    goal?.onEvent?.(event, emit);
  };
  const isHere = (thing: Thing) => levelOf.get(thing) === current.id;
  const remove = (thing: Thing) => {
    thing.removed = true;
    removedIds.add(thing.id);
    if (isHere(thing)) commands.push({ type: "remove", id: thing.id });
  };

  const getVar = (name: string): number => {
    switch (name) {
      case "score":
        return score;
      case "health":
        return health;
      case "lives":
        return lives;
      case "time":
        return elapsed;
      case "best":
        return best;
    }
    const value = vars.get(name);
    if (value === undefined) throw new Error(`"${name}" isn't in variables`);
    return value;
  };
  const setVar = (name: string, value: number) => {
    if (!vars.has(name)) throw new Error(`"${name}" isn't in variables`);
    if (!Number.isFinite(value))
      throw new Error(`variables hold numbers; ${name} can't be ${value}`);
    vars.set(name, clampVar(name, value));
  };
  const compare = (c: Comparison): boolean => {
    const v = getVar(c.var);
    switch (c.op) {
      case "==":
        return v === c.value;
      case "!=":
        return v !== c.value;
      case "<":
        return v < c.value;
      case "<=":
        return v <= c.value;
      case ">":
        return v > c.value;
      case ">=":
        return v >= c.value;
    }
  };
  const term = (t: Comparison | { not: Comparison }) => ("not" in t ? !compare(t.not) : compare(t));
  const holds = (c: Condition): boolean =>
    "all" in c ? c.all.every(term) : "any" in c ? c.any.some(term) : term(c);
  const gate: RuleGate = (rule: Rule) =>
    (rule.when.level === undefined || rule.when.level === current.id) &&
    (rule.when.if === undefined || holds(rule.when.if));

  const fill = (text: string) =>
    text.replace(/\{([a-z][a-zA-Z0-9]{0,23})\}/g, (whole, name: string) =>
      vars.has(name) || ["score", "health", "lives", "best"].includes(name)
        ? String(Math.round(getVar(name) * 100) / 100)
        : whole,
    );

  const saveData = (): SaveData => {
    const data: Record<string, number> = {};
    for (const [name, def] of Object.entries(varDefs)) if (def.save) data[name] = vars.get(name)!;
    if (game.save?.bestScore) data.best = Math.max(best, score);
    if (game.save?.level && savedLevel !== null) data.level = savedLevel;
    return data;
  };
  const sendSave = () => commands.push({ type: "save", data: saveData() });

  const menuEnabled = (o: Menu["options"][number]) => o.if === undefined || holds(o.if);
  const showMenu = () => {
    if (!menu) return;
    const { def, selected } = menu;
    commands.push({
      type: "menu",
      id: def.id,
      title: fill(def.title),
      text: def.text === undefined ? null : fill(def.text),
      options: def.options.map((o) => ({ label: fill(o.label), enabled: menuEnabled(o) })),
      selected,
    });
  };

  const runItems = (items: readonly ActionSettings[], event: GameEvent | null) => {
    for (const item of items) {
      if (isIf(item)) runItems(holds(item.test) ? item.then : (item.else ?? []), event);
      else {
        currentEvent = event;
        actionDef(item).run(item as never, ctx);
      }
    }
  };

  const scriptGame: ScriptGame = {
    number: (name) => getVar(name),
    get level() {
      return current.id;
    },
    get event() {
      return currentEvent;
    },
    get player() {
      return { position: observations.player.position, grounded: observations.player.grounded };
    },
    hasVar: (name) => vars.has(name),
    getVar,
    setVar,
    random: () => {
      // mulberry32: the same numbers every play, so games stay deterministic.
      seed = (seed + 0x6d2b79f5) | 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    run: (def: ActionDef, action) => def.run(action as never, ctx),
  };
  let runningLiterals: ReadonlySet<string> = new Set();
  const globals = scriptGlobals(
    registry,
    view,
    () => scriptGame,
    () => runningLiterals,
  );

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
      if (isHere(thing)) commands.push({ type: "visible", id: thing.id, visible });
    },
    remove,
    find: (target) => [
      ...level.filter((l) => !l.removed && matchesTarget(l, target)),
      ...entities.filter((e) => !e.removed && matchesTarget(e, target)),
    ],
    end: (result, why) => {
      ending ??= { outcome: result, reason: why };
    },
    get level() {
      return current.id;
    },
    get event() {
      return currentEvent;
    },
    getVar,
    setVar,
    gotoLevel: (id) => {
      if (!levels.some((l) => l.id === id)) throw new Error(`"${id}" isn't a level`);
      pendingLevel = id;
    },
    openMenu: (id) => {
      const def = game.menus?.find((m) => m.id === id);
      if (!def) throw new Error(`"${id}" isn't a menu`);
      menu = { def, selected: def.options.findIndex(menuEnabled) };
      showMenu();
    },
    save: sendSave,
    runScript: (name) => {
      const script = scripts.get(name);
      if (!script) throw new Error(`"${name}" isn't a script`);
      const budget = { steps: Math.min(SCRIPT_STEPS_PER_RUN, scriptSteps) };
      const before = budget.steps;
      const outer = runningLiterals;
      const event = currentEvent;
      runningLiterals = script.literals;
      try {
        runScript(script.program, globals, budget);
      } catch (e) {
        scriptErrors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
        emit({ type: "script.error", id: name, tag: name });
      } finally {
        runningLiterals = outer;
        currentEvent = event;
        scriptSteps -= before - Math.max(0, budget.steps);
      }
    },
    fill,
  };

  const countMatching = (list: { id: string; tag: string }[], target: string | undefined) =>
    target === undefined ? list.length : list.filter((t) => matchesTarget(t, target)).length;

  /** Where the player comes back after losing a life. */
  const respawnPoint = (): { position: Vec3; yaw: number } =>
    goal?.respawnPoint?.(levelViews.get(current.id)!) ?? {
      position: current.spawn,
      yaw: current.yaw,
    };

  /** Leave the current level for another: swap the scene, put the player at its start. */
  function enterLevel(id: string): { position: Vec3; yaw: number } {
    const from = current.id;
    current = levels.find((l) => l.id === id)!;
    here = level.filter((l) => l.levelId === id);
    hereEntities = entities.filter((e) => e.levelId === id);
    goal = goals.get(id) ?? null;
    levelStart = elapsed;
    commands.push({ type: "level.unload", id: from }, { type: "level.load", id });
    // The adapter builds a level as written; bring it up to date with what rules changed.
    for (const l of here) {
      l.playerInside = false;
      if (l.removed) commands.push({ type: "remove", id: l.id });
      else if (l.visible === l.obj.hidden)
        commands.push({ type: "visible", id: l.id, visible: l.visible });
    }
    for (const e of hereEntities) {
      if (e.removed) commands.push({ type: "remove", id: e.id });
      else if (e.visible === e.entity.hidden)
        commands.push({ type: "visible", id: e.id, visible: e.visible });
    }
    controller = makeController(current.yaw);
    facingYaw = current.yaw;
    commands.push({ type: "player.teleport", position: current.spawn, yaw: current.yaw });
    playAnimation("idle", 0);
    queued.push({ type: "level.started", id, tag: id });
    return { position: current.spawn, yaw: current.yaw };
  }

  /**
   * The end of every frame: win, lose or change level; then the camera and the HUD. Returns
   * the frame's result.
   */
  function finishFrame(input: GameInput, target: Vec3, result: Ending | null): FrameResult {
    // Win or lose. A level's goal met with a next level goes there instead of winning.
    let now = result?.outcome ?? goal?.evaluate(elapsed - levelStart) ?? "running";
    if (now === "won" && !result && current.next !== undefined) {
      now = "running";
      if (!completedLevels.has(current.id)) {
        completedLevels.add(current.id);
        queued.push({ type: "level.completed", id: current.id, tag: current.id });
        pendingLevel ??= current.next;
        const index = levels.findIndex((l) => l.id === current.next);
        savedLevel = Math.max(savedLevel ?? 0, index);
      }
    }
    if (now !== "running") {
      outcome = now;
      reason = result?.reason ?? (now === "won" ? "goal reached" : "time ran out");
      commands.push({ type: "outcome", outcome: now, reason });
      if (saveWanted) sendSave();
    } else if (pendingLevel !== null) {
      const completed = queued.some((e) => e.type === "level.completed");
      target = enterLevel(pendingLevel).position;
      pendingLevel = null;
      if (completed && saveWanted) sendSave();
    }

    const cam = stepCamera(
      cameraDef,
      game.camera as never,
      camera,
      { position: target, yaw: facingYaw },
      menu ? NO_INPUT : input,
      frameDt,
    );
    camera = cam.state;
    commands.push({ type: "camera", ...cam.pose });
    commands.push({ type: "hud", hud: hudState() });

    prevInput = input;
    return { commands, events, outcome };
  }

  /** A frame with a menu open: play is paused; the stick moves the highlight, A picks. */
  function menuStep(input: GameInput): FrameResult {
    const open = menu!;
    const options = open.def.options;
    const dir = (i: GameInput) => (i.stick.y > MENU_STICK ? -1 : i.stick.y < -MENU_STICK ? 1 : 0);
    const move = dir(input);
    if (move !== 0 && move !== dir(prevInput) && open.selected >= 0) {
      for (let k = 1; k <= options.length; k++) {
        const next = (open.selected + move * k + options.length * k) % options.length;
        if (menuEnabled(options[next]!)) {
          if (next !== open.selected) {
            open.selected = next;
            showMenu();
          }
          break;
        }
      }
    }
    commands.push({ type: "player.velocity", velocity: [0, 0, 0] });
    const choice = options[open.selected];
    if (pressed(input, prevInput, "a") && choice && menuEnabled(choice)) {
      menu = null;
      commands.push({ type: "menu.close" });
      runItems(choice.do, null);
    }
    return finishFrame(input, observations.player.position, frameEnding());
  }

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
    currentEvent = null;
    scriptSteps = SCRIPT_STEPS_PER_FRAME;
    if (menu) return menuStep(input);

    const player = obs.player;
    const mid = add(player.position, [0, PLAYER_HEIGHT / 2, 0]);
    let respawn = false;
    const attacked = controllerDef.canAttack && pressed(input, prevInput, "b");

    if (!started) {
      started = true;
      emit({ type: "game.start" });
    }
    for (const event of queued.splice(0)) emit(event);
    elapsed += dt;
    invulnerable = Math.max(0, invulnerable - dt);
    for (const b of Object.values(boosts)) {
      b.left = Math.max(0, b.left - dt);
      if (b.left === 0) b.multiplier = 1;
    }

    // Kinematic level objects (moving platforms), then the entities' own updates.
    for (const l of here) {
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
    for (const e of hereEntities) if (!e.removed) e.def.update?.(e as never, ctx);

    if (player.position[1] < game.world.killY) {
      emit({ type: "player.fell" });
      respawn = true;
    } else {
      // Hazards hurt on touch and bounce the player up.
      for (const l of here) {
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
      for (const l of here) {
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
      for (const e of hereEntities) if (e.visible && !e.removed) e.def.touch?.(e as never, ctx);
      if (attacked)
        for (const e of hereEntities) if (e.visible && !e.removed) e.def.hit?.(e as never, ctx);
    }

    // Rules: timers and conditions first, then this frame's events in the order they
    // happened. Events the actions cause are not fed back, so rules can't loop.
    const actions: { items: readonly RuleAction[]; event: GameEvent | null }[] = [];
    let match = matchTimers(game.rules, rules, elapsed, gate);
    rules = match.state;
    actions.push({ items: match.actions, event: null });
    match = matchConditions(game.rules, rules, gate);
    rules = match.state;
    actions.push({ items: match.actions, event: null });
    for (const event of [...events]) {
      match = matchEvent(game.rules, rules, event, gate);
      rules = match.state;
      actions.push({ items: match.actions, event });
    }
    for (const { items, event } of actions) runItems(items, event);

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
      controller = makeController(current.yaw);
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
      const velocity = menu ? ([0, 0, 0] as Vec3) : (frameVelocity() ?? r.velocity);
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

    return finishFrame(input, target, result);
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
    const state: HudState = {
      score: hud.score ? score : null,
      health: hud.health ? { current: Math.max(0, health), max: game.player.health } : null,
      lives: hud.lives ? lives : null,
      timeLeft: hud.timer ? (goal?.timeLeft(elapsed - levelStart) ?? null) : null,
      counter: counter
        ? { label: counter.label, value: countMatching(collected, counter.target) }
        : null,
      laps: goal?.laps?.() ?? null,
    };
    if (!hud.variables?.length) return state;
    return {
      ...state,
      variables: hud.variables.map((v) => ({ label: v.label, value: vars.get(v.var) ?? 0 })),
    };
  }

  return {
    game,
    step,
    saveData,
    snapshot: () => ({
      elapsed,
      outcome,
      reason,
      score,
      health,
      lives,
      laps: goal?.laps?.().done ?? 0,
      collected: collected.map((c) => c.id),
      defeated: defeated.map((d) => d.id),
      zonesEntered: [...zonesEntered],
      removed: [...removedIds],
      level: current.id,
      menu: menu?.def.id ?? null,
      variables: Object.fromEntries(vars),
      best: Math.max(best, score),
      scriptErrors: [...scriptErrors],
    }),
  };
}
