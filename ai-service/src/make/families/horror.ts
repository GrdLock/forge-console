/** The 3D night-survival horror family (game-lib/src/horror/, guide "Night-survival horror"). */
import { horror as hr } from "@forge/game-lib";
import type { Design } from "../design.ts";
import type { Draft, DraftFile } from "../draft.ts";
import { type FamilyAdapter, levelFiles, levelIdOf } from "./types.ts";

/** Text keys the horror runtime shows itself (a test keeps this in step with the runtime). */
export const HORROR_TEXT = [
  "ui.battery",
  "ui.cam.rec",
  "ui.card.controls",
  "ui.card.go",
  "ui.card.night",
  "ui.caret",
  "ui.choose",
  "ui.close",
  "ui.continue",
  "ui.dawn",
  "ui.dawn.stats",
  "ui.digit",
  "ui.door.open",
  "ui.door.shut",
  "ui.found",
  "ui.found.quit",
  "ui.found.retry",
  "ui.gentle",
  "ui.go-lodge",
  "ui.hidden",
  "ui.journal.tasks",
  "ui.keys",
  "ui.lodge.desk",
  "ui.lodge.hatch",
  "ui.lodge.left",
  "ui.lodge.monitor",
  "ui.lodge.right",
  "ui.menu.begin",
  "ui.menu.continue",
  "ui.menu.helper.off",
  "ui.menu.helper.on",
  "ui.menu.leave",
  "ui.menu.night",
  "ui.menu.quit",
  "ui.menu.resume",
  "ui.menu.retry",
  "ui.monitor.hint",
  "ui.next",
  "ui.panel.hint",
  "ui.panel.sequence",
  "ui.paused",
  "ui.power",
  "ui.power.out",
  "ui.shutter.down",
  "ui.shutter.up",
  "ui.sneaking",
  "ui.subtitle",
  "ui.switch.down",
  "ui.switch.up",
  "ui.torch-off",
  "ui.torch-on",
  "ui.wrong",
] as const;

export const horrorFamily: FamilyAdapter = {
  family: "horror",
  dimension: "3d",
  library: "1.4",
  define: "defineHorror",
  heroOption: null,
  defineOptions: 'intro: "intro", ending: "ending"',
  signatures: hr.SIGNATURES,
  guideTrees: ["The look of a 3D game"],
  guideSections: [
    "Night-survival horror",
    "Files",
    "The building",
    "A night",
    "Threats",
    "What the bot holds you to",
    "Models (`models.json`)",
  ],
  art: ["models"],
  schemas: [
    "models",
    "environments",
    "horror.building",
    "horror.night",
    "horror.threats",
    "horror.story",
    "horror.tuning",
  ],
  foundation: [
    {
      path: "data/building.json",
      schema: "horror.building",
      required: true,
      what: "the whole building: floors, rooms (zones) with their surfaces, stairs, named doors and points, lights on circuits, cameras, furniture in every room, hiding places and the lodge",
    },
    {
      path: "data/threats.json",
      schema: "horror.threats",
      required: true,
      what: "the threats: model, senses, speeds, traits, catalogue card and rule",
    },
    {
      path: "data/models.json",
      schema: "models",
      required: true,
      what: "the threats' and props' models, made of primitives",
    },
    {
      path: "data/environments.json",
      schema: "environments",
      required: true,
      what: "the building's light and mood",
    },
    {
      path: "data/story.json",
      schema: "horror.story",
      required: true,
      what: "the intro and ending sequences, the credits, the title camera, and nights: the design's level ids in order as file stems (01-<first id>, 02-<second id>...), which is rewritten from the night files",
    },
    { path: "data/tuning.json", schema: "horror.tuning", required: false, what: "the feel" },
  ],
  levelSchema: "horror.night",
  levelPath: (index, designId) =>
    `data/nights/${String(index + 1).padStart(2, "0")}-${designId}.json`,
  levelNotes:
    "the rooms it opens, its new threat, rule or tool, its tasks and puzzle, and whether it ends with a Last Hour at the lodge",
  requiredText: () => [...HORROR_TEXT],
  requiredLooks: () => [],
  orderFiles(_design: Design, draft: Draft): Record<string, DraftFile> {
    const nights = levelFiles(draft, "horror.night").map(([p]) => levelIdOf(p));
    const story = draft.files["data/story.json"];
    if (nights.length === 0 || !story) return {};
    // the night order lives in the story file the foundation wrote: only that field is set
    return {
      "data/story.json": {
        schema: "horror.story",
        value: { ...(story.value as Record<string, unknown>), nights },
      },
    };
  },
  familyProblems: () => [],
  minLevels: 3,
  depthTargets(challenge) {
    const b = hr.NIGHT_BANDS[Math.min(5, Math.max(1, Math.round(challenge))) - 1]!;
    return `the night uses at least ${b.rooms} rooms (things to do or read in them), ${b.tasks} tasks, ${b.threats} threat kind(s), ${b.notes} things to read, a hiding place whenever a threat is out, and a Last Hour of at least ${b.visits} visits if it has one; the pilot must be able to finish it with the assist. A night that falls short is called flat`;
  },
  facts: ["nights", "tasks", "threats"],
};
