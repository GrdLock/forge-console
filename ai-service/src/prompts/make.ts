/**
 * The prompts for making game packages (session 14). Each task's instructions are a stable part
 * (cached by providers that cache: the same for every request of a family), then the mode part,
 * then the task itself. The guide is the one source: its sections are taken by heading.
 */
import {
  AXES,
  AXIS_NAMES,
  clampToHard,
  LEVEL_WORDS,
  type Levels,
  STRICT,
} from "@forge/game-lib/content";
import { BUILTIN_MUSIC, BUILTIN_SOUNDS, dataJsonSchemas } from "@forge/game-lib";
import { type ArtItem, ART_FILES, ART_KINDS, ART_SCHEMAS, artLeft } from "../make/art.ts";
import { type Design, type DesignLevel, designJsonSchema } from "../make/design.ts";
import { type MadeBefore, madeBeforeNote } from "../make/before.ts";
import type { Draft } from "../make/draft.ts";
import { FAMILY_ADAPTERS, type FamilyAdapter } from "../make/families/index.ts";
import { controlKeys, customLevelIds } from "../make/families/custom.ts";
import { idsOf, levelFiles, levelIdOf } from "../make/families/types.ts";
import { type StyleHint } from "../style.ts";
import type { Mode } from "../types.ts";
import { GENERAL_SECTIONS, guideSection, guideTree } from "./guide.ts";
import { libraryReference } from "./reference.ts";

const ROLE = `You make games for Forge, a handheld game console (a 5 inch 1280 x 720 screen, a D-pad, A B X Y, L R, Start and Select). A game is a package on the Forge game library: data files (JSON) plus a few lines of code, checked before anyone plays it. The library holds the systems; you choose and tune them.`;

const ORIGINAL = `Everything in a game is your own: its world, characters, names, story, level layouts, looks and the way the systems are combined. Never use characters, names, logos or places from existing games, shows, films or books, and never a real insignia, flag or brand. Forge has built-in reference games; they are examples of how the library works, never skeletons to fill in. Nothing from them (names, text, layouts, looks) may be reused, and a check compares every made game with them.`;

const STYLE = `Art style comes from the request: an era ("WWII", "1920s"), "in the style of", or a named look ("pixel art", "gritty", "painted", "noir"). The styles are cartoon, realistic, gritty, pixel, painterly, dark, minimal and custom. Cartoon is one choice among them, never the default: when the request says nothing about the look, pick the style that suits its subject and tone, and say why. A WWII air war is realistic and period; a haunted house is dark; a rusty city is gritty; a knight in a tower can be pixel art or painterly.`;

const MODE_NOTES: Readonly<Record<Mode, string>> = {
  kid: `This game is for a child (age 7 and up) in kid mode. Keep everything gentle and age-appropriate: no blood, gore, weapons that look real, death shown, scary or rude content, no real brands, people or places, and no links or personal details. Enemies are beaten without harm shown (they pop, flee, are knocked out or fly away). If the request asks for something unsuitable, make a friendly, suitable version instead. Keep games easy to finish. Any art style is fine (pixel art, realistic, painterly, cartoon...): these rules are about what happens, not how it looks. No picture or model files: use vector looks and pixels images.`,
  adult: `This game is for an adult. Follow the request closely, including its art style, setting and tone; never make it cute unless the request is. Action and peril are fine. Keep within your normal content limits. Until generated pictures arrive, draw with vector looks and pixels images (no picture files).`,
};

/** What the AI is told about the child it is making for: levels and an age band, never a name. */
export interface Audience {
  readonly levels: Levels;
  readonly band: string;
}

/** The kid note for a child's levels. Strict reads as it always did (with the child's band). */
export function kidNote(audience: Audience): string {
  const l = clampToHard(audience.levels);
  const strict = AXES.every((a) => l[a] === STRICT[a]);
  if (strict) return MODE_NOTES.kid.replace("(age 7 and up)", `(${audience.band})`);
  const settings = AXES.map(
    (a) => `- ${AXIS_NAMES[a]}: ${LEVEL_WORDS[a][l[a]]} (level ${l[a]} of 3)`,
  ).join("\n");
  return `This game is for a child (${audience.band}) in kid mode, and a grown-up has set what it may hold. These are the most it may contain on each axis, and the game must declare in content what it really holds, never less:\n${settings}\nNever any blood or gore, death shown, real brands, people or places, nudity, drink, drugs or gambling, and no links or personal details. A weapon that looks real never fits. A scary or fighting game stays inside the levels above, and the words in it stay inside the language level (level 0 is clean words only; level 1 allows only the mild words "damn" and "crap"). If the request asks for more than these settings allow, make a suitable version instead. Keep games easy to finish. Any art style is fine: these rules are about what happens, not how it looks. No picture or model files: use vector looks and pixels images.`;
}

