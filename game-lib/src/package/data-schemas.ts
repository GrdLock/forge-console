/**
 * The library schemas a package's data files are checked against, by the name the manifest
 * gives (`"schema": "platformer.level"`). Each game family adds its own here.
 */
import type { ZodType } from "zod";
import { looksFileSchema } from "../looks/schema.ts";
import { imagesFileSchema } from "../looks/images.ts";
import { style2dSchema } from "../looks/style.ts";
import { modelsFileSchema } from "../models/schema.ts";
import {
  buildingSchema as horrorBuildingSchema,
  nightSchema as horrorNightSchema,
  storyFileSchema as horrorStorySchema,
  threatsFileSchema as horrorThreatsSchema,
  tuningSchema as horrorTuningSchema,
} from "../horror/data.ts";
import { environmentsFileSchema } from "../world3d/schema.ts";
import {
  cupsFileSchema,
  itemsSchema,
  kartsFileSchema,
  racersFileSchema,
  racingStorySchema,
  trackSchema,
  tuningSchema as racingTuningSchema,
} from "../racing/data.ts";
import {
  adventureStorySchema,
  areaSchema,
  dialogueFileSchema,
  enemiesFileSchema,
  itemsFileSchema as adventureItemsSchema,
  npcsFileSchema,
  questsFileSchema,
  shopFileSchema,
  tuningSchema as adventureTuningSchema,
  worldSchema,
} from "../adventure/data.ts";
import {
  backgroundsFileSchema,
  levelSchema,
  shopSchema,
  storySchema,
  tilesFileSchema,
  tuningSchema,
  worldMapSchema,
} from "../platformer/data.ts";

import * as shooter from "../shooter/data.ts";
import { sfxFileSchema, songsFileSchema } from "../audio/data.ts";
import { customDataSchema, customLevelSchema } from "../general/schemas.ts";

export const DATA_SCHEMAS: Record<string, ZodType> = {
  looks: looksFileSchema,
  images: imagesFileSchema,
  style2d: style2dSchema,
  models: modelsFileSchema,
  environments: environmentsFileSchema,
  tiles: tilesFileSchema,
  backgrounds: backgroundsFileSchema,
  "platformer.tuning": tuningSchema,
  "platformer.level": levelSchema,
  "platformer.world-map": worldMapSchema,
  "platformer.shop": shopSchema,
  "platformer.story": storySchema,
  "racing.track": trackSchema,
  "racing.racers": racersFileSchema,
  "racing.karts": kartsFileSchema,
  "racing.cups": cupsFileSchema,
  "racing.items": itemsSchema,
  "racing.tuning": racingTuningSchema,
  "racing.story": racingStorySchema,
  "adventure.world": worldSchema,
  "adventure.area": areaSchema,
  "adventure.items": adventureItemsSchema,
  "adventure.enemies": enemiesFileSchema,
  "adventure.npcs": npcsFileSchema,
  "adventure.dialogue": dialogueFileSchema,
  "adventure.quests": questsFileSchema,
  "adventure.shop": shopFileSchema,
  "adventure.story": adventureStorySchema,
  "adventure.tuning": adventureTuningSchema,
  "shooter.world": shooter.worldSchema,
  "shooter.stage": shooter.stageSchema,
  "shooter.enemies": shooter.enemiesFileSchema,
  "shooter.patterns": shooter.patternsFileSchema,
  "shooter.weapons": shooter.weaponsFileSchema,
  "shooter.bosses": shooter.bossesFileSchema,
  "shooter.story": shooter.storyFileSchema,
  "shooter.tuning": shooter.tuningSchema,
  "shooter.hangar": shooter.hangarSchema,
  "horror.building": horrorBuildingSchema,
  "horror.night": horrorNightSchema,
  "horror.threats": horrorThreatsSchema,
  "horror.tuning": horrorTuningSchema,
  "horror.story": horrorStorySchema,
  sfx: sfxFileSchema,
  songs: songsFileSchema,
  "custom.data": customDataSchema,
  "custom.level": customLevelSchema,
};
