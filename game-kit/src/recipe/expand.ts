/**
 * Expands `repeat` into separate copies and fills in tags, giving the flat list of things
 * the runtime, the adapter and the semantic checks work with.
 */
import type { Registry } from "../kit/registry.ts";
import { type Vec3, add, scale } from "../math/vec3.ts";
import type { Entity, ExtraLevel, LevelObject, Recipe } from "./schema.ts";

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

export interface ExpandedLevel extends Omit<ExtraLevel, "level" | "entities"> {
  readonly level: ExpandedLevelObject[];
  readonly entities: ExpandedEntity[];
}

/** The recipe after `repeat`. `level` and `entities` are the main level's; `levels` the others. */
export interface ExpandedRecipe extends Omit<Recipe, "level" | "entities" | "levels"> {
  readonly level: ExpandedLevelObject[];
  readonly entities: ExpandedEntity[];
  readonly levels: ExpandedLevel[];
}

const offsetPath = (path: readonly Vec3[] | undefined, by: Vec3) => path?.map((p) => add(p, by));

export function expandLevelObject(obj: LevelObject, index: number, at = ""): ExpandedLevelObject[] {
  const { repeat, tag, ...rest } = obj;
  const source = `${at}level[${index}]`;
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

export function expandEntity(
  entity: Entity,
  index: number,
  registry: Registry,
  at = "",
): ExpandedEntity[] {
  const { repeat, tag, ...rest } = entity;
  const source = `${at}entities[${index}]`;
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

/** How many level objects and entities one level makes once `repeat` is expanded. */
export function expandedCounts(level: {
  readonly level: readonly LevelObject[];
  readonly entities: readonly Entity[];
}): { level: number; entities: number } {
  const count = (items: readonly { repeat?: { count: number } | undefined }[]) =>
    items.reduce((n, item) => n + (item.repeat?.count ?? 1), 0);
  return { level: count(level.level), entities: count(level.entities) };
}

export function expandRecipeWith(recipe: Recipe, registry: Registry): ExpandedRecipe {
  const { levels, ...rest } = recipe;
  return {
    ...rest,
    level: recipe.level.flatMap((o, i) => expandLevelObject(o, i)),
    entities: recipe.entities.flatMap((e, i) => expandEntity(e, i, registry)),
    levels: (levels ?? []).map((l, n) => ({
      ...l,
      level: l.level.flatMap((o, i) => expandLevelObject(o, i, `levels[${n}].`)),
      entities: l.entities.flatMap((e, i) => expandEntity(e, i, registry, `levels[${n}].`)),
    })),
  };
}

/** Whether a thing is named by a target (its id or its tag). */
export const matchesTarget = (
  thing: { readonly id?: string | undefined; readonly tag?: string | undefined },
  target: string,
): boolean => thing.id === target || thing.tag === target;