export const modeNote = (mode: Mode, audience?: Audience): string =>
  mode === "kid" && audience ? kidNote(audience) : MODE_NOTES[mode];

/**
 * What each kind of game is for and not for (session 14b): the design step's routing rubric. A
 * test holds it to one line for every family, and the guide's "Which kind of game" repeats it.
 */
export const FAMILY_RUBRIC: Readonly<Record<Design["family"], string>> = {
  platformer:
    "run and jump through side-on levels to a goal. Not for endless runners (no goal to reach), puzzles on a grid, or fighting games.",
  racing:
    "drive or ride on tracks, in laps or along a course, against rivals. Not for vehicles with no track, open-world driving, or sports with a ball.",
  adventure:
    "explore top-down places, talk to people, use tools, solve puzzles, fight gently, follow a story. Not for twin-stick shooting, farming, or tactics.",
  shooter:
    "fly a craft up a vertically scrolling stage, shooting waves and bosses. Not for shooters that scroll sideways, twin-stick arenas, first-person shooting, or tower defence.",
  horror:
    "survive nights in a building in first person while something hunts you, with lamps, cameras and tasks. Only when the request itself says haunted, survive, hunted, a night watch or the like. Not for exploring a maze, catacombs or a house, however dark, or a scary game of another kind.",
  custom:
    "everything else: any game whose core loop is none of the above. Puzzle boards, falling blocks, match three, cards, board games, tower defence, strategy, sports, rhythm, endless runners, mazes, farming and other sims, fighting, twin-stick arenas, sideways shooters, pinball, and any new idea.",
};

const ROUTING = `## Which kind of game

First say the request's core loop in one sentence: what the player does over and over. Then pick the kind of game by that loop, never by its theme or a word in it ("space" doesn't mean shooter, "race" doesn't always mean racing):

${Object.entries(FAMILY_RUBRIC)
  .map(([family, text]) => `- ${family}: ${text}`)
  .join("\n")}

Judge what the request says, not what you could add to it: if you would have to invent a hunter, a rival, a goal or a track the request doesn't mention before a family fits, the kind is custom.

Never bend a request to fit a family: a football game isn't a racing game, and a farm isn't an adventure. If a player who asked for this would say "that's not what I meant", the kind is custom. Put the loop and the reason in "fit".`;

const CUSTOM_DESIGN = `### custom (2d or 3d, your choice)
A game written for this request on the library's building blocks: boards, bodies in 2D and 3D, paths, turns and cards, waves, a song clock, menus, cameras. Design it as a person who loves this kind of game would: the rules players expect, done properly, and one idea of its own. Choose 2D unless the request says 3D, first person or low-poly, or plainly needs depth. No online play.

It needs two more parts:

"custom": { "dimension", "camera" (how it is seen; the play area fills the 32 x 18 tile screen), "goal" ("win": finish something; "score": as much as possible until it ends; "survive": last a time; "versus": beat an opponent), "controls" (each button it uses and what it does in two or three words, never Start; use the same words for the four directions), "rules" (3 to 14 exact sentences with numbers: sizes, speeds, timings, scores, what wins and loses, how feedback looks), "mechanics" (2 to 12, each with the level it first appears in; the first level introduces few), "pilot" ("code": the right move is easy to work out, as in puzzles, cards, rhythm, tower defence; "search": the bot tries buttons ahead, as in dodging and arenas; and how it decides), "facts" (1 to 6 names in camelCase of numbers the code can report that show the game has what was asked, such as towers, cards, columns) }

"sheet": the ids of everything it will name, each with a few words on what it looks or sounds like: "looks" (2D: characters, pieces, items, shots, icons; w and h in tiles as drawn on screen), "themes" (2D tile colours, if it has tiles; say what codes 1, 2, 3... are), "backgrounds" (2D), "models" (3D; w, h, d in metres), "environments" (3D), "sounds" (6 to 14 short ones for its actions), "songs" (1 to 3). Looks and models are 6 to 20; a HUD icon in 3D is a look. Size looks as they should be seen: the play fills the screen, so two fighters are 8 to 10 tiles tall, a pitch's players about 2, a tower 1.5 to 2; and say which poses a figure needs (punch, kick, block, crouch). Levels that are different places have their own background, theme or environment.

A level here is a level or round of the game: a speed or mode, an opponent, a duel, a song, a wave set, a season, a map. Its "signature" is the id of the mechanic it is built around, its "notes" say what its data holds, and "goal" may differ from the game's. "expect" uses your own fact names.`;

