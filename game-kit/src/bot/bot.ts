/**
 * The auto-test bot. Every game the AI makes is played by it before anyone sees it. It looks
 * for four things:
 *
 * - **crash**: the game throws, or sends a command with a broken number (NaN, Infinity).
 * - **unsafe-start**: the player doesn't land on anything, or the game is won or lost in the
 *   first seconds while the player stands still.
 * - **unwinnable**: the game can't be won from the start: what the goal needs can't be
 *   reached (see reach.ts), stays hidden, or is too far away for the time limit; or the bot
 *   played everything it could reach and the goal was never met.
 * - **softlock**: the game is still running but can no longer be won: things the goal needs
 *   were removed, or the player can get stuck somewhere with no way back and nothing to fall
 *   off.
 *
 * A script that fails (a mistake, or running out of steps) counts as a crash, and a menu with
 * nothing to pick as a softlock.
 *
 * The bot moves by putting the player where it wants to be (faster than any player), but
 * only to places the reach map says a player could get to. It plays every level it gets to,
 * one at a time, and picks menu options in turn. It is deterministic and engine-neutral: it
 * plays through a `BotDriver`, the fake world by default.
 */
import { type GameInput, NO_INPUT, makeInput } from "../input.ts";
import { defaultKit } from "../kit/builtin.ts";
import type { Kit } from "../kit/create-kit.ts";
import type { GoalNeeds, Movement } from "../kit/define.ts";
import { type Vec3, distance } from "../math/vec3.ts";
import type { ExpandedEntity, ExpandedLevelObject, ExpandedRecipe } from "../recipe/expand.ts";
import { recipeItems } from "../recipe/items.ts";
import type { Recipe } from "../recipe/schema.ts";
import type { FrameResult, KitCommand } from "../runtime/commands.ts";
import { MAIN_LEVEL, allLevels } from "../runtime/levels.ts";
import { parseScript, stringLiterals } from "../script/parse.ts";
import { recipeView } from "../kit/view.ts";
import { BOT_FPS, type BotDriver, type DriverFactory, fakeWorldDriver } from "./driver.ts";
import { type ReachMap, type ReachTarget, buildReachMap } from "./reach.ts";

export type FindingKind = "crash" | "unsafe-start" | "unwinnable" | "softlock";

export interface Finding {
  readonly kind: FindingKind;
  /** Plain words for the AI (and the person reading the benchmark report). */
  readonly message: string;
}

export interface BotReport {
  /** True when there are no findings. Notes don't count. */
  readonly ok: boolean;
  /** What makes the game broken; the AI must fix these. */
  readonly findings: Finding[];
  /** Things worth a look that may be fine, e.g. the bot lost all its lives. */
  readonly notes: string[];
  readonly stats: {
    /** Frames the bot played in all. */
    readonly frames: number;
    /** How the bot's playthrough ended. */
    readonly outcome: "won" | "lost" | "running" | "not played";
    /** Seconds into the game when the bot won. */
    readonly wonAt: number | null;
    /** Size of the reach map. */
    readonly areas: number;
  };
}

export interface AutoTestOptions {
  readonly kit?: Kit;
  /** How the bot plays; the fake world by default. */
  readonly driver?: DriverFactory;
}

/** How long the player stands still before the start counts as safe, seconds. */
export const IDLE_SECONDS = 10;
const MAX_ROUNDS = 40;
/** Longest the bot waits for timers or a survive goal, seconds. */
const MAX_WAIT = 600;
/** A route this much longer than the time limit allows (at top speed) can't be done. */
const ROUTE_SLACK = 0.8;
/** Walker assumed for a player part that doesn't describe its movement. */
const WALKER: Movement = { speed: 5, jumpHeight: 0 };
/** Frames the bot gives a menu before calling it stuck. */
const MENU_FRAMES = 120;

/** Stops the bot with a finding. */
class BotStop extends Error {
  readonly finding: Finding;
  constructor(finding: Finding) {
    super(finding.message);
    this.finding = finding;
  }
}
const crash = (message: string) => new BotStop({ kind: "crash", message });

