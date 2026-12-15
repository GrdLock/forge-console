/**
 * A game of its own (session 14b): no family fits, so the AI writes the rules with `defineGame`
 * on the library's building blocks. Code writes the skeleton from the design (the standard
 * screens' words, a stand-in for every id in the sheet, the drawing style); one task writes the
 * rules and the first level while another draws, then each later level is data.
 */
import { SCREEN_TEXT } from "@forge/game-lib";
import { addSheet } from "../art.ts";
import type { Design } from "../design.ts";
import { type Draft, ENTRY } from "../draft.ts";
import { type FamilyAdapter, levelFiles, levelIdOf } from "./types.ts";

export const CUSTOM_LIBRARY = "1.5";

const levelPath = (index: number, designId: string): string =>
  `data/levels/${String(index + 1).padStart(2, "0")}-${designId}.json`;

/** The level ids of a design, in play order (what `levels` in the code must list). */
export const customLevelIds = (design: Design): string[] =>
  design.levels.map((l, i) => levelIdOf(levelPath(i, l.id)));

/** The key a control's words are under: one key per thing done, so a D-pad shares one. */
export function controlKeys(design: Design): { button: string; key: string; does: string }[] {
  const seen = new Map<string, string>();
  return (design.custom?.controls ?? []).map((c) => {
    let key = seen.get(c.does);
    if (!key) {
      key = `ctl.${c.button}`;
      seen.set(c.does, key);
    }
    return { button: c.button, key, does: c.does };
  });
}

/** `style.json` from the design's style. */
export function styleFile(design: Design): Record<string, unknown> {
  const look = design.style.look2d;
  return {
    ...(look
      ? {
          tiles: {
            outline: look.outline,
            highlight: look.highlight,
            ...(look.pixel ? { rounding: 0 } : {}),
          },
          eye: look.eye,
          fx: look.fx,
          ...(look.pixel ? { pixel: { size: look.pixel } } : {}),
        }
      : {}),
    text: {
      title: { font: design.style.lettering.title },
      heading: { font: design.style.lettering.title },
      ...Object.fromEntries(
        ["body", "menu", "hud", "story", "small"].map((r) => [
          r,
          { font: design.style.lettering.body },
        ]),
      ),
    },
  };
}

function skeleton(design: Design, draft: Draft): void {
  Object.assign(draft.text, SCREEN_TEXT, {
    "game.title": design.title,
    "game.description": design.premise,
    "game.how": design.fit.coreLoop,
    "game.ending": design.finale,
  });
  customLevelIds(design).forEach((id, i) => {
    draft.text[`level.${id}`] = `${i + 1}. ${design.levels[i]!.name}`;
  });
  for (const c of controlKeys(design)) draft.text[c.key] = c.does;
  draft.files["data/style.json"] = { schema: "style2d", value: styleFile(design) };
  addSheet(draft, design);
}

const ART_2D = [
  { path: "data/looks.json", schema: "looks", required: false, what: "everything drawn" },
  {
    path: "data/images.json",
    schema: "images",
    required: false,
    what: "pixel-art pictures the looks show",
  },
  { path: "data/tiles.json", schema: "tiles", required: false, what: "the tile themes" },
  { path: "data/backgrounds.json", schema: "backgrounds", required: false, what: "backgrounds" },
  { path: "data/style.json", schema: "style2d", required: true, what: "the drawing style" },
] as const;
const ART_3D = [
  { path: "data/models.json", schema: "models", required: false, what: "everything that moves" },
  {
    path: "data/environments.json",
    schema: "environments",
    required: false,
    what: "the sky, light, fog and weather of each place",
  },
  { path: "data/looks.json", schema: "looks", required: false, what: "HUD icons" },
  { path: "data/style.json", schema: "style2d", required: true, what: "the lettering" },
] as const;
const SOUND = [
  { path: "data/sfx.json", schema: "sfx", required: false, what: "the sounds" },
  { path: "data/songs.json", schema: "songs", required: false, what: "the songs" },
] as const;

function adapter(dimension: "2d" | "3d"): FamilyAdapter {
  return {
    family: "custom",
    dimension,
    library: CUSTOM_LIBRARY,
    define: "defineGame",
    heroOption: null,
    signatures: [],
    guideTrees: ["Games of your own"],
    guideSections: [],
    schemas: [
      ...(dimension === "2d" ? ART_2D : ART_3D).map((f) => f.schema),
      ...SOUND.map((f) => f.schema),
    ],
    foundation: [...(dimension === "2d" ? ART_2D : ART_3D), ...SOUND],
    extraData: (path) =>
      /^data\/[a-z0-9][a-z0-9-]{0,39}\.json$/.test(path) ? "custom.data" : null,
    skeleton,
    ownCode: true,
    levelSchema: "custom.level",
    levelPath,
    levelNotes:
      "what its data says: the map or layout, what comes at the player and when, the target, and how it looks different",
    // the screens skip a key a game lacks, so only the title's own are needed
    requiredText: () => ["game.title", "game.description", "ui.play", "ui.resume", "ui.retry"],
    requiredLooks: () => [],
    orderFiles: () => ({}),
    familyProblems(bundle) {
      const out: string[] = [];
      const levels = Object.entries(bundle.manifest.data)
        .filter(([, d]) => d.schema === "custom.level")
        .map(([p]) => levelIdOf(p));
      for (const id of levels)
        if (!Object.values(bundle.sources).some((s) => s.includes(`"${id}"`)))
          out.push(`the code's levels list does not name "${id}"`);
      return out;
    },
    minLevels: 2,
    depthTargets: (challenge) =>
      `challenge ${String(challenge)} of 5: the bot's run takes about ${String(30 + challenge * 12)} to ${String(80 + challenge * 20)} s, and it is a little harder and different from the level before`,
    facts: [],
  };
}

export const custom2d: FamilyAdapter = adapter("2d");
export const custom3d: FamilyAdapter = adapter("3d");

/** The draft's level files in play order. */
export const customLevels = (draft: Draft): string[] =>
  levelFiles(draft, "custom.level").map(([p]) => levelIdOf(p));

export { ENTRY };