/** The opening paragraph of each family's guide section, for the design step. */
function familyOverview(f: FamilyAdapter): string {
  if (f.ownCode) return CUSTOM_DESIGN;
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
    ROUTING,
    `## The kinds of game you can make\n\n${Object.values(FAMILY_ADAPTERS).map(familyOverview).join("\n\n")}`,
    `## Built-in music\n${BUILTIN_MUSIC.join(", ")}\n\n## Built-in sounds\n${BUILTIN_SOUNDS.join(", ")}`,
    `## Designing a game

Design the whole game before anything is built: a premise, a world, a small original cast, an art style with a palette of five to eight colours and its lettering, and an arc of levels. Each level has a challenge (1 for little kids to 5 hardest), one signature idea it is built around (used four times: safe, then with danger, then mixed with another idea, then a final test), a set piece (a chase, a climb, a timed race, a ride, a boss...) and a twist: what is new in it. The curve rises; each level adds something rather than repeating the last; the last level is a finale. Add one secret. Pick music from the built-in list. Give the "sheet" for a family game too: its places (2D: a theme and a background for each different place; 3D: an environment for each) and a look (2D) or model (3D) for each foe, boss, person, vehicle and special thing of its own, with w, h (and d) that fit; leave sounds and songs empty, and leave out what the family draws itself (hearts, coins, signs, panels). The hero is the first of the cast, and its id is its look. Say in "expect" what the request implies the game has, in the family's fact names where you know them (leave it empty if unsure).

propose_design takes the design as one object of exactly this shape (JSON Schema; no other keys, and every text within its maxLength):

${JSON.stringify(designJsonSchema())}`,
  ].join("\n\n");
  return designStable;
}

const familyStable = new Map<string, string>();
const OWN_WORK = `## How you work

You build one part of the game in each task, with tools, while other tasks build other parts. The first try should be whole and good: think the game through, then write it. Send independent tool calls side by side in one turn. Words a player sees live in text.json and are shown by key; data and code hold ids, keys, numbers and colours. Each task ends with its submit tool; a submission that fails comes back with the reasons: fix them (patch_code and patch_data change a piece without sending it all again) and submit again. Stop as soon as a submission is accepted. Don't explain or summarise: only the tools matter.`;

/** The sections about drawing, for the art task (with the art files' schemas). */
const ART_SECTIONS: Readonly<Record<"2d" | "3d", readonly string[]>> = {
  "2d": ["Pictures", "`looks.json`", "`tiles.json`", "`backgrounds.json`"],
  "3d": ["Models (`models.json`)", "The look of a 3D game", "`looks.json`"],
};

/** A game of its own: the rules and levels tasks read the library, the art task how to draw. */
function ownInstructions(family: FamilyAdapter, role: "code" | "art"): string {
  if (role === "art")
    return [
      ROLE,
      ORIGINAL,
      OWN_WORK,
      guideSection("Art style"),
      ...ART_SECTIONS[family.dimension].map((s) => guideSection(s)),
      guideSection("Looks, sounds and songs for a game of your own"),
      `## Data schemas (JSON Schema, by schema name)\n\n${Object.entries(
        dataJsonSchemas([...family.schemas]),
      )
        .map(([name, json]) => `### ${name}\n${JSON.stringify(json)}`)
        .join("\n\n")}`,
    ].join("\n\n");
  return [
    ROLE,
    ORIGINAL,
    OWN_WORK,
    guideSection("`text.json`"),
    guideSection("What may reach the screen"),
    guideTree("Games of your own"),
    `Built-in sounds: ${BUILTIN_SOUNDS.join(", ")}.\nBuilt-in music: ${BUILTIN_MUSIC.join(", ")}.`,
    `## The library, as \`forge:lib\` declares it\n\n${libraryReference(family.dimension)}`,
  ].join("\n\n");
}

