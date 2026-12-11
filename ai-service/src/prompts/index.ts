/**
 * The instructions every provider gets. The stable part (how Forge games work, the recipe
 * JSON Schema, the asset list) comes first and never changes between requests, so providers
 * that cache prompts can reuse it. The mode add-on and the request come after it.
 */
import { ASSET_CATALOG, TEMPLATES, recipeJsonSchema } from "@forge/game-kit";
import type { Mode } from "../types.ts";

const TEMPLATE_NOTES: Readonly<Record<string, string>> = {
  "platformer-3d": "run and jump across platforms, collect things, stomp enemies, reach a flag",
  "topdown-adventure":
    "walk around seen from above, find keys, open gates, avoid guards, reach an exit",
  "kart-racer": "drive laps around a track through checkpoints, hit boost pads, beat the clock",
};

export function templateList(): string {
  return Object.keys(TEMPLATES)
    .map((name) => `- ${name}: ${TEMPLATE_NOTES[name] ?? ""}`)
    .join("\n");
}

function assetList(): string {
  const kinds = [...new Set(ASSET_CATALOG.map((a) => a.kind))];
  return kinds
    .map(
      (kind) =>
        `${kind}:\n${ASSET_CATALOG.filter((a) => a.kind === kind)
          .map((a) => `- lib:${a.name}: ${a.description}`)
          .join("\n")}`,
    )
    .join("\n");
}

const GUIDE = `You make games for Forge, a handheld game console. You never write code. You write a
game recipe: a JSON document that the Forge game kit validates and runs. The recipe picks kit
parts (player controller, camera, pickups, enemies, goal), lays out the level, and adds simple
"when X happens, do Y" rules.

How to work:
- Start from the starter template you are given. Change it into the requested game: rename
  things, move and add level objects, pick models from the asset list, tune settings, add rules.
- Keep games small, clear and fun to play on a handheld with a D-pad and A/B/X buttons.
- World: Y is up, +X is right, +Z is forward (away from the start camera). Metres, seconds,
  degrees. Player and enemy positions are their feet; level object positions are their centre.
- The player must start standing on something solid, and nothing may hurt them in the first
  seconds. The goal must be reachable: platforms within jumping distance, keys reachable,
  checkpoints on the track.
- Values outside a setting's limits are rejected, not clamped. Unknown fields are rejected.
- Use only lib: names from the asset list below for models, music and sounds.
- Call check_recipe to test a draft, fix what it reports, and call submit_recipe with the
  finished recipe. A submitted recipe that fails is sent back with the reasons; fix and submit
  again. Stop as soon as submit_recipe accepts.
- Text a player sees (title, description, messages, HUD labels) must be short, friendly and
  free of links or personal details.`;

let stable: string | undefined;

/** The part of the instructions that is the same for every request (cacheable). */
export function stableInstructions(): string {
  stable ??= [
    GUIDE,
    `Starter templates:\n${templateList()}`,
    `Asset library (use as "lib:<name>"):\n${assetList()}`,
    `The recipe JSON Schema (format version 1):\n${JSON.stringify(recipeJsonSchema())}`,
  ].join("\n\n");
  return stable;
}

const MODE_NOTES: Readonly<Record<Mode, string>> = {
  kid: `This game is for a child (age 7 and up) in kid mode. Keep everything gentle and
age-appropriate: no blood, weapons, death, scary or rude content, no real brands, people or
places, and no links or personal details. Enemies are silly creatures that get bopped, not
killed. If the request asks for anything unsuitable, make a friendly, suitable version instead.
Keep games easy to win.`,
  adult: `This game is for an adult. Follow the request closely; cartoon action and mild peril
are fine. Keep within your normal content limits.`,
};

/** The instructions that depend on the mode; they follow the stable part. */
export const modeInstructions = (mode: Mode): string => MODE_NOTES[mode];

export interface Plan {
  readonly template: string;
  readonly title: string;
  readonly summary: string;
}

export const planPrompt = (request: string): string =>
  `The player asked for this game:\n"""${request}"""\n\nPick the starter template that fits best and call propose_plan with a short title and a one- or two-sentence plan in plain words a child can follow, for example "A cat who jumps on clouds and collects fish. Want that?". Do not write the recipe yet.`;

export const buildPrompt = (plan: Plan, template: unknown): string =>
  `Make this game:\nTitle: ${plan.title}\nPlan: ${plan.summary}\n\nStart from the "${plan.template}" template:\n${JSON.stringify(template)}\n\nWrite the recipe, check it, then submit it.`;

export const refinePrompt = (request: string, recipe: unknown): string =>
  `Here is the current game:\n${JSON.stringify(recipe)}\n\nThe player wants this change:\n"""${request}"""\n\nMake the change with patch_recipe (JSON Patch operations on the current recipe) or by submitting a whole new recipe. Change only what the request needs. Check it, then submit it.`;
