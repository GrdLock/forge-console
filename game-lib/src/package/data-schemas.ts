/**
 * The library schemas a package's data files are checked against, by the name the manifest
 * gives (`"schema": "platformer.level"`). Each game family adds its own here.
 */
import type { ZodType } from "zod";
import { looksFileSchema } from "../looks/schema.ts";
import {
  backgroundsFileSchema,
  levelSchema,
  shopSchema,
  storySchema,
  tilesFileSchema,
  tuningSchema,
  worldMapSchema,
} from "../platformer/data.ts";

export const DATA_SCHEMAS: Record<string, ZodType> = {
  looks: looksFileSchema,
  tiles: tilesFileSchema,
  backgrounds: backgroundsFileSchema,
  "platformer.tuning": tuningSchema,
  "platformer.level": levelSchema,
  "platformer.world-map": worldMapSchema,
  "platformer.shop": shopSchema,
  "platformer.story": storySchema,
};
