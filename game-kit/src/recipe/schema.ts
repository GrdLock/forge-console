/**
 * The game recipe, format version 1: the single source of truth for the recipe's shape.
 * TypeScript types, the validator and the JSON Schema (schema/recipe.v1.schema.json) all come
 * from here. Field descriptions end up in the JSON Schema, which the AI reads.
 * Human guide: docs/recipe-format.md.
 */
import { z } from "zod";
import type { Registry } from "../kit/registry.ts";
import type { Vec3 } from "../math/vec3.ts";
import {
  assetRefSchema,
  idSchema,
  intSetting,
  playerText,
  setting,
  vec3Schema,
} from "../schema-helpers.ts";

export const RECIPE_FORMAT_VERSION = 1;

export const RECIPE_SCHEMA_ID = `https://github.com/GrdLock/forge-console/blob/main/game-kit/schema/recipe.v${RECIPE_FORMAT_VERSION}.schema.json`;

/** Hard limits, counted after `repeat` is expanded. They keep games small, fast and screenable. */
export const LIMITS = {
  levelObjects: 400,
  entities: 200,
  rules: 50,
  actionsPerRule: 10,
} as const;

const ORIGIN: Vec3 = [0, 0, 0];

const sizeSchema = z
  .array(z.number().min(0.05).max(500))
  .length(3)
  .transform((v) => v as unknown as Vec3);

const rotationSchema = z
  .array(z.number().min(-360).max(360))
  .length(3)
  .transform((v) => v as unknown as Vec3);

export const repeatSchema = z
  .strictObject({
    count: z.int().min(2).max(50).describe("How many copies in total, including the first"),
    step: vec3Schema.describe("Offset between copies [x, y, z], metres"),
  })
  .describe(
    "Make a row of copies. Copies get ids <id>-1, <id>-2, … and share the tag (default: the id)",
  );

export const MATERIALS = [
  "grass",
  "stone",
  "sand",
  "water",
  "ice",
  "wood",
  "cloud",
  "road",
  "lava",
  "metal",
  "snow",
  "brick",
] as const;