const fmt = (v: Vec3) => `[${v.map((n) => Math.round(n * 10) / 10).join(", ")}]`;

/** Test a recipe that the kit's `validate` accepted. */
export function autoTest(recipe: Recipe, options: AutoTestOptions = {}): BotReport {
  const kit = options.kit ?? defaultKit;
  const start = options.driver ?? fakeWorldDriver(kit);
  const findings: Finding[] = [];
  const notes: string[] = [];
  let frames = 0;
  let outcome: BotReport["stats"]["outcome"] = "not played";
  let wonAt: number | null = null;
  let areas = 0;

  const drivers: BotDriver[] = [];
  /**
   * A driver whose every frame is counted and checked for broken numbers and failed scripts,
   * and which works any open menu itself.
   */
  const drive = (): BotDriver => {
    const d = start(recipe);
    drivers.push(d);
    const menus = menuPicker();
    return {
      session: d.session,
      place: (feet) => d.place(feet),
      get player() {
        return d.player;
      },
      step(input) {
        const r = d.step(menus.input() ?? input);
        frames++;
        const bad = brokenNumber(r);
        if (bad) throw crash(`the game sent a broken number in a ${bad} command`);
        if (r.events.some((e) => e.type === "script.error"))
          throw crash(`a script failed: ${d.session.snapshot().scriptErrors.at(-1) ?? "unknown"}`);
        menus.watch(r.commands);
        return r;
      },
    };
  };

  try {
    const game = kit.expand(recipe);
    const plans = allLevels(game).map((l) => makePlan(game, kit, l.id));
    const plan = plans[0]!;
    areas = plans.reduce((n, p) => n + p.map.areas, 0);
    checkStart(drive(), plan, findings);
    for (const p of plans) if (findings.length === 0) checkPaper(p, findings);
    if (findings.length === 0) {
      const play = playThrough(drive(), plans);
      outcome = play.outcome;
      wonAt = play.wonAt;
      findings.push(...play.findings);
      notes.push(...play.notes);
    }
  } catch (e) {
    findings.push(
      e instanceof BotStop
        ? e.finding
        : {
            kind: "crash",
            message: `the game crashed: ${e instanceof Error ? e.message : String(e)}`,
          },
    );
  }
  for (const d of drivers) d.dispose?.();
  return { ok: findings.length === 0, findings, notes, stats: { frames, outcome, wonAt, areas } };
}

/**
 * Works menus: picks each menu's options in turn, one per time it opens (so a shop is
 * tried with each choice), moving the highlight with the stick and pressing A, with a
 * neutral frame between presses.
 */
function menuPicker() {
  let open: Extract<KitCommand, { type: "menu" }> | null = null;
  let want = -1;
  let rest = false;
  let waited = 0;
  const opened = new Map<string, number>();
  return {
    input(): GameInput | null {
      if (!open) return null;
      if (want < 0 || ++waited > MENU_FRAMES)
        throw new BotStop({
          kind: "softlock",
          message: `menu "${open.id}" can't be left: none of its options can be picked when it opens. Give it an option without a condition`,
        });
      rest = !rest;
      if (!rest || want < 0) return NO_INPUT;
      if (open.selected !== want) return makeInput({ stick: { x: 0, y: -1 } });
      return makeInput({ a: true });
    },
    watch(commands: readonly KitCommand[]) {
      for (const c of commands) {
        if (c.type === "menu.close") open = null;
        if (c.type !== "menu") continue;
        if (open?.id !== c.id) {
          const n = opened.get(c.id) ?? 0;
          opened.set(c.id, n + 1);
          const enabled = c.options.flatMap((o, i) => (o.enabled ? [i] : []));
          want = enabled.length ? enabled[n % enabled.length]! : -1;
          waited = 0;
        }
        open = c;
      }
    },
  };
}

