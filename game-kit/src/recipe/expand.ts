/**
 * Expands `repeat` into separate copies and fills in tags, giving the flat list of things
 * the runtime, the adapter and the semantic checks work with.
 */
import { type Vec3, add, scale } from "../math/vec3.ts";
import type { Entity, LevelObject, Recipe } from "./schema.ts";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

interface Expanded {
  /** Unique id; copies made by `repeat` get `<id>-1`, `<id>-2`, … */
  readonly id: string;
  /** Group name: the authored tag, or the authored id when no tag was given. */
  readonly tag: string;
  /** Where it was written in the recipe, e.g. `entities[3]`, for error messages. */
  readonly source: string;
}

export type ExpandedLevelObject = Omit<LevelObject, "repeat" | "tag" | "id"> & Expanded;
export type ExpandedEntity = DistributiveOmit<Entity, "repeat" | "tag" | "id"> & Expanded;
export type ExpandedEnemy = Extract<ExpandedEntity, { part: "enemy" }>;
export type ExpandedPickup = Exclude<ExpandedEntity, { part: "enemy" }>;

export interface ExpandedRecipe extends Omit<Recipe, "level" | "entities"> {
  readonly level: ExpandedLevelObject[];
  readonly entities: ExpandedEntity[];
}

const offsetPath = (path: readonly Vec3[] | undefined, by: Vec3) => path?.map((p) => add(p, by));

export function expandLevelObject(obj: LevelObject, index: number): ExpandedLevelObject[] {
  const { repeat, tag, ...rest } = obj;
  const source = `level[${index}]`;
  const base = { ...rest, tag: tag ?? obj.id, source };
  if (!repeat) return [base];
  return Array.from({ length: repeat.count }, (_, i) => {
    const by = scale(repeat.step, i);
    return {
      ...base,
      id: `${obj.id}-${i + 1}`,
      position: add(obj.position, by),
      ...(obj.motion ? { motion: { ...obj.motion, path: offsetPath(obj.motion.path, by)! } } : {}),
    };
  });
}

export function expandEntity(entity: Entity, index: number): ExpandedEntity[] {
  const { repeat, tag, ...rest } = entity;
  const source = `entities[${index}]`;
  const base = { ...rest, tag: tag ?? entity.id, source } as ExpandedEntity;
  if (!repeat) return [base];
  return Array.from({ length: repeat.count }, (_, i) => {
    const by = scale(repeat.step, i);
    const copy = { ...base, id: `${entity.id}-${i + 1}` } as ExpandedEntity;
    if (copy.position) copy.position = add(copy.position, by);
    if (copy.part === "enemy" && copy.path) copy.path = offsetPath(copy.path, by)!;
    return copy;
  });
}

/** How many level objects and entities a recipe makes once `repeat` is expanded. */
export function expandedCounts(recipe: Recipe): { level: number; entities: number } {
  const count = (items: readonly { repeat?: { count: number } | undefined }[]) =>
    items.reduce((n, item) => n + (item.repeat?.count ?? 1), 0);
  return { level: count(recipe.level), entities: count(recipe.entities) };
}

export function expandRecipe(recipe: Recipe): ExpandedRecipe {
  return {
    ...recipe,
    level: recipe.level.flatMap(expandLevelObject),
    entities: recipe.entities.flatMap(expandEntity),
  };
}

/** Whether a thing is named by a target (its id or its tag). */
export const matchesTarget = (thing: { id: string; tag: string }, target: string): boolean =>
  thing.id === target || thing.tag === target;

export const isEnemy = (e: ExpandedEntity): e is ExpandedEnemy => e.part === "enemy";
export const isPickup = (e: ExpandedEntity): e is ExpandedPickup => e.part !== "enemy";

/** What "all" means for the recipe's goal: matching pickups and defeatable enemies. */
export function goalTotals(recipe: ExpandedRecipe): { collect: number; defeat: number } {
  const goal = recipe.goal;
  const collect =
    goal.part === "goal.collect"
      ? recipe.entities.filter((e) => isPickup(e) && matchesTarget(e, goal.target)).length
      : 0;
  const defeat =
    goal.part === "goal.defeat"
      ? recipe.entities.filter(
          (e) =>
            isEnemy(e) &&
            e.defeatBy !== "none" &&
            (goal.target === undefined || matchesTarget(e, goal.target)),
        ).length
      : 0;
  return { collect, defeat };
}
