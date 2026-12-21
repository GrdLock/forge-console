/** A small, complete platformer draft for tests: what a model's foundation and levels write. */
import SLOTS from "../examples/slots.json" with { type: "json" };
import type { Draft } from "../make/draft.ts";
import { newDraft } from "../make/draft.ts";
import { PLATFORMER_LOOKS, PLATFORMER_TEXT } from "../make/families/platformer.ts";
import type { Mode } from "../types.ts";

const box = (fill: string) => ({
  size: [0.4, 0.8],
  parts: [{ shapes: [{ t: "rect", x: -0.4, y: -0.8, w: 0.8, h: 0.8, fill }] }],
});

export const LEVEL_ROWS = [
  "                                        ",
  "                                        ",
  "                                        ",
  "                    ==                  ",
  "  P         *  *          *        G    ",
  "########################################",
  "########################################",
  "########################################",
];

export function levelFile(title: string, rows: readonly string[] = LEVEL_ROWS) {
  return {
    title,
    theme: "stone",
    background: "dusk",
    music: "forest-walk",
    rows: [...rows],
    challenge: 1,
    signature: "slopes",
  };
}

/** The foundation alone (no levels, no map). */
export function foundationDraft(mode: Mode = "adult"): Draft {
  const draft = newDraft({
    id: "tower-knight",
    family: "platformer",
    dimension: "2d",
    library: "1.3",
    mode,
    content: {
      scary: 0,
      violence: 0,
      jumpScares: 0,
      cartoonViolence: 0,
      realisticViolence: 0,
      blood: 0,
      darkThemes: 0,
      language: 0,
    },
  });
  draft.text = {
    "game.title": "Tower Knight",
    "game.description": "A knight climbs a crumbling tower.",
    // words, with the value slot the runtime fills where it has one
    ...Object.fromEntries(
      PLATFORMER_TEXT.map((k) => {
        const slot = (SLOTS.platformer as Record<string, string[] | undefined>)[k]?.[0];
        return [k, `${k.slice(3).replace(/-/g, " ")}${slot ? ` ${slot}` : ""}`];
      }),
    ),
  };
  draft.text["ui.lanterns"] = "Lanterns {0} of {1}";
  draft.files["data/looks.json"] = {
    schema: "looks",
    value: Object.fromEntries([
      ["knight", box("#8a8f99")],
      ...PLATFORMER_LOOKS.map((id) => [id, box("#c9a227")]),
    ]),
  };
  draft.files["data/tiles.json"] = {
    schema: "tiles",
    value: {
      stone: { styles: { "1": { fill: "#4a4a52", edge: "#2a2a30" } } },
      map: { styles: { "1": { fill: "#3a3a40", edge: "#222226" } } },
    },
  };
  draft.files["data/backgrounds.json"] = {
    schema: "backgrounds",
    value: {
      dusk: { sky: ["#2b2d42", "#8d99ae"], layers: [] },
      map: { sky: ["#2b2d42", "#8d99ae"], layers: [] },
    },
  };
  draft.files["data/style.json"] = {
    schema: "style2d",
    value: { tiles: { outline: 0, highlight: false }, eye: "none" },
  };
  draft.sources["src/main.ts"] =
    'import { definePlatformer } from "forge:lib";\n\nexport default definePlatformer({ player: "knight" });\n';
  return draft;
}

/** The foundation plus `n` levels (`data/levels/0i-step-i.json`) and their titles. */
export function platformerDraft(n = 3, mode: Mode = "adult"): Draft {
  const draft = foundationDraft(mode);
  for (let i = 1; i <= n; i++) {
    const id = `0${String(i)}-step-${String(i)}`;
    draft.text[`level.${id}.title`] = `Step ${String(i)}`;
    draft.files[`data/levels/${id}.json`] = {
      schema: "platformer.level",
      value: levelFile(`level.${id}.title`),
    };
  }
  return draft;
}