/** The first command type with a NaN or infinite number in it, if any. */
function brokenNumber(result: FrameResult): string | null {
  const bad = (v: unknown): boolean => {
    if (typeof v === "number") return !Number.isFinite(v);
    if (Array.isArray(v)) return v.some(bad);
    if (typeof v === "object" && v !== null) return Object.values(v).some(bad);
    return false;
  };
  for (const c of result.commands) if (bad(c)) return c.type;
  return null;
}

/** What the bot knows about one level of a game before playing it. */
interface Plan {
  /** The game as the level sees it (its things, spawn and goal in the top-level places). */
  readonly game: ExpandedRecipe;
  readonly levelId: string;
  readonly kit: Kit;
  readonly movement: Movement;
  readonly needs: GoalNeeds;
  /** Ids (and tags) that a rule can show, hide or remove. */
  readonly showable: ReadonlySet<string>;
  readonly removable: ReadonlySet<string>;
  /** The map in the most open world: everything that may appear does, walls that may go are gone. */
  readonly map: ReachMap;
  readonly spawnArea: number | null;
}

function makePlan(whole: ExpandedRecipe, kit: Kit, levelId: string = MAIN_LEVEL): Plan {
  const { registry } = kit;
  const view = recipeView(whole, registry, levelId);
  const game = view.game;
  const player = registry.players.get(game.player.controller.part);
  const base = player?.movement?.(game.player.controller as never) ?? WALKER;
  let speed = 1;
  let jump = 1;
  // Boosts carry over between levels, so any level's count.
  for (const e of allLevels(whole).flatMap((l) => l.entities)) {
    const b = registry.entities.get(e.part)?.traits?.boost?.(e as never);
    if (b?.speed) speed = Math.max(speed, b.speed);
    if (b?.jump) jump = Math.max(jump, b.jump);
  }
  const movement = { speed: base.speed * speed, jumpHeight: base.jumpHeight * jump };

  const showable = new Set<string>();
  const removable = new Set<string>();
  for (const { action } of recipeItems(whole).actions) {
    const def = registry.actions.get(action.action);
    if (!def?.changes) continue;
    for (const field of def.targets ?? []) {
      const target = (action as unknown as Record<string, unknown>)[field];
      if (typeof target !== "string") continue;
      if (def.changes === "show") showable.add(target);
      else removable.add(target);
    }
  }
  // A script may show or remove anything it names.
  for (const source of Object.values(whole.scripts ?? {}))
    for (const text of stringLiterals(parseScript(source)))
      if (view.known(text)) {
        showable.add(text);
        removable.add(text);
      }
  const named = (set: ReadonlySet<string>, thing: { id: string; tag: string }) =>
    set.has(thing.id) || set.has(thing.tag);

  const goal = allLevels(whole).find((l) => l.id === levelId)?.goal;
  const goalDef = goal && registry.goals.get(goal.part);
  const needs = (goal && goalDef?.needs?.(goal as never, view)) ?? { things: [] };

  const solids = game.level.filter((o) => o.role === "solid" && (!o.hidden || named(showable, o)));
  const passable = new Set(solids.filter((o) => named(removable, o)).map((o) => o.id));
  const map = buildReachMap(solids, movement, game.world.gravity, passable);
  return {
    game,
    levelId,
    kit,
    movement,
    needs,
    showable,
    removable,
    map,
    spawnArea: map.areaAt(game.player.spawn),
  };
}

/** The box the player must touch to collect, defeat or enter a thing, or null if unknown. */
function targetsOf(game: ExpandedRecipe, id: string): ReachTarget[] {
  const obj = game.level.find((o) => o.id === id);
  if (obj) return [{ center: obj.position, size: obj.size, yaw: obj.rotation[1] }];
  const e = game.entities.find((x) => x.id === id);
  if (!e) return [];
  const box = (p: Vec3): ReachTarget => ({
    center: [p[0], p[1] + e.scale / 2, p[2]],
    size: [e.scale, e.scale, e.scale],
  });
  const path = (e as unknown as { path?: readonly Vec3[] }).path;
  return [...(e.position ? [box(e.position)] : []), ...(path ?? []).map(box)];
}

