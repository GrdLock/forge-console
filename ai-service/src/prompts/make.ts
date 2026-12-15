/**
 * The prompts for making game packages (session 14). Each task's instructions are a stable part
 * (cached by providers that cache: the same for every request of a family), then the mode part,
 * then the task itself. The guide is the one source: its sections are taken by heading.
 */
import { BUILTIN_MUSIC, BUILTIN_SOUNDS, dataJsonSchemas } from "@forge/game-lib";
import type { Design, DesignLevel } from "../make/design.ts";
import type { Draft } from "../make/draft.ts";
import { FAMILY_ADAPTERS, type FamilyAdapter } from "../make/families/index.ts";
import { idsOf, levelFiles, levelIdOf } from "../make/families/types.ts";
import { type StyleHint } from "../style.ts";
import type { Mode } from "../types.ts";
import { GENERAL_SECTIONS, guideSection, guideTree } from "./guide.ts";

const ROLE = `You make games for Forge, a handheld game console (a 5 inch 1280 x 720 screen, a D-pad, A B X Y, L R, Start and Select). A game is a package on the Forge game library: data files (JSON) plus a few lines of code, checked before anyone plays it. The library holds the systems; you choose and tune them.`;

const ORIGINAL = `Everything in a game is your own: its world, characters, names, story, level layouts, looks and the way the systems are combined. Never use characters, names, logos or places from existing games, shows, films or books, and never a real insignia, flag or brand. Forge has built-in reference games; they are examples of how the library works, never skeletons to fill in. Nothing from them (names, text, layouts, looks) may be reused, and a check compares every made game with them.`;

const STYLE = `Art style comes from the request: an era ("WWII", "1920s"), "in the style of", or a named look ("pixel art", "gritty", "painted", "noir"). The styles are cartoon, realistic, gritty, pixel, painterly, dark, minimal and custom. Cartoon is one choice among them, never the default: when the request says nothing about the look, pick the style that suits its subject and tone, and say why. A WWII air war is realistic and period; a haunted house is dark; a rusty city is gritty; a knight in a tower can be pixel art or painterly.`;

const MODE_NOTES: Readonly<Record<Mode, string>> = {
  kid: `This game is for a child (age 7 and up) in kid mode. Keep everything gentle and age-appropriate: no blood, gore, weapons that look real, death shown, scary or rude content, no real brands, people or places, and no links or personal details. Enemies are beaten without harm shown (they pop, flee, are knocked out or fly away). If the request asks for something unsuitable, make a friendly, suitable version instead. Keep games easy to finish. Any art style is fine (pixel art, realistic, painterly, cartoon...): these rules are about what happens, not how it looks. No picture or model files: use vector looks and pixels images.`,
  adult: `This game is for an adult. Follow the request closely, including its art style, setting and tone; never make it cute unless the request is. Action and peril are fine. Keep within your normal content limits. Until generated pictures arrive, draw with vector looks and pixels images (no picture files).`,
};

export const modeNote = (mode: Mode): string => MODE_NOTES[mode];

/** The opening paragraph of each family's guide section, for the design step. */
function familyOverview(f: FamilyAdapter): string {
  const heading: Record<string, string> = {
    platformer: "Levels (`platformer.level`)",
    racing: "Racing games",
    adventure: "Top-down adventures",
    shooter: "Vertical shooters",
    horror: "Night-survival horror",
  };
  const text = guideSection(heading[f.family] ?? f.family);
  const first = text.split("\n\n").slice(0, 3).join("\n\n");
  return `### ${f.family} (${f.dimension})\nLevel ideas (signatures): ${f.signatures.join(", ")}.\nFacts for "expect": levels, ${f.facts.join(", ")}.\nA level's notes say: ${f.levelNotes}.\n\n${first}`;
}

