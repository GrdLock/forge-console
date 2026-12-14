/**
 * The instructions every provider gets. The stable part (how Forge games work, the recipe
 * JSON Schema, the asset list) comes first and never changes between requests, so providers
 * that cache prompts can reuse it. The mode add-on and the request come after it.
 */
import { type PlanStyle, styleHint } from "../style.ts";
import {
  ASSET_CATALOG,
  RECIPE_FORMAT_VERSION,
  SAMPLES,
  TEMPLATES,
  recipeJsonSchema,
} from "@forge/game-kit";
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

const GUIDE = `You make games for Forge, a handheld game console. You write a game recipe: a JSON
document that the Forge game kit validates and runs. The recipe picks kit parts (player
controller, camera, pickups, enemies, goal), lays out the level, and adds simple "when X
happens, do Y" rules.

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
- Text a player sees (title, description, messages, HUD labels, menus) must be short, friendly
  and free of links or personal details.

Bigger games (recipe format 2), when the request needs them:
- variables: numbers the game keeps ("coins": {"initial": 0, "max": 99}). Change them with the
  set and add actions; show up to 3 with hud.variables; put {coins} in a message to show one.
- Conditions test variables and score, health, lives, time, best: {"var": "keys", "op": ">=",
  "value": 3}, or {"all": [...]}, {"any": [...]}, {"not": {...}}. Use them in a rule's
  when.if, in an "if" item in a do list ({"action": "if", "test": ..., "then": [...], "else":
  [...]}), or with the "condition" event, which fires when its when.if becomes true.
- levels: more levels after the top-level one (which is level "main"). Each has its own
  level objects, entities, spawn and goal; "next" says where meeting the goal leads (the top-level
  "next" for main); the last level's goal wins. Ids are unique across all levels. Score, health,
  lives and variables carry over. goto jumps to a level; when.level limits a rule to one level.
- menus: a title screen, shop or choice that pauses the game. Open one with the menu action (at
  game.start for a title screen, or when a zone is entered for a shop). Options can have an
  "if" (greyed out otherwise) and a do list.
- save: {"bestScore": true} remembers the best score (best), {"level": true} the furthest
  level; variables with "save": true are kept too. The save action saves at once.
- scripts: only for logic rules can't express. Forge Script is a small JavaScript-like
  language (let, if, while, for, numbers, objects, lists; no functions, no joining text). It
  reads vars.<name>, score, health, lives, time, best, level, event and player, and calls rule
  actions as functions: addScore(5), show("door"), message({ text: "Hi" }). Run one with
  {"action": "run", "script": "<name>"}. Text it shows must be written in the script.
- Prefer rules and conditions; keep scripts short. Every level must be winnable.`;

let stable: string | undefined;

/** The part of the instructions that is the same for every request (cacheable). */
export function stableInstructions(): string {
  stable ??= [
    GUIDE,
    `Starter templates:\n${templateList()}`,
    `Asset library (use as "lib:<name>"):\n${assetList()}`,
    `An example that uses format 2 (variables, a shop menu, two levels, scripts, save data):\n${JSON.stringify(SAMPLES["key-dungeon"])}`,
    `The recipe JSON Schema (format version ${RECIPE_FORMAT_VERSION}):\n${JSON.stringify(recipeJsonSchema())}`,
  ].join("\n\n");
  return stable;
}

const MODE_NOTES: Readonly<Record<Mode, string>> = {
  kid: `This game is for a child (age 7 and up) in kid mode. Keep everything gentle and
age-appropriate: no blood, weapons, death, scary or rude content, no real brands, people or
places, and no links or personal details. Enemies are beaten without harm shown (they pop, flee,
are knocked out or fly away), never killed. If the request asks for anything unsuitable, make a
friendly, suitable version instead. Keep games easy to win. Any art style is fine (pixel art,
realistic, painterly, cartoon); these rules are about what happens, not how it looks.`,
  adult: `This game is for an adult. Follow the request closely, including its art style, setting
and tone. Action and peril are fine. Keep within your normal content limits.`,
};

/** The instructions that depend on the mode; they follow the stable part. */
export const modeInstructions = (mode: Mode): string => MODE_NOTES[mode];

export interface Plan {
  readonly template: string;
  readonly title: string;
  readonly summary: string;
  /** The art style, taken from the request (session 13d). Older plans have none. */
  readonly style?: PlanStyle;
  /** A few words on the style (an era, a named look), screened like the title. */
  readonly styleNote?: string;
}

export const planPrompt = (request: string): string => {
  const hint = styleHint(request);
  return `The player asked for this game:\n"""${request}"""\n\nPick the starter template that fits best and call propose_plan with a short title and a one- or two-sentence plan in plain words a child can follow, for example "A cat who jumps on clouds and collects fish. Want that?". Take the art style from the request (an era, "in the style of", a named look); cartoon is one choice, never the default.${hint ? ` The request suggests: ${hint.style} (${hint.note}).` : ""} Do not write the recipe yet.`;
};

/** The plan's style as one line for the build step, or nothing for an older plan. */
const styleLine = (plan: Plan): string =>
  plan.style ? `\nArt style: ${plan.style}${plan.styleNote ? ` (${plan.styleNote})` : ""}` : "";

export const buildPrompt = (plan: Plan, template: unknown): string =>
  `Make this game:\nTitle: ${plan.title}\nPlan: ${plan.summary}${styleLine(plan)}\n\nStart from the "${plan.template}" template:\n${JSON.stringify(template)}\n\nWrite the recipe, check it, then submit it.`;

export const refinePrompt = (request: string, recipe: unknown): string =>
  `Here is the current game:\n${JSON.stringify(recipe)}\n\nThe player wants this change:\n"""${request}"""\n\nMake the change with patch_recipe (JSON Patch operations on the current recipe) or by submitting a whole new recipe. Change only what the request needs. Check it, then submit it.`;