const thingOf = (
  game: ExpandedRecipe,
  id: string,
): ExpandedEntity | ExpandedLevelObject | undefined =>
  game.level.find((o) => o.id === id) ?? game.entities.find((e) => e.id === id);

function checkStart(d: BotDriver, plan: Plan, findings: Finding[]): void {
  const { game } = plan;
  for (let f = 0; f < BOT_FPS; f++) if (d.step(NO_INPUT).outcome !== "running") break;
  if (d.session.snapshot().outcome === "running" && !d.player.grounded) {
    findings.push({
      kind: "unsafe-start",
      message: `the player doesn't land on anything solid after 1 second from spawn ${fmt(game.player.spawn)}: put a solid under the spawn point`,
    });
    return;
  }
  for (let f = 0; f < BOT_FPS * (IDLE_SECONDS - 1); f++) {
    if (d.step(NO_INPUT).outcome !== "running") break;
  }
  const snap = d.session.snapshot();
  if (snap.outcome === "lost")
    findings.push({
      kind: "unsafe-start",
      message: `the game is lost within ${IDLE_SECONDS} seconds while the player stands still (${snap.reason ?? "no reason"}): give the player a safe start`,
    });
  else if (snap.outcome === "won")
    findings.push({
      kind: "unsafe-start",
      message: `the game is won within ${IDLE_SECONDS} seconds without the player doing anything: make the goal need some play`,
    });
}

/** Checks on paper, in the most open version of the level. */
function checkPaper(plan: Plan, findings: Finding[]): void {
  const { game, needs, map, spawnArea } = plan;
  if (spawnArea === null) return;
  const reach = map.reachableFrom(spawnArea);
  const named = (set: ReadonlySet<string>, id: string) => {
    const t = thingOf(game, id);
    return t !== undefined && (set.has(t.id) || set.has(t.tag));
  };

  const needed = needs.count ?? needs.things.length;
  const hiddenForGood = needs.things.filter((id) => {
    const t = thingOf(game, id);
    return t?.hidden === true && !named(plan.showable, id);
  });
  const unreachable = needs.things.filter(
    (id) => !hiddenForGood.includes(id) && !targetsOf(game, id).some((t) => map.canTouch(t, reach)),
  );
  const usable = needs.things.length - hiddenForGood.length - unreachable.length;
  if (needs.inOrder ? usable < needs.things.length : usable < needed) {
    if (hiddenForGood.length > 0)
      findings.push({
        kind: "unwinnable",
        message: `${list(hiddenForGood)} ${hiddenForGood.length > 1 ? "start" : "starts"} hidden and no rule shows ${hiddenForGood.length > 1 ? "them" : "it"}, but the goal needs ${hiddenForGood.length > 1 ? "them" : "it"}: add a rule with a show action or don't hide ${hiddenForGood.length > 1 ? "them" : "it"}`,
      });
    for (const id of unreachable.slice(0, 3)) {
      const targets = targetsOf(game, id);
      const far = Math.min(...targets.map((t) => map.distanceTo(t, reach)));
      findings.push({
        kind: "unwinnable",
        message: `the player can't reach ${id} at ${fmt(targets[0]!.center)}: the nearest place they can get to is ${far.toFixed(1)} m away. Move it, or add platforms within jumping distance (jump height ${plan.movement.jumpHeight.toFixed(1)} m)`,
      });
    }
    return;
  }

  // Too far for the time limit, even at top speed in straight lines.
  if (needs.timeLimit !== undefined) {
    const route = routeLength(plan);
    const seconds = route / plan.movement.speed;
    if (seconds * ROUTE_SLACK > needs.timeLimit)
      findings.push({
        kind: "unwinnable",
        message: `the time limit is ${needs.timeLimit} s, but the shortest route through what the goal needs is about ${Math.round(route)} m, which takes about ${Math.round(seconds)} s even at top speed: raise the time limit or bring things closer`,
      });
  }

  // Dead ends: places the player can get into but never out of, with nothing to fall off.
  for (const area of reach) {
    if (area === spawnArea || map.hasOpenEdge(area)) continue;
    const from = map.reachableFrom(area);
    if (from.has(spawnArea)) continue;
    const helps = needs.things.some((id) => targetsOf(game, id).some((t) => map.canTouch(t, from)));
    if (helps || needs.waitSeconds !== undefined) continue;
    findings.push({
      kind: "softlock",
      message: `the player can get stuck around ${fmt(map.pointIn(area))}: there's no way back up and no edge to fall off, so the game can't be won or lost from there. Add a way out (a ramp, a lower step) or fill it in`,
    });
    return;
  }
}

