/** The 2D vertical shooter family (game-lib/src/shooter/, guide "Vertical shooters"). */
import { shooter as sh } from "@forge/game-lib";
import type { Design } from "../design.ts";
import type { Draft, DraftFile } from "../draft.ts";
import { type FamilyAdapter, levelFiles, levelIdOf } from "./types.ts";

/** Callsigns for the high-score table: text keys the foundation writes. */
const CALLSIGNS = Array.from({ length: 12 }, (_, i) => `cs.${i + 1}`);

interface StageLike {
  readonly rows?: readonly string[];
}

/** Stage-select positions: a winding line across the map, left to right and back up. */
function mapPositions(ids: readonly string[]): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  const n = Math.max(1, ids.length - 1);
  ids.forEach((id, i) => {
    const t = i / n;
    out[id] = [Math.round(260 + t * 760), Math.round(520 - Math.sin(t * Math.PI) * 300)];
  });
  return out;
}

/** The row the camera starts at (the bottom of the stage), for the title and map scenes. */
const startRow = (stage: StageLike | undefined): number =>
  Math.max(0, Math.min(399, (stage?.rows?.length ?? 40) - 20));

export const shooterFamily: FamilyAdapter = {
  family: "shooter",
  dimension: "2d",
  library: "1.3",
  define: "defineShooter",
  heroOption: "craft",
  defineOptions: 'intro: "intro", ending: "ending"',
  // every stage ends in a boss, and a boss fight can use only these (game-lib's bossCannotUse)
  signatures: ["formation", "walls", "bomb", "floes", "roll", "chain", "remix"],
  guideTrees: [],
  guideSections: [
    "Vertical shooters",
    "Files",
    "A stage",
    "What the build and the bot hold you to",
    "Rules of the world and screens",
  ],
  art: ["looks", "themes", "backgrounds"],
  schemas: [
    "looks",
    "tiles",
    "backgrounds",
    "style2d",
    "shooter.world",
    "shooter.stage",
    "shooter.enemies",
    "shooter.patterns",
    "shooter.weapons",
    "shooter.bosses",
    "shooter.story",
    "shooter.hangar",
    "shooter.tuning",
  ],
  foundation: [
    {
      path: "data/looks.json",
      schema: "looks",
      required: true,
      what: "the craft (its look id is the hero's), its hangar colours, the foes, bosses and their parts, bullets, pickups, the HUD panels and menu panels",
    },
    {
      path: "data/tiles.json",
      schema: "tiles",
      required: true,
      what: "the tile themes seen from above (sea, land, city, ice...)",
    },
    {
      path: "data/backgrounds.json",
      schema: "backgrounds",
      required: true,
      what: "the aerial backdrops (under, low and high layers: sea-far, valley, cloud-shadows, mist, high-clouds)",
    },
    { path: "data/style.json", schema: "style2d", required: true, what: "the drawing style" },
    {
      path: "data/enemies.json",
      schema: "shooter.enemies",
      required: true,
      what: "the foes (air and ground), at least eight kinds across the game",
    },
    {
      path: "data/patterns.json",
      schema: "shooter.patterns",
      required: true,
      what: "the bullet patterns",
    },
    {
      path: "data/weapons.json",
      schema: "shooter.weapons",
      required: true,
      what: "the craft's weapons",
    },
    {
      path: "data/bosses.json",
      schema: "shooter.bosses",
      required: true,
      what: "a boss for every stage (each tests that stage's signature)",
    },
    {
      path: "data/story.json",
      schema: "shooter.story",
      required: true,
      what: "the intro and ending sequences (and after-<stage> ones if the design has them)",
    },
    {
      path: "data/hangar.json",
      schema: "shooter.hangar",
      required: true,
      what: "the craft's colours",
    },
    {
      path: "data/tuning.json",
      schema: "shooter.tuning",
      required: false,
      what: "the feel and effects",
    },
  ],
  levelSchema: "shooter.stage",
  levelPath: (index, designId) =>
    `data/stages/${String(index + 1).padStart(2, "0")}-${designId}.json`,
  levelNotes:
    "where it flies over (sea, coast, city, ice...), the foes it brings in, its set pieces, and its boss",
  requiredText: () => [...sh.REQUIRED_UI, ...CALLSIGNS],
  requiredLooks: () => [...sh.REQUIRED_LOOKS],
  orderFiles(_design: Design, draft: Draft): Record<string, DraftFile> {
    const stages = levelFiles(draft, "shooter.stage");
    if (stages.length === 0) return {};
    const ids = stages.map(([p]) => levelIdOf(p));
    const first = stages[0]![1].value as StageLike;
    const scene = { stage: ids[0]!, row: startRow(first) };
    return {
      "data/world.json": {
        schema: "shooter.world",
        value: {
          title: "game.title",
          stages: ids,
          titleScene: scene,
          callsigns: CALLSIGNS,
          map: mapPositions(ids),
          mapScene: scene,
          credits: [],
        },
      },
    };
  },
  familyProblems(bundle) {
    // the foundation has no stages yet, so no world file either (code writes it from the stages):
    // the stage check runs once there is a stage
    if (!Object.values(bundle.manifest.data).some((d) => d.schema === "shooter.stage")) return [];
    const craft = /\bcraft\s*:\s*"([a-z0-9._:-]+)"/.exec(bundle.code)?.[1];
    const schemas = Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    );
    return sh.checkShooter({
      definition: { family: "shooter", craft: craft ?? "", intro: "intro", ending: "ending" },
      data: bundle.data,
      schemas,
      text: bundle.text,
    });
  },
  minLevels: 3,
  depthTargets(challenge) {
    const b = sh.bandFor(Math.round(challenge));
    return `the pilot takes ${b.seconds[0]} to ${b.seconds[1]} s; at least ${b.waves} waves, ${b.enemyKinds} enemy kinds (40% new since the stage before), ${b.patternKinds} pattern kinds, ${b.setpieces} declared set piece(s) that are real, ${b.checkpoints} checkpoints, ${b.rest} calm stretches of 4 s with no enemy bullet, a peak of ${b.peak[0]} to ${b.peak[1]} bullets on screen, the craft hit at most ${b.hits} times with the assist; beats teach, danger, mix with the signature used four times. A stage that falls short is called flat. The whole game takes the pilot 18 to 32 minutes`;
  },
  facts: ["stages", "enemies", "patterns", "bosses", "bombs"],
};