/**
 * What the local profile's prompts leave out (session 19): a small model on a home PC has a 32k
 * context, and these sections are about what that route never does (pictures and painting,
 * packaging, saves and testing that the code already handles).
 */
const LEAN_DROP: ReadonlySet<string> = new Set([
  "A package is a folder",
  "The manifest",
  "Art style",
  "Pictures",
  "Saves",
  "How a game is tested",
  "Helper mode",
]);
const LEAN_DROP_SCHEMAS: ReadonlySet<string> = new Set(["images", "style2d"]);

/** The build steps' stable instructions for one family; `lean` is the local profile's diet. */
export function buildInstructions(
  family: FamilyAdapter,
  role: "code" | "art" = "code",
  lean = false,
): string {
  const key = `${family.family} ${family.dimension} ${role}${lean ? " lean" : ""}`;
  const hit = familyStable.get(key);
  if (hit) return hit;
  if (family.ownCode) {
    const own = ownInstructions(family, role);
    familyStable.set(key, own);
    return own;
  }
  const sections = [
    ...GENERAL_SECTIONS.filter((s) => !lean || !LEAN_DROP.has(s)).map((s) => guideSection(s)),
    ...family.guideSections.map((s) => guideSection(s)),
    ...family.guideTrees.map((s) => guideTree(s)),
  ];
  const schemas = Object.fromEntries(
    Object.entries(dataJsonSchemas(family.schemas)).filter(
      ([name]) => !lean || !LEAN_DROP_SCHEMAS.has(name),
    ),
  );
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
  familyStable.set(key, text);
  return text;
}

export const questionsPrompt = (request: string, hint: StyleHint | null, chosen = ""): string =>
  `The player asked for this game:\n"""${request}"""${chosen}\n\nIf the request leaves a big choice open (what kind of game, what it looks like, how hard), call ask_questions with up to three short questions, each with two to four short options a child can tap. If the request is clear enough to design from, call ask_questions with an empty list. Never ask for personal details.${hint ? ` The request suggests the style ${hint.style} (${hint.note}).` : ""}`;

export function designPrompt(options: {
  readonly request: string;
  readonly answers: readonly { readonly question: string; readonly answer: string }[];
  readonly hint: StyleHint | null;
  readonly families: readonly string[];
  readonly levelRange: readonly [number, number];
  readonly previous?: Design;
  /** Games already made on this console in this mode, screened (session 16). */
  readonly madeBefore?: readonly MadeBefore[];
  /** What the player chose first (pickNote), when they did. */
  readonly chosen?: string;
}): string {
  const answers = options.answers.length
    ? `\n\nThe player's answers:\n${options.answers.map((a) => `- ${a.question} ${a.answer}`).join("\n")}`
    : "";
  const previous = options.previous
    ? `\n\nThe player did not want the last design and asked for the change above. The last design was:\n${JSON.stringify(options.previous)}`
    : "";
  return `The player asked for this game:\n"""${options.request}"""${answers}${previous}${madeBeforeNote(options.madeBefore ?? [])}${options.chosen ?? ""}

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

/** Files the art task writes while the rules are written. */
export const isArtFile = (family: FamilyAdapter, path: string): boolean =>
  path === "data/images.json" || family.art.some((k) => ART_FILES[k].path === path);

export function foundationPrompt(design: Design, family: FamilyAdapter, draft: Draft): string {
  const files = family.foundation
    .filter((f) => !isArtFile(family, f.path) && f.schema !== "style2d")
    .map((f) => `- ${f.path} (${f.schema})${f.required ? "" : " (optional)"}: ${f.what}`)
    .join("\n");
  const ids = family.art.map((k) => {
    const file = ART_FILES[k];
    return `${k}: ${[...idsOf(draft, file.schema)].join(", ") || "(none yet)"}`;
  });
  return `The game's design:\n${designJson(design)}

Build the game's rules: everything except the levels and the art (each level gets its own task after this; the world map or order of levels is written for you). Another task is drawing these right now, and plain stand-ins are in place, so name them freely:
${ids.join("\n")}
If the rules need one that isn't there (a foe's look, a vehicle's model, a boss), add it with need_art, saying what it looks like. src/main.ts and style.json are written.

Files:
${files}
- text.json: the text keys the game shows itself (call missing to see them) and every name you will need

Write them all in as few turns as you can, side by side, then call missing until nothing is missing, then submit_foundation.`;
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

// ---- a game of its own (session 14b) -----------------------------------------------------------

/** The parts of a design the rules task needs (the art task has its own words for the looks). */
function ownDesign(design: Design): string {
  const { summary: _summary, music: _music, secret, ...rest } = design;
  void _summary;
  void _music;
  return JSON.stringify({ ...rest, secret });
}

const artLine = (i: ArtItem): string =>
  `${i.id}${i.w !== undefined ? ` (${[i.w, i.h, i.d].filter((n) => n !== undefined).join(" x ")})` : ""}: ${i.what}`;

export function corePrompt(
  design: Design,
  family: FamilyAdapter,
  path: string,
  failure?: string,
): string {
  const ids = customLevelIds(design);
  const first = design.levels[0]!;
  const c = design.custom!;
  return `The game's design:
${ownDesign(design)}

You write its rules: all of its code, the words it needs, any tables of its own and its first level. Another task is drawing the pictures and making the sounds in the ids sheet right now; plain stand-ins are in place, so you can name every id in the sheet and try the game at once. If you need one that isn't there, need_art adds it. Use the ids exactly; sizes are in the sheet (a look's w and h in tiles${family.dimension === "3d" ? ", a model's w, h, d in metres with its feet at y 0 unless it is a ball" : ""}).