/** Straight-line length of a quick route through what the goal needs, metres. */
function routeLength(plan: Plan): number {
  const { game, needs } = plan;
  const at = (id: string): Vec3 | null => targetsOf(game, id)[0]?.center ?? null;
  let here: Vec3 = game.player.spawn;
  let total = 0;
  if (needs.inOrder) {
    const lap = [...needs.things.slice(1), needs.things[0]!];
    for (let r = 0; r < needs.inOrder.rounds; r++)
      for (const id of lap) {
        const p = at(id);
        if (!p) continue;
        total += distance(here, p);
        here = p;
      }
    return total;
  }
  // Nearest first, through the `count` needed.
  const left = needs.things.map(at).filter((p): p is Vec3 => p !== null);
  for (let n = needs.count ?? left.length; n > 0 && left.length > 0; n--) {
    let best = 0;
    for (let i = 1; i < left.length; i++)
      if (distance(here, left[i]!) < distance(here, left[best]!)) best = i;
    total += distance(here, left[best]!);
    here = left.splice(best, 1)[0]!;
  }
  return total;
}

const list = (ids: readonly string[]) =>
  ids.length <= 3 ? ids.join(", ") : `${ids.slice(0, 3).join(", ")} and ${ids.length - 3} more`;

interface PlayResult {
  readonly outcome: "won" | "lost" | "running";
  readonly wonAt: number | null;
  readonly findings: Finding[];
  readonly notes: string[];
}