const materialSchema = z
  .union([z.enum(MATERIALS), z.string().regex(/^#[0-9a-fA-F]{6}$/, "use a colour like #ff8800")])
  .describe("A built-in material, or a colour like #ff8800");

const motionSchema = z
  .strictObject({
    path: z.array(vec3Schema).min(2).max(16).describe("Points the object moves through"),
    speed: setting(2, 0.1, 20, "Speed along the path, m/s"),
    mode: z.enum(["pingpong", "loop"]).default("pingpong"),
  })
  .describe("Makes the object move (moving platforms). It starts at the first point");

export const tagField = idSchema
  .optional()
  .describe("Group name shared by several things; rules and goals can target a tag");

export const levelObjectSchema = z
  .strictObject({
    id: idSchema.describe("Unique id"),
    tag: tagField,
    shape: z.enum(["box", "cylinder", "sphere", "ramp", "plane"]).default("box"),
    role: z
      .enum(["solid", "hazard", "zone", "decor"])
      .default("solid")
      .describe(
        "solid: can be stood on. hazard: hurts on touch. zone: trigger area for goals and checkpoints, invisible unless it has a model. decor: looks only",
      ),
    size: sizeSchema.default([1, 1, 1]).describe("Size [x, y, z], metres"),
    position: vec3Schema.default(ORIGIN).describe("Centre [x, y, z], metres"),
    rotation: rotationSchema.default(ORIGIN).describe("Rotation [x, y, z], degrees"),
    material: materialSchema.default("stone"),
    model: assetRefSchema.optional().describe("Model to show instead of the plain shape"),
    hidden: z.boolean().default(false).describe("Starts hidden; a rule can show it"),
    motion: motionSchema.optional(),
    repeat: repeatSchema.optional(),
  })
  .describe("A piece of the level");

/** Fields every entity has, whatever its part. A part may replace some (see EntityPartDef.base). */
export const entityBase = {
  id: idSchema.describe("Unique id"),
  tag: tagField,
  position: vec3Schema.describe("Where it stands [x, y, z] (its feet), metres"),
  yaw: setting(0, -360, 360, "Direction it faces, degrees (0 = +Z, 90 = +X)"),
  scale: setting(1, 0.25, 5, "Size; 1 is about one metre"),
  model: assetRefSchema.optional().describe("Model to show"),
  hidden: z.boolean().default(false).describe("Starts hidden and inactive; a rule can show it"),
  repeat: repeatSchema.optional(),
};

const hudSchema = z.strictObject({
  score: z.boolean().default(true),
  health: z.boolean().default(true),
  lives: z.boolean().default(true),
  timer: z.boolean().default(true).describe("Show the time left when there is a time limit"),
  counter: z
    .strictObject({
      target: idSchema.describe("Tag or id of the pickups to count"),
      label: playerText(20),
    })
    .optional()
    .describe("Show how many of something have been collected"),
});

/**
 * The part slots of a recipe, loosely typed: the recipe only knows a part by its name. Each
 * part's own file has the precise type of its settings.
 */
export interface PartSettings {
  readonly part: string;
}
/** A part slot as written: any fields, checked by the part's own schema. */
export interface PartInput {
  part: string;
  [field: string]: unknown;
}
export type EntitySettings = Omit<z.output<z.ZodObject<typeof entityBase>>, "position"> & {
  readonly part: string;
  /** Required for most parts; some (patrolling enemies) start on their path instead. */
  readonly position?: Vec3 | undefined;
};
export interface ActionSettings {
  readonly action: string;
}
export interface ActionInput {
  action: string;
  [field: string]: unknown;
}

type Slot<O, I> = z.ZodType<O, I>;

function union<O, I>(key: string, options: z.ZodObject[], what: string): Slot<O, I> {
  if (options.length === 0) throw new Error(`a kit needs at least one ${what}`);
  return z.discriminatedUnion(key, options as [z.ZodObject, ...z.ZodObject[]]) as unknown as Slot<
    O,
    I
  >;
}

const described = <T extends z.ZodType>(schema: T, description: string): T =>
  schema.describe(description);

/** The recipe and rule schemas for the parts, actions and events in a registry. */
export function buildRecipeSchemas(registry: Registry) {
  const pick = <T>(map: ReadonlyMap<string, T>, schema: (def: T) => z.ZodObject) =>
    [...map.values()].map(schema);

  const controller = union<PartSettings, PartInput>(
    "part",
    pick(registry.players, (d) => described(d.settings, d.description)),
    "player part",
  );
  const camera = union<PartSettings, PartInput>(
    "part",
    pick(registry.cameras, (d) => described(d.settings, d.description)),
    "camera part",
  );
  const entity = union<EntitySettings, PartInput>(
    "part",
    pick(registry.entities, (d) =>
      described(z.strictObject({ ...entityBase, ...d.base, ...d.settings.shape }), d.description),
    ),
    "entity part",
  );
  const goal = union<PartSettings, PartInput>(
    "part",
    pick(registry.goals, (d) => described(d.settings, d.description)),
    "goal part",
  );
  const action = union<ActionSettings, ActionInput>(
    "action",
    pick(registry.actions, (d) => described(d.schema, d.description)),
    "rule action",
  );

  const events = [...registry.events.values()];
  if (events.length === 0) throw new Error("a kit needs at least one event");
  const eventSchema = z
    .enum(events.map((e) => e.name) as [string, ...string[]])
    .describe(events.map((e) => `${e.name}: ${e.description}`).join(". "));

  const whenSchema = z
    .strictObject({
      event: eventSchema as z.ZodType<string>,
      target: idSchema
        .optional()
        .describe("Only events about this id or tag (pickup, enemy or zone)"),
      count: z
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Fire once, when the matching event has happened this many times"),
      seconds: z
        .number()
        .min(0)
        .max(3600)
        .optional()
        .describe("For timer.elapsed: fire once at this many seconds into the game"),
      once: z.boolean().optional().describe("Fire only the first time"),
    })
    .describe("When this happens…");

  const ruleSchema = z
    .strictObject({
      when: whenSchema,
      do: z.array(action).min(1).max(LIMITS.actionsPerRule).describe("…do these, in order"),
    })
    .describe("When X happens, do Y");

  const recipeSchema = z
    .strictObject({
      $schema: z.string().max(200).optional().describe("Editor hint; ignored by Forge"),
      formatVersion: z.literal(RECIPE_FORMAT_VERSION),
      meta: z.strictObject({
        title: playerText(40),
        description: playerText(200).optional(),
        template: z
          .enum(["platformer-3d", "platformer-side", "topdown-adventure", "kart-racer", "custom"])
          .default("custom")
          .describe("The starter template this game was built from"),
      }),
      world: z
        .strictObject({
          gravity: setting(20, 1, 60, "Gravity, m/s² (20 feels snappier than real life)"),
          sky: z.enum(["day", "sunset", "night", "space", "underwater"]).default("day"),
          killY: setting(-20, -500, 500, "Falling below this height costs a life, metres"),
          music: assetRefSchema.optional(),
        })
        .prefault({}),
      player: z.strictObject({
        controller,
        model: assetRefSchema.default("lib:hero"),
        spawn: vec3Schema.default([0, 1, 0]).describe("Start position [x, y, z] (feet), metres"),
        yaw: setting(0, -360, 360, "Start direction, degrees (0 = +Z, 90 = +X)"),
        health: intSetting(3, 1, 10, "Hits the player can take before losing a life"),
        lives: intSetting(3, 1, 9, "Tries before the game is lost"),
      }),
      camera,
      level: z.array(levelObjectSchema).max(LIMITS.levelObjects).default([]),
      entities: z.array(entity).max(LIMITS.entities).default([]),
      goal,
      rules: z.array(ruleSchema).max(LIMITS.rules).default([]),
      hud: hudSchema.prefault({}),
    })
    .describe(
      "A Forge game recipe. World: Y up, +X right, +Z forward, metres, degrees. See docs/recipe-format.md",
    );

  return { recipeSchema, ruleSchema };
}

export type RecipeSchemas = ReturnType<typeof buildRecipeSchemas>;
export type RecipeSchema = RecipeSchemas["recipeSchema"];
export type RuleSchema = RecipeSchemas["ruleSchema"];

/** A validated recipe with every default filled in. */
export type Recipe = z.output<RecipeSchema>;
/** A recipe as written (defaults optional). */
export type RecipeInput = z.input<RecipeSchema>;
export type LevelObject = z.output<typeof levelObjectSchema>;
export type Entity = Recipe["entities"][number];
export type Rule = z.output<RuleSchema>;
export type RuleAction = Rule["do"][number];
/** A registered event name. */
export type GameEventType = string;