Already written for you: the standard screens' words, game.title, game.how, game.ending, level names (${ids.map((id) => `level.${id}`).join(", ")}), and the controls' words.

defineGame needs: dimension "${c.dimension}"; controls { ${controlKeys(design)
    .map((k) => `${k.button}: "${k.key}"`)
    .join(
      ", ",
    )} }; levels [${ids.map((id) => `"${id}"`).join(", ")}] (all of them, though only the first has its data file yet); goal "${c.goal}"; facts ${c.facts.join(", ")}.

Write:
1. write_text: the words of the HUD, hints and messages, and game.how again as one or two helpful sentences.
2. The code, in src/main.ts (and one or two more modules if it passes about 500 lines; a module is written before the one that imports it). It must do everything every level of the design needs, including the mechanics of later levels, all steered by level data, since later levels are written as data only.
3. ${path} (schema custom.level): level 1, "${first.name}", challenge ${first.challenge}. Put a comment at the top of the code saying what every field of a level's data means: the tasks that write the other levels read it.
Then try_game, fix what it finds, and submit_core.

Someone is waiting to play. Settle the state and the rules in a few lines of thought, then write the code straight into write_code: don't draft it in your head first, and don't read files or the guide you already have here. Send the words, the code and the level in one turn. The type check and the bot answer in seconds, so a slip costs less than checking everything beforehand.

Make it a proper game of its kind, not a toy: all of its rules, smooth movement, feedback for every action, a HUD that says what matters, a full screen, and an opponent or a challenge worth playing against.${failure ? `\n\nAn earlier try at this stopped before it was done. What it wrote is still there (read_file src/main.ts); carry on from it. Its last problem:\n${failure}` : ""}`;
}

export function artPrompt(
  design: Design,
  family: FamilyAdapter,
  items: readonly ArtItem[],
): string {
  const byKind = ART_KINDS.map((k) => [k, items.filter((i) => i.kind === k)] as const).filter(
    ([, list]) => list.length,
  );
  const pixel = design.style.look2d?.pixel;
  return `A game called "${design.title}" is being made: ${design.premise}
${design.fit.coreLoop}
World: ${design.world.setting}; ${design.world.tone}.${design.custom ? `\nSeen: ${design.custom.camera}.` : ""}
Style: ${JSON.stringify(design.style)}
Levels: ${design.levels.map((l) => `${l.name} (${l.notes})`).join("; ")}

You make its pictures, places, sounds and songs. Plain stand-ins are in place for all of these; replace every one with write_art (several kinds side by side in one turn):

${byKind
  .map(
    ([k, list]) =>
      `${k} (${ART_FILES[k].path}, schema ${ART_FILES[k].schema}):\n${list.map((i) => `- ${artLine(i)}`).join("\n")}`,
  )
  .join("\n\n")}