/** Play the game for real: visit what can be reached, round after round, then wait. */
function playThrough(d: BotDriver, plans: readonly Plan[]): PlayResult {
  let plan = plans[0]!;
  const { kit } = plan;
  const { registry } = kit;
  const findings: Finding[] = [];
  const notes: string[] = [];
  const everything = plans.flatMap((p) => [...p.game.level, ...p.game.entities]);
  const solidIds = new Set(
    plans.flatMap((p) => p.game.level.filter((o) => o.role === "solid").map((o) => o.id)),
  );
  const visible = new Map<string, boolean>(everything.map((t) => [t.id, !t.hidden]));
  const removed = new Set<string>();
  const enemyAt = new Map<string, Vec3>();
  let mapDirty = true;
  let map: ReachMap = plan.map;
  let reach: ReadonlySet<number> = new Set();
  /** Needed things removed without being collected, defeated or entered. */
  const lost = new Set<string>();
  /** Bumped on every level change, so a round stops visiting the old level. */
  let levelChanges = 0;

  const watch = (r: FrameResult) => {
    const done = new Set(
      r.events.flatMap((e) =>
        e.id && (e.type === "pickup.collected" || e.type === "enemy.defeated") ? [e.id] : [],
      ),
    );
    for (const c of r.commands) {
      if (c.type === "move") enemyAt.set(c.id, c.position);
      else if (c.type === "visible") {
        visible.set(c.id, c.visible);
        if (solidIds.has(c.id)) mapDirty = true;
      } else if (c.type === "remove") {
        removed.add(c.id);
        if (solidIds.has(c.id)) mapDirty = true;
        const snap = d.session.snapshot();
        if (
          plan.needs.things.includes(c.id) &&
          !done.has(c.id) &&
          !snap.collected.includes(c.id) &&
          !snap.defeated.includes(c.id)
        )
          lost.add(c.id);
      } else if (c.type === "level.load") {
        plan = plans.find((p) => p.levelId === c.id) ?? plan;
        mapDirty = true;
        levelChanges++;
      }
    }
  };
  const running = () => d.session.snapshot().outcome === "running";
  const frames = (n: number, input: (f: number) => GameInput = () => NO_INPUT) => {
    for (let f = 0; f < n && running(); f++) watch(d.step(input(f)));
  };
  const refreshMap = () => {
    if (!mapDirty) return;
    mapDirty = false;
    const { game } = plan;
    const solids = game.level.filter(
      (o) => o.role === "solid" && !removed.has(o.id) && visible.get(o.id) !== false,
    );
    map = buildReachMap(solids, plan.movement, game.world.gravity);
    const area = map.areaAt(game.player.spawn);
    reach = area === null ? new Set() : map.reachableFrom(area);
  };
  const canReach = (id: string) =>
    targetsOf(plan.game, id).some((t) => map.canTouch(t, reach)) ||
    (enemyAt.has(id) && map.canTouch({ center: enemyAt.get(id)!, size: [1.5, 2, 1.5] }, reach));

  const entityKind = (e: ExpandedEntity): "pickup" | "enemy" | null => {
    const traits = registry.entities.get(e.part)?.traits;
    if (traits?.collectable) return "pickup";
    if (traits?.defeatable?.(e as never)) return "enemy";
    return null;
  };
  const present = (id: string) => !removed.has(id) && visible.get(id) !== false;

  const visit = (id: string, level: number) => {
    if (!running() || level !== levelChanges || !present(id)) return;
    refreshMap();
    if (!canReach(id)) return;
    const { game } = plan;
    const obj = game.level.find((o) => o.id === id);
    if (obj) {
      d.place(obj.position);
      return frames(3);
    }
    const e = game.entities.find((x) => x.id === id);
    if (!e) return;
    if (entityKind(e) === "enemy") {
      const p = enemyAt.get(id) ?? e.position ?? targetsOf(game, id)[0]!.center;
      d.place([p[0], p[1] + 1.2, p[2]]);
      return frames(20, (f) => makeInput({ b: f % 4 < 2 }));
    }
    if (e.position) {
      d.place(e.position);
      frames(3);
    }
  };

  frames(10);

  const progress = () => {
    const s = d.session.snapshot();
    return JSON.stringify([
      s.collected.length,
      s.defeated.length,
      s.zonesEntered.length,
      s.laps,
      s.score,
      removed.size,
      s.level,
      levelChanges,
      s.variables,
    ]);
  };
  const waitForTimers = () => {
    const { game, needs } = plan;
    const timers = game.rules
      .filter((r) => r.when.event === "timer.elapsed" && r.when.seconds !== undefined)
      .map((r) => r.when.seconds!);
    const until = Math.max(...timers, needs.waitSeconds ?? 0, 0);
    const elapsed = d.session.snapshot().elapsed;
    if (until + 1 <= elapsed) return;
    d.place(game.player.spawn);
    frames(Math.ceil((Math.min(until, MAX_WAIT) + 1 - elapsed) * BOT_FPS));
  };

  for (let round = 0; round < MAX_ROUNDS && running(); round++) {
    const before = progress();
    const { game, needs } = plan;
    const level = levelChanges;
    if (needs.inOrder)
      for (const id of [...needs.things.slice(1), needs.things[0]!]) visit(id, level);
    else {
      for (const e of game.entities) if (entityKind(e) === "pickup") visit(e.id, level);
      for (const e of game.entities) if (entityKind(e) === "enemy") visit(e.id, level);
      for (const o of game.level) if (o.role === "zone") visit(o.id, level);
    }
    if (!running() || progress() !== before) continue;
    waitForTimers();
    if (progress() === before) break;
  }
  if (running()) waitForTimers();

  const snap = d.session.snapshot();
  if (snap.outcome === "won") return { outcome: "won", wonAt: snap.elapsed, findings, notes };
  if (snap.outcome === "lost") {
    if (snap.reason === "time ran out")
      findings.push({
        kind: "unwinnable",
        message: `the time limit ran out before the bot could win, and the bot moves faster than any player: give more time or make the goal shorter`,
      });
    else
      notes.push(
        `the bot lost the game (${snap.reason ?? "no reason"}) while going for pickups, zones and enemies: check it isn't too hard`,
      );
    return { outcome: "lost", wonAt: null, findings, notes };
  }

  refreshMap();
  findings.push(diagnose(plan, snap, { lost, present, canReach }));
  return { outcome: "running", wonAt: null, findings, notes };
}