let designStable: string | undefined;
/** The design and questions steps' stable instructions. */
export function designInstructions(): string {
  designStable ??= [
    ROLE,
    ORIGINAL,
    STYLE,
    guideTree("Art style"),
    `## The kinds of game you can make\n\n${Object.values(FAMILY_ADAPTERS).map(familyOverview).join("\n\n")}`,
    `## Built-in music\n${BUILTIN_MUSIC.join(", ")}\n\n## Built-in sounds\n${BUILTIN_SOUNDS.join(", ")}`,
    `## Designing a game

Design the whole game before anything is built: a premise, a world, a small original cast, an art style with a palette of five to eight colours and its lettering, and an arc of levels. Each level has a challenge (1 for little kids to 5 hardest), one signature idea it is built around (used four times: safe, then with danger, then mixed with another idea, then a final test), a set piece (a chase, a climb, a timed race, a ride, a boss...) and a twist: what is new in it. The curve rises; each level adds something rather than repeating the last; the last level is a finale. Add one secret. Pick music from the built-in list. Say in "expect" what the request implies the game has, in the family's fact names where you know them (leave it empty if unsure).`,
  ].join("\n\n");
  return designStable;
}

const familyStable = new Map<string, string>();
/** The build steps' stable instructions for one family. */
export function buildInstructions(family: FamilyAdapter): string {
  const hit = familyStable.get(family.family);
  if (hit) return hit;
  const sections = [
    ...GENERAL_SECTIONS.map((s) => guideSection(s)),
    ...family.guideSections.map((s) => guideSection(s)),
    ...family.guideTrees.map((s) => guideTree(s)),
  ];
  const schemas = dataJsonSchemas(family.schemas);
  const text = [
    ROLE,
    ORIGINAL,
    `## How you work

You build one part of the game in each task, with tools. write_data stores a whole data file and checks it against its schema at once; patch_data changes one; write_text adds words to text.json; write_code writes a code module. Data files hold ids, keys, numbers and colours, never words: every word a player sees lives in text.json and is shown by key. Each task ends with its submit tool; a submission that fails comes back with the reasons: fix them and submit again. Stop as soon as a submission is accepted. Keep tool calls purposeful: write a file whole, then fix it with patch_data.

Look ids, theme ids and other ids are lower case: letters, digits, dots, dashes. Colours are #rrggbb.`,
    `## The library guide (${family.family})\n\n${sections.join("\n\n")}`,
    `## Data schemas (JSON Schema, by schema name)\n\n${Object.entries(schemas)
      .map(([name, json]) => `### ${name}\n${JSON.stringify(json)}`)
      .join("\n\n")}`,
  ].join("\n\n");
  familyStable.set(family.family, text);
  return text;
}

export const questionsPrompt = (request: string, hint: StyleHint | null): string =>
  `The player asked for this game:\n"""${request}"""\n\nIf the request leaves a big choice open (what kind of game, what it looks like, how hard), call ask_questions with up to three short questions, each with two to four short options a child can tap. If the request is clear enough to design from, call ask_questions with an empty list. Never ask for personal details.${hint ? ` The request suggests the style ${hint.style} (${hint.note}).` : ""}`;

export function designPrompt(options: {
  readonly request: string;
  readonly answers: readonly { readonly question: string; readonly answer: string }[];
  readonly hint: StyleHint | null;
  readonly families: readonly string[];
  readonly levelRange: readonly [number, number];
  readonly previous?: Design;
}): string {
  const answers = options.answers.length
    ? `\n\nThe player's answers:\n${options.answers.map((a) => `- ${a.question} ${a.answer}`).join("\n")}`
    : "";
  const previous = options.previous
    ? `\n\nThe player did not want the last design and asked for the change above. The last design was:\n${JSON.stringify(options.previous)}`
    : "";
  return `The player asked for this game:\n"""${options.request}"""${answers}${previous}

Design it and call propose_design. Kinds of game you can make now: ${options.families.join(", ")}. Make ${options.levelRange[0]} to ${options.levelRange[1]} levels. Take the art style from the request${options.hint ? ` (it suggests ${options.hint.style}: ${options.hint.note})` : "; it names none, so choose one that suits the subject and say why (cartoon only if it really fits)"}. The summary is one or two short sentences in plain words, ending with a question like "Want that?". Don't look for examples: this design is your own.`;
}

