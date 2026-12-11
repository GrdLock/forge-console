/**
 * A quick headless smoke test of a recipe, for the AI service's tool loop: does the game
 * start, stay alive while the player stands still, put the player on solid ground, and can a
 * simple explorer win it by visiting pickups, zones and enemies? The full auto-test bot
 * (session 7) grows from this. Runs on the fake world, so it needs no engine.
 */
import { makeInput } from "../input.ts";
import { type Vec3, add } from "../math/vec3.ts";
import { defaultKit } from "../kit/builtin.ts";
import type { Kit } from "../kit/create-kit.ts";
import type { Recipe } from "../recipe/schema.ts";
import type { FrameResult } from "../runtime/commands.ts";
import type { GameSession } from "../runtime/engine.ts";
import { type FakeWorld, createFakeWorld, play } from "../testing/fake-world.ts";

export interface QuickCheckReport {
  /** True when there are no problems. Notes don't count. */
  readonly ok: boolean;
  /** Things that make the game broken; the AI must fix these. */
  readonly problems: string[];
  /** Things worth a look that may be fine (the explorer is simple). */
  readonly notes: string[];
}

const FPS = 60;
/** How long the player stands still before we call the start safe. */
export const IDLE_SECONDS = 10;
const MAX_ROUNDS = 40;

/** Run the quick check on a recipe that `validateRecipe` accepted. */
export function quickCheck(recipe: Recipe, kit: Kit = defaultKit): QuickCheckReport {
  const problems: string[] = [];
  const notes: string[] = [];
  try {
    checkStart(recipe, kit, problems);
    if (problems.length === 0) checkWinnable(recipe, kit, notes);
  } catch (e) {
    problems.push(`the game crashed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { ok: problems.length === 0, problems, notes };
}

function start(recipe: Recipe, kit: Kit): { session: GameSession; world: FakeWorld } {
  const session = kit.createSession(recipe);
  return { session, world: createFakeWorld(session.game) };
}

function checkStart(recipe: Recipe, kit: Kit, problems: string[]): void {
  const { session, world } = start(recipe, kit);
  play(session, world, FPS);
  if (!world.player.grounded) {
    problems.push(
      `the player doesn't land on anything solid after 1 second from spawn ${fmt(recipe.player.spawn)}: put a solid under the spawn point`,
    );
    return;
  }
  play(session, world, FPS * (IDLE_SECONDS - 1));
  const snap = session.snapshot();
  if (snap.outcome === "lost") {
    problems.push(
      `the game is lost within ${IDLE_SECONDS} seconds while the player stands still (${snap.reason ?? "no reason"}): give the player a safe start`,
    );
  } else if (snap.outcome === "won") {
    problems.push(
      `the game is won within ${IDLE_SECONDS} seconds without the player doing anything: make the goal need some play`,
    );
  }
}

/**
 * A simple explorer: round after round, stand on every pickup, every zone (in recipe
 * order) and on top of every enemy while attacking, until the game is won or lost.
 */
function checkWinnable(recipe: Recipe, kit: Kit, notes: string[]): void {
  const { session, world } = start(recipe, kit);
  const game = session.game;
  const enemyAt = new Map<string, Vec3>();
  const watch = (results: FrameResult[]) => {
    for (const r of results)
      for (const c of r.commands) if (c.type === "move") enemyAt.set(c.id, c.position);
  };
  watch(play(session, world, 10));

  const pickups: Vec3[] = [];
  const enemies: { id: string; position: Vec3 }[] = [];
  for (const e of game.entities) {
    const part = kit.registry.entities.get(e.part);
    if (!part || !e.position) continue;
    if (part.traits?.collectable) pickups.push(e.position);
    else if (part.traits?.defeatable?.(e as never)) {
      enemies.push({ id: e.id, position: e.position });
      enemyAt.set(e.id, e.position);
    }
  }
  const zones = game.level.filter((o) => o.role === "zone").map((o) => o.position);

  const visit = (p: Vec3, frames: number, attack = false) => {
    if (session.snapshot().outcome !== "running") return;
    world.place(p);
    watch(play(session, world, frames, () => makeInput({ b: attack })));
  };

  for (let round = 0; round < MAX_ROUNDS; round++) {
    for (const p of pickups) visit(p, 3);
    for (const enemy of enemies) {
      const removed = session.snapshot().removed.includes(enemy.id);
      if (!removed) visit(add(enemyAt.get(enemy.id) ?? enemy.position, [0, 1.2, 0]), 20, true);
    }
    for (const z of zones) visit(z, 3);
    if (session.snapshot().outcome !== "running") break;
  }
  const snap = session.snapshot();
  if (snap.outcome === "lost") {
    notes.push(
      `the explorer lost the game (${snap.reason ?? "no reason"}) while visiting pickups, zones and enemies: check it is not too hard`,
    );
  } else if (snap.outcome === "running") {
    // Survive goals are won by waiting, which the explorer also does at the end.
    play(session, world, FPS * 120);
    if (session.snapshot().outcome !== "won")
      notes.push(
        "the explorer could not win by visiting every pickup, zone and enemy: check the goal can be reached",
      );
  }
}

const fmt = (v: Vec3) => `[${v.map((n) => Math.round(n * 100) / 100).join(", ")}]`;
