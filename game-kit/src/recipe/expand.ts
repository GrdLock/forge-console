/**
 * Expands `repeat` into separate copies and fills in tags, giving the flat list of things
 * the runtime, the adapter and the semantic checks work with.
 */
import type { Registry } from "../kit/registry.ts";
import { type Vec3, add, scale } from "../math/vec3.ts";
import type { Entity, LevelObject, Recipe } from "./schema.ts";

export interface Expanded {
  /** Unique id; copies made by `repeat` get `<id>-1`, `<id>-2`, … */
  readonly id: string;
  /** Group name: the authored tag, or the authored id when no tag was given. */
  readonly tag: string;
  /** Where it was written in the recipe, e.g. `entities[3]`, for error messages. */
  readonly source: string;
}

export type ExpandedLevelObject = Omit<LevelObject, "repeat" | "tag" | "id"> & Expanded;
export type ExpandedEntity = Omit<Entity, "repeat" | "tag" | "id"> & Expanded;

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

export function expandEntity(entity: Entity, index: number, registry: Registry): ExpandedEntity[] {
  const { repeat, tag, ...rest } = entity;
  const source = `entities[${index}]`;
  const base: ExpandedEntity = { ...rest, tag: tag ?? entity.id, source };
  if (!repeat) return [base];
  const offset = registry.entities.get(entity.part)?.offset;
  return Array.from({ length: repeat.count }, (_, i) => {
    const by = scale(repeat.step, i);
    let copy: ExpandedEntity = { ...base, id: `${entity.id}-${i + 1}` };
    if (copy.position) copy = { ...copy, position: add(copy.position, by) };
    return offset ? (offset(copy, by) as ExpandedEntity) : copy;
  });
}

/** How many level objects and entities a recipe makes once `repeat` is expanded. */
export function expandedCounts(recipe: Recipe): { level: number; entities: number } {
  const count = (items: readonly { repeat?: { count: number } | undefined }[]) =>
    items.reduce((n, item) => n + (item.repeat?.count ?? 1), 0);
  return { level: count(recipe.level), entities: count(recipe.entities) };
}

export function expandRecipeWith(recipe: Recipe, registry: Registry): ExpandedRecipe {
  return {
    ...recipe,
    level: recipe.level.flatMap(expandLevelObject),
    entities: recipe.entities.flatMap((e, i) => expandEntity(e, i, registry)),
  };
}

/** Whether a thing is named by a target (its id or its tag). */
export const matchesTarget = (
  thing: { readonly id?: string | undefined; readonly tag?: string | undefined },
  target: string,
): boolean => thing.id === target || thing.tag === target;
