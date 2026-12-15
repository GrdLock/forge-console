/** The 3D racing family (game-lib/src/racing/, guide "Racing games" and "The look of a 3D game"). */
import { RACING_ITEMS, RACING_SIGNATURES, TRACK_BANDS } from "@forge/game-lib";
import type { Design } from "../design.ts";
import type { Draft, DraftFile } from "../draft.ts";
import { type FamilyAdapter, levelFiles, levelIdOf } from "./types.ts";

/** Text keys the racing runtime shows itself (guide: "Text keys the racing runtime needs"). */
export const RACING_TEXT = [
  "ui.start",
  "ui.leave",
  "ui.skip",
  "ui.continue",
  "ui.choose",
  "ui.back",
  "ui.home.cups",
  "ui.home.trial",
  "ui.home.garage",
  "ui.home.options",
  "ui.coins",
  "ui.cups.title",
  "ui.cups.hint",
  "ui.cup.locked",
  "ui.medal.1",
  "ui.medal.2",
  "ui.medal.3",
  "ui.medal.4",
  "ui.class",
  "ui.items.on",
  "ui.items.off",
  "ui.trial.title",
  "ui.best",
  "ui.garage.title",
  "ui.row.racer",
  "ui.row.body",
  "ui.row.wheels",
  "ui.row.paint",
  "ui.row.flag",
  "ui.prev",
  "ui.next",
  "ui.price",
  "ui.prize",
  "ui.prize.hint",
  "ui.equip",
  "ui.buy",
  "ui.too-dear",
  "ui.stat.speed",
  "ui.stat.accel",
  "ui.stat.handling",
  "ui.stat.drift",
  "ui.stat.offroad",
  "ui.stat.weight",
  "ui.options.title",
  "ui.opt.auto",
  "ui.opt.steer",
  "ui.opt.back",
  "ui.on",
  "ui.off",
  "ui.place",
  "ui.lap",
  "ui.time",
  "ui.count",
  "ui.go",
  "ui.finish",
  "ui.wrongway",
  "ui.hint.race",
  "ui.paused",
  "ui.resume",
  "ui.restart",
  "ui.quit",
  "ui.pause.hint",
  "ui.result.title",
  "ui.result.row",
  "ui.points",
  "ui.reward",
  "ui.new-best",
  "ui.cupend.title",
  "ui.unlocked",
] as const;

/** The classes code writes into cups.json: their names are text the foundation writes. */
const CLASSES = [
  { id: "easy", speed: 0.85, skill: [0.5, 0.7], catchUp: 0.04, mistakes: true },
  { id: "normal", speed: 1, skill: [0.65, 0.85], catchUp: 0.03, mistakes: true },
  { id: "hard", speed: 1.12, skill: [0.8, 0.98], catchUp: 0.02, mistakes: false },
] as const;
const CUP_SIZE = 6;

/** The looks the HUD and menus draw, besides one portrait per racer and the cup looks. */
export const RACING_LOOKS = [
  "panel-row",
  "panel-wide",
  "panel-tall",
  "panel-item",
  ...[0, 1, 2, 3, 4, 5].map((i) => `bar-${i}`),
  ...RACING_ITEMS.map((i) => `item-${i}`),
  "cup-1",
  "cup-2",
];

export const racing: FamilyAdapter = {
  family: "racing",
  dimension: "3d",
  library: "1.2",
  define: "defineRacing",
  heroOption: null,
  signatures: RACING_SIGNATURES,
  guideTrees: ["The look of a 3D game"],
  guideSections: [
    "Racing games",
    "Files",
    "A track (`racing.track`)",
    "A racer, a vehicle part, a cup, an item",
    "Models (`models.json`)",
    "Text keys the racing runtime needs",
    "Controls",
    "The bot for racers",
  ],
  art: ["looks", "models"],
  schemas: [
    "looks",
    "models",
    "environments",
    "racing.track",
    "racing.racers",
    "racing.karts",
    "racing.items",
    "racing.tuning",
    "racing.story",
  ],
  foundation: [
    {
      path: "data/looks.json",
      schema: "looks",
      required: true,
      what: "the HUD, menu and portrait looks",
    },
    {
      path: "data/models.json",
      schema: "models",
      required: true,
      what: "vehicles, racers, item and coin models, scenery",
    },
    {
      path: "data/environments.json",
      schema: "environments",
      required: true,
      what: "the worlds the tracks are set in (sky, sun, fog, ground, look, mood, scatter sets)",
    },
    { path: "data/racers.json", schema: "racing.racers", required: true, what: "the racers" },
    { path: "data/karts.json", schema: "racing.karts", required: true, what: "the vehicle parts" },
    {
      path: "data/items.json",
      schema: "racing.items",
      required: true,
      what: "item odds and models",
    },
    { path: "data/tuning.json", schema: "racing.tuning", required: false, what: "the feel" },
    { path: "data/story.json", schema: "racing.story", required: false, what: "intro and ending" },
  ],
  levelSchema: "racing.track",
  levelPath: (index, designId) =>
    `data/tracks/${String(index + 1).padStart(2, "0")}-${designId}.json`,
  levelNotes:
    "the environment it is set in, its shape (a figure of eight, a hairpin, a coast road...), its branches and hazards",
  requiredText: () => [
    ...RACING_TEXT,
    ...CLASSES.map((c) => `class.${c.id}`),
    "cup.1.name",
    "cup.2.name",
  ],
  requiredLooks: () => [...RACING_LOOKS],
  orderFiles(_design: Design, draft: Draft): Record<string, DraftFile> {
    const tracks = levelFiles(draft, "racing.track").map(([p]) => levelIdOf(p));
    if (tracks.length === 0) return {};
    // one cup of up to six tracks; seven or eight make two cups, split evenly
    const cups = tracks.length <= CUP_SIZE ? 1 : 2;
    const per = Math.ceil(tracks.length / cups);
    const cupMap: Record<string, unknown> = {};
    const order: string[] = [];
    for (let i = 0; i < cups; i++) {
      const id = `cup-${i + 1}`;
      cupMap[id] = {
        name: `cup.${i + 1}.name`,
        tracks: tracks.slice(i * per, (i + 1) * per),
        pace: i * 0.05,
        look: id,
      };
      order.push(id);
    }
    return {
      "data/cups.json": {
        schema: "racing.cups",
        value: {
          cups: cupMap,
          order,
          classes: CLASSES.map((c) => ({ ...c, skill: [...c.skill], name: `class.${c.id}` })),
        },
      },
    };
  },
  familyProblems: () => [],
  minLevels: 3,
  depthTargets(challenge) {
    const b = TRACK_BANDS[Math.min(5, Math.max(1, Math.round(challenge)))]!;
    return `at least ${b.length} m of road, at least ${b.bends} bends tighter than 100 m radius, and ${b.features} track feature(s) (two boost pads, a jump, two surfaces, a branch, a hazard, 20 banked samples, a loop, wind, a lap change, three tight bends, 10 m of climb); the signature needs its own proof (see the guide). A track that falls short is called flat`;
  },
  facts: ["racers", "laps", "lead", "near", "coins"],
};