/** Why a game that is still running can't be won. */
function diagnose(
  plan: Plan,
  snap: ReturnType<BotDriver["session"]["snapshot"]>,
  world: {
    lost: ReadonlySet<string>;
    present: (id: string) => boolean;
    canReach: (id: string) => boolean;
  },
): Finding {
  const { game, needs, map } = plan;
  if (needs.things.length === 0 && needs.waitSeconds === undefined)
    return {
      kind: "unwinnable",
      message: `the bot got stuck in level "${plan.levelId}": it has no goal, and nothing the bot did there ran a goto to leave it. Give the level a goal and a next level, or a rule that goes on`,
    };
  const done = new Set([...snap.collected, ...snap.defeated, ...snap.zonesEntered]);
  const remaining = needs.things.filter((id) => !done.has(id));
  const stillNeeded = needs.inOrder
    ? remaining.length
    : Math.max(0, (needs.count ?? needs.things.length) - (needs.things.length - remaining.length));

  if (world.lost.size > 0) {
    const obtainable = remaining.filter((id) => !world.lost.has(id)).length;
    if (obtainable < stillNeeded)
      return {
        kind: "softlock",
        message: `${list([...world.lost])} ${world.lost.size > 1 ? "were" : "was"} removed by a rule before the player got ${world.lost.size > 1 ? "them" : "it"}, so the goal can't be met any more: don't despawn things the goal needs`,
      };
  }
  const hidden = remaining.filter((id) => !world.present(id) && !snap.removed.includes(id));
  if (hidden.length > 0 && remaining.length - hidden.length < stillNeeded)
    return {
      kind: "unwinnable",
      message: `${list(hidden)} ${hidden.length > 1 ? "stay" : "stays"} hidden: no rule showed ${hidden.length > 1 ? "them" : "it"} while the bot played, but the goal needs ${hidden.length > 1 ? "them" : "it"}`,
    };
  const blocked = remaining.filter((id) => world.present(id) && !world.canReach(id));
  if (blocked.length > 0) {
    const reach = plan.spawnArea === null ? new Set<number>() : map.reachableFrom(plan.spawnArea);
    const opens = blocked.some((id) => targetsOf(game, id).some((t) => map.canTouch(t, reach)));
    return {
      kind: "unwinnable",
      message: opens
        ? `the bot couldn't get to ${list(blocked)}: something a rule removes or hides is in the way, but that rule never ran while the bot played. Check what makes the way open`
        : `the bot couldn't get to ${list(blocked)}: it is out of reach from the start`,
    };
  }
  const what = needs.inOrder
    ? `drive ${needs.inOrder.rounds} lap(s) through ${list(needs.things)} in order (laps done: ${snap.laps})`
    : needs.waitSeconds !== undefined
      ? `survive ${needs.waitSeconds} s`
      : `${stillNeeded} more of ${list(needs.things)}`;
  return {
    kind: "unwinnable",
    message: `the bot went to everything it could reach, but the goal was never met (it still needs: ${what}). Check the goal and the rules that lead to it`,
  };
}
