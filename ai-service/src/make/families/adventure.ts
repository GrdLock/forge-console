/** The top-down adventure family (game-lib/src/adventure/, guide "Top-down adventures"). */
import { adventure as adv } from "@forge/game-lib";
import type { Design } from "../design.ts";
import type { Draft, DraftFile } from "../draft.ts";
import { heroFromCode } from "./platformer.ts";
import { type FamilyAdapter, levelFiles, levelIdOf } from "./types.ts";

interface AreaLike {
  readonly entries?: Record<string, unknown>;
  readonly chapter?: { readonly start?: { readonly entry?: string } };
}

export const adventureFamily: FamilyAdapter = {
  family: "adventure",
  dimension: "2d",
  library: "1.3",
  define: "defineAdventure",
  heroOption: "hero",
  signatures: adv.SIGNATURES,
  guideTrees: ["Top-down adventures"],
  guideSections: ["`looks.json`", "`tiles.json`", "`backgrounds.json`"],
  art: ["looks", "themes", "backgrounds"],
  schemas: [
    "looks",
    "images",
    "style2d",
    "tiles",
    "backgrounds",
    "adventure.area",
    "adventure.items",
    "adventure.enemies",
    "adventure.npcs",
    "adventure.dialogue",
    "adventure.quests",
    "adventure.shop",
    "adventure.story",
    "adventure.tuning",
  ],
  foundation: [
    {
      path: "data/looks.json",
      schema: "looks",
      required: true,
      what: "every look, the hero's -up and -side looks included",
    },
    { path: "data/tiles.json", schema: "tiles", required: true, what: "the tile themes" },
    { path: "data/backgrounds.json", schema: "backgrounds", required: true, what: "backdrops" },
    { path: "data/style.json", schema: "style2d", required: true, what: "the drawing style" },
    {
      path: "data/items.json",
      schema: "adventure.items",
      required: true,
      what: "the items and tools (the tools the chapters are built around)",
    },
    {
      path: "data/enemies.json",
      schema: "adventure.enemies",
      required: true,
      what: "foes and bosses",
    },
    { path: "data/npcs.json", schema: "adventure.npcs", required: false, what: "people" },
    {
      path: "data/dialogue.json",
      schema: "adventure.dialogue",
      required: false,
      what: "talk trees",
    },
    { path: "data/quests.json", schema: "adventure.quests", required: false, what: "quests" },
    { path: "data/shop.json", schema: "adventure.shop", required: false, what: "the shop" },
    { path: "data/story.json", schema: "adventure.story", required: false, what: "story panels" },
    { path: "data/tuning.json", schema: "adventure.tuning", required: false, what: "the feel" },
    { path: "data/images.json", schema: "images", required: false, what: "pixel-art pictures" },
  ],
  levelSchema: "adventure.area",
  levelPath: (index, designId) =>
    `data/areas/${String(index + 1).padStart(2, "0")}-${designId}.json`,
  levelNotes:
    "the area's kind (overworld, dungeon or interior), the tool found in it, its puzzles and its boss if it has one",
  requiredText: () => [...adv.REQUIRED_UI],
  requiredLooks(draft) {
    const hero = heroFromCode(draft, "hero");
    return [...(hero ? [hero, `${hero}-up`, `${hero}-side`] : []), ...adv.REQUIRED_LOOKS];
  },
  orderFiles(_design: Design, draft: Draft): Record<string, DraftFile> {
    const areas = levelFiles(draft, "adventure.area");
    if (areas.length === 0) return {};
    const [firstPath, first] = areas[0]!;
    const area = first.value as AreaLike;
    const entry = area.chapter?.start?.entry ?? Object.keys(area.entries ?? {})[0] ?? "start";
    return {
      "data/world.json": {
        schema: "adventure.world",
        value: {
          start: { area: levelIdOf(firstPath), entry },
          chapters: areas.map(([p]) => levelIdOf(p)),
        },
      },
    };
  },
  familyProblems(bundle) {
    const hero = /\bhero\s*:\s*"([a-z0-9._:-]+)"/.exec(bundle.code)?.[1];
    const schemas = Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    );
    return adv.checkAdventure({
      definition: hero ? { hero } : {},
      data: bundle.data,
      schemas,
      text: bundle.text,
    });
  },
  minLevels: 3,
  depthTargets(challenge) {
    const b = adv.BANDS[Math.min(5, Math.max(1, Math.round(challenge))) - 1]!;
    return `at least ${b.rooms} rooms (20 by 11 tiles each, each holding a whole idea), ${b.mechanics} kinds of puzzle met in this area, the signature used ${b.signature} time(s), and at least ${b.seconds} s for the bot. A chapter that falls short is called flat`;
  },
  facts: [],
  linksPrevious: true,
  levelLinks(prev, current, next) {
    const id = levelIdOf(current);
    return [
      `This area's id is ${id} (its file name); give it a "chapter" whose start is one of its own entries.`,
      prev
        ? `It follows ${levelIdOf(prev)}: put an exit in ${levelIdOf(prev)} (patch_data on ${prev}) that leads to an entry of this area, and an exit back to it here, so the doorways meet.`
        : "It is where the game starts.",
      next
        ? `The next area (${levelIdOf(next)}) is built after this one and joins itself to this area then: leave a doorway at an edge for it.`
        : "It is the finale.",
    ].join(" ");
  },
};
