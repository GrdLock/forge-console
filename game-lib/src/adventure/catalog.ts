/** Everything an adventure's data files give the simulation, loaded and parsed once. */
import type { RuntimeContext } from "../core/runtime.ts";
import {
  type AdventureStory,
  type AreaData,
  type DialogueFile,
  type EnemiesFile,
  type FullTuning,
  DEFAULT_TUNING,
  type ItemsFile,
  type NpcsFile,
  type QuestsFile,
  type ShopFile,
  type World,
  tuningSchema,
} from "./data.ts";
import { type ParsedArea, parseArea } from "./parse.ts";

export interface Catalog {
  readonly world: World;
  readonly areas: ReadonlyMap<string, ParsedArea>;
  readonly items: ItemsFile;
  readonly enemies: EnemiesFile;
  readonly npcs: NpcsFile;
  readonly dialogue: DialogueFile;
  readonly quests: QuestsFile;
  readonly shop: ShopFile;
  readonly story: AdventureStory;
  readonly tuning: FullTuning;
  /** Chapters in play order: the area each belongs to. */
  readonly chapters: readonly string[];
}

const stem = (path: string): string => {
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.json$/, "");
};

export function loadCatalog(ctx: RuntimeContext): Catalog {
  const areas = new Map<string, ParsedArea>();
  let world: World | null = null;
  let items: ItemsFile = {};
  let enemies: EnemiesFile = {};
  let npcs: NpcsFile = {};
  let dialogue: DialogueFile = {};
  let quests: QuestsFile = {};
  let shop: ShopFile = {};
  let story: AdventureStory = { sequences: {} };
  let tuning: FullTuning = { ...DEFAULT_TUNING };
  for (const [path, schema] of Object.entries(ctx.schemas)) {
    const data = ctx.data[path];
    if (schema === "adventure.area") areas.set(stem(path), parseArea(stem(path), data as AreaData));
    else if (schema === "adventure.world") world = data as World;
    else if (schema === "adventure.items") items = data as ItemsFile;
    else if (schema === "adventure.enemies") enemies = data as EnemiesFile;
    else if (schema === "adventure.npcs") npcs = data as NpcsFile;
    else if (schema === "adventure.dialogue") dialogue = data as DialogueFile;
    else if (schema === "adventure.quests") quests = data as QuestsFile;
    else if (schema === "adventure.shop") shop = data as ShopFile;
    else if (schema === "adventure.story") story = data as AdventureStory;
    else if (schema === "adventure.tuning") {
      const t = tuningSchema.safeParse(data);
      if (t.success) tuning = { ...DEFAULT_TUNING, ...(t.data as Partial<FullTuning>) };
    }
  }
  if (!world) throw new Error("no adventure world");
  const chapters = [...world.chapters];
  return { world, areas, items, enemies, npcs, dialogue, quests, shop, story, tuning, chapters };
}

/** Chapter ids in order: an area's `chapter.id`, sorted by `chapter.order`. */
export function chapterAreas(cat: Catalog): ParsedArea[] {
  return [...cat.areas.values()]
    .filter((a) => a.data.chapter)
    .sort((a, b) => a.data.chapter!.order - b.data.chapter!.order);
}