${
  family.dimension === "2d"
    ? `Draw each look at the size given, or where none is given the size the guide says or that fits (its box is x from -w/2 to w/2 and y from -h to 0), filling that box, with enough shapes (6 to 20 for a character or a main piece, fewer for small things) to be clearly what it is, in the named style: light and dark sides, a readable outline shape, details. Characters have animated parts (legs, arms) for the states they use. An artist paints over each character later and has to keep its parts' places and sizes, so get the body right: a realistic adult is 7 to 7.5 heads tall with shoulders two heads wide, legs half the height, and limbs that overlap the body where they join; a cartoon one may be 3 to 5 heads. Never a thin pole with a tiny head. Someone who fights stands in a fighting stance, knees bent and arms up, not to attention. Things of one set (gems, cards, units) must differ in both colour and shape. Looks must stand out from the backgrounds and themes behind them.${pixel ? " Pixel art: build looks from small square rects on an even grid, or draw them as pixels images in images.json (write_data) and show them with an image shape." : ""} Give the background depth with several layers that fit the place, calm behind the play area.`
    : `Build each model from enough parts (6 to 24 for a main thing) to be clearly what it is, at the size given, standing on y 0 with its front toward +z (a ball or something that turns about itself is centred on y 0), in the named style and with fitting surfaces; use smooth for round things. Moving creatures have parts with roles (bob, sway, wiggle). Light each environment so the play area reads well: a bright enough ambient, fog that starts beyond where the player must see.`
} Sounds are short and clear and not harsh (volume 0.2 to 0.6). A song is 8 to 24 bars (several patterns), with a bass, a tune and drums where they fit, in the mood of the game.

Do it in as few turns as you can: all of a kind in one write_art call, several kinds side by side. When everything is done, submit_art.`;
}

/** The whole code, for a task that writes data for it. */
const codeListing = (draft: Draft): string =>
  Object.entries(draft.sources)
    .map(([p, s]) => `${p}:\n\`\`\`ts\n${s}\n\`\`\``)
    .join("\n\n");

const ownFiles = (draft: Draft): string =>
  Object.entries(draft.files)
    .filter(([, f]) => !ART_SCHEMAS.has(f.schema))
    .map(([p, f]) => `${p}: ${JSON.stringify(f.value)}`)
    .join("\n\n");

export function ownLevelPrompt(
  design: Design,
  level: DesignLevel,
  index: number,
  path: string,
  draft: Draft,
  family: FamilyAdapter,
  failure?: string,
): string {
  return `The game's design:
${ownDesign(design)}

The game's code:
${codeListing(draft)}

Its data so far:
${ownFiles(draft)}

${foundationSummary(draft, family)}

Write level ${index + 1} of ${design.levels.length}: "${level.name}". Write it to ${path} (schema custom.level), in the form the code reads. Challenge ${level.challenge} of 5 (${family.depthTargets(level.challenge)}). It is built around ${level.signature}. Its set piece: ${level.setPiece}. What is new: ${level.twist}. Notes: ${level.notes}.${level.goal ? ` Goal: ${level.goal}.` : ""} Give it its own place (a theme, background or environment of the sheet where there is one for it) and stars.

Other tasks write the other levels now, so change nothing but this level's file and words (new keys start with level.${levelIdOf(path)}.). Work out that it can be done: the test bot must win it with the assist. Then playtest_level, fix what it reports, and submit_level. If the code can't do what this level needs, say exactly what is missing with needs_code.${failure ? `\n\nAn earlier try at this level stopped with:\n${failure}` : ""}`;
}

export function codeFixPrompt(
  design: Design,
  draft: Draft,
  requests: readonly { level: string; change: string }[],
): string {
  return `The game's design:
${ownDesign(design)}

The game's code:
${codeListing(draft)}

Its data so far:
${ownFiles(draft)}

The tasks that write levels need these changes to the code:
${requests.map((r) => `- for level ${r.level}: ${r.change}`).join("\n")}

Make them with patch_code, keeping every level that already works working (their data keeps its form; new fields have defaults). Keep the comment that explains the level data right. Then submit_fix: the bot plays the finished levels again.`;
}

export function ownFixPrompt(
  design: Design,
  draft: Draft,
  family: FamilyAdapter,
  problems: readonly string[],
): string {
  const left = artLeft(draft);
  return `The game's design:
${ownDesign(design)}

The game's code:
${codeListing(draft)}

Its data so far:
${ownFiles(draft)}

${foundationSummary(draft, family)}

The finished game's checks found these problems:
${problems.map((p) => `- ${p}`).join("\n")}${left.length ? `\n\nStill plain stand-ins (write_art): ${left.map(artLine).join("; ")}` : ""}

Fix them with the tools (patch_code, patch_data, write_data, write_art, write_text; read_file shows the looks and models), playtest what you changed, then submit_fix.`;
}
