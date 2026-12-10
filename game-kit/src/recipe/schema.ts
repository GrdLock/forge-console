/**
 * The game recipe, format version 1: the single source of truth for the recipe's shape.
 * TypeScript types, the validator and the JSON Schema (schema/recipe.v1.schema.json) all come
 * from here. Field descriptions end up in the JSON Schema, which the AI reads.
 * Human guide: docs/recipe-format.md.
 */
import { z } from "zod";
import { cameraSettings } from "../parts/camera.ts";
import { enemySettings } from "../parts/enemy.ts";
import { goalSettings } from "../parts/goal.ts";
import {
  boostKind,
  boostPickupSettings,
  collectibleSettings,
  healthPickupSettings,
  lifePickupSettings,
} from "../parts/pickup.ts";
import { kartSettings } from "../parts/player-kart.ts";
import { platformerSettings } from "../parts/player-platformer.ts";
import { topdownSettings } from "../parts/player-topdown.ts";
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

const repeatSchema = z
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

const tagField = idSchema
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

const entityBase = {
  id: idSchema.describe("Unique id"),
  tag: tagField,
  position: vec3Schema.describe("Where it stands [x, y, z] (its feet), metres"),
  yaw: setting(0, -360, 360, "Direction it faces, degrees (0 = +Z, 90 = +X)"),
  scale: setting(1, 0.25, 5, "Size; 1 is about one metre"),
  model: assetRefSchema.optional().describe("Model to show"),
  hidden: z.boolean().default(false).describe("Starts hidden and inactive; a rule can show it"),
  repeat: repeatSchema.optional(),
};

export const entitySchema = z.discriminatedUnion("part", [
  z.strictObject({ ...entityBase, ...collectibleSettings.shape }),
  z.strictObject({ ...entityBase, ...healthPickupSettings.shape }),
  z.strictObject({ ...entityBase, ...lifePickupSettings.shape }),
  z.strictObject({ ...entityBase, ...boostPickupSettings.shape }),
  z.strictObject({
    ...entityBase,
    position: vec3Schema
      .optional()
      .describe("Where it stands [x, y, z] (its feet); patrol enemies start on their path"),
    ...enemySettings.shape,
  }),
]);

export const EVENTS = [
  "game.start",
  "pickup.collected",
  "enemy.defeated",
  "player.hurt",
  "player.fell",
  "zone.entered",
  "checkpoint.passed",
  "lap.completed",
  "timer.elapsed",
] as const;

const whenSchema = z
  .strictObject({
    event: z.enum(EVENTS),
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

const targetField = idSchema.describe("Id or tag of the level objects or entities");

export const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("addScore"), amount: z.int().min(-1000).max(1000) }),
  z.strictObject({ action: z.literal("heal"), amount: intSetting(1, 1, 10, "Health restored") }),
  z.strictObject({ action: z.literal("damage"), amount: intSetting(1, 1, 10, "Health lost") }),
  z.strictObject({ action: z.literal("show"), target: targetField }),
  z.strictObject({ action: z.literal("hide"), target: targetField }),
  z.strictObject({ action: z.literal("despawn"), target: targetField }),
  z.strictObject({
    action: z.literal("boost"),
    kind: boostKind.default("speed"),
    multiplier: setting(1.5, 1, 3, "How much stronger"),
    seconds: setting(3, 0.5, 30, "How long, seconds"),
  }),
  z.strictObject({
    action: z.literal("message"),
    text: playerText(80).describe("Short text shown on screen"),
    seconds: setting(3, 0.5, 15, "How long it stays up, seconds"),
  }),
  z.strictObject({ action: z.literal("sound"), sound: assetRefSchema }),
  z.strictObject({ action: z.literal("win") }),
  z.strictObject({ action: z.literal("lose") }),
]);

export const ruleSchema = z
  .strictObject({
    when: whenSchema,
    do: z.array(actionSchema).min(1).max(LIMITS.actionsPerRule).describe("…do these, in order"),
  })
  .describe("When X happens, do Y");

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

export const recipeSchema = z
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
      controller: z.discriminatedUnion("part", [platformerSettings, topdownSettings, kartSettings]),
      model: assetRefSchema.default("lib:hero"),
      spawn: vec3Schema.default([0, 1, 0]).describe("Start position [x, y, z] (feet), metres"),
      yaw: setting(0, -360, 360, "Start direction, degrees (0 = +Z, 90 = +X)"),
      health: intSetting(3, 1, 10, "Hits the player can take before losing a life"),
      lives: intSetting(3, 1, 9, "Tries before the game is lost"),
    }),
    camera: cameraSettings,
    level: z.array(levelObjectSchema).max(LIMITS.levelObjects).default([]),
    entities: z.array(entitySchema).max(LIMITS.entities).default([]),
    goal: goalSettings,
    rules: z.array(ruleSchema).max(LIMITS.rules).default([]),
    hud: hudSchema.prefault({}),
  })
  .describe(
    "A Forge game recipe. World: Y up, +X right, +Z forward, metres, degrees. See docs/recipe-format.md",
  );

/** A validated recipe with every default filled in. */
export type Recipe = z.output<typeof recipeSchema>;
/** A recipe as written (defaults optional). */
export type RecipeInput = z.input<typeof recipeSchema>;
export type LevelObject = z.output<typeof levelObjectSchema>;
export type Entity = z.output<typeof entitySchema>;
export type Rule = z.output<typeof ruleSchema>;
export type RuleAction = z.output<typeof actionSchema>;
export type GameEventType = (typeof EVENTS)[number];