/** A short account of what the foundation has, for level and fix tasks. */
export function foundationSummary(draft: Draft, family: FamilyAdapter): string {
  const list = (s: Set<string>) => [...s].sort().join(", ") || "(none)";
  const levels = levelFiles(draft, family.levelSchema).map(([p]) => levelIdOf(p));
  return [
    `Looks: ${list(idsOf(draft, "looks"))}`,
    `Themes (tiles.json): ${list(idsOf(draft, "tiles"))}`,
    `Backgrounds: ${list(idsOf(draft, "backgrounds"))}`,
    idsOf(draft, "images").size ? `Pictures (images.json): ${list(idsOf(draft, "images"))}` : "",
    `Text keys: ${Object.keys(draft.text).length} (read text.json to see them)`,
    `Levels built so far: ${levels.join(", ") || "(none)"}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const designJson = (design: Design) => JSON.stringify(design);

export function foundationPrompt(design: Design, family: FamilyAdapter): string {
  const files = family.foundation
    .map((f) => `- ${f.path} (${f.schema})${f.required ? "" : " (optional)"}: ${f.what}`)
    .join("\n");
  const hero = design.cast[0]?.id ?? "hero";
  return `The game's design:\n${designJson(design)}

Build the foundation: everything except the levels (each level gets its own task after this; the world map or order of levels is written for you).

Files:
${files}
- text.json: game.title and game.description first, the text keys the game shows itself (call missing to see them) and every name you will need
- src/main.ts: export default ${family.define}({ ${[family.heroOption ? `${family.heroOption}: "${hero}"` : "", family.defineOptions ?? ""].filter(Boolean).join(", ")} }) and nothing else

Follow the design's style: its palette, lettering (style.json text roles) and look choices. Draw every look the game needs (the missing tool lists the ones its runtime draws) in that style. Call missing until nothing is missing, then submit_foundation.`;
}

export function levelPrompt(
  design: Design,
  level: DesignLevel,
  index: number,
  path: string,
  draft: Draft,
  family: FamilyAdapter,
  links?: string,
): string {
  return `The game's design:\n${designJson(design)}

What is built so far:
${foundationSummary(draft, family)}

Build level ${index + 1} of ${design.levels.length}: "${level.name}" (design id ${level.id}). Write it to ${path} (the file name is the level's id, ${levelIdOf(path)}); its title is a text key you add with write_text. Give it challenge ${level.challenge} and signature ${level.signature}. Its set piece: ${level.setPiece}. What is new: ${level.twist}. Notes: ${level.notes}.${links ? `\n\n${links}` : ""}

Use the themes, backgrounds and looks the foundation has. If this level needs a new one (a new place, a boss, a hazard's look), add it with patch_data on that file, keeping everything already there: earlier levels use it.

Depth targets for challenge ${level.challenge}: ${family.depthTargets(level.challenge)}.${advice(family, level)}

The level's name and set piece are promises the player sees: build what they name into it (a conveyor hall has conveyors, a flooded hall has water, a boss level has its boss in the arena). The look check compares the finished game's pictures with them.

Build it to the level-design rules: the signature in four beats, routes from challenge 2, a set piece, rest after hard parts, use the height. Then playtest_level, fix what it reports, and submit_level.`;
}

const advice = (family: FamilyAdapter, level: DesignLevel): string => {
  const text = family.levelAdvice?.(level);
  return text ? `\n\n${text}` : "";
};

export function fixPrompt(
  design: Design,
  draft: Draft,
  family: FamilyAdapter,
  problems: readonly string[],
): string {
  return `The game's design:\n${designJson(design)}

What is built:
${foundationSummary(draft, family)}

The finished game's checks found these problems:
${problems.map((p) => `- ${p}`).join("\n")}

Fix them with the tools (read_file, patch_data, write_data, write_text), playtest what you changed, then submit_fix.`;
}
