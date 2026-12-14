/**
 * The built-in asset library as the AI and the checks see it: every `lib:<name>` a recipe may
 * use, what kind of thing it is and a one-line description. Plain data, no files: the model,
 * sound and music files live in assets/library (see its manifest.json), and an adapter maps
 * names to files. A recipe that names something missing here still validates (format v1
 * checks only the format) and shows a plain shape, but the AI service rejects it.
 */
import type { PlayerAnimation } from "../runtime/engine.ts";

export type AssetKind =
  | "character" // a player model
  | "vehicle" // a player model for kart games
  | "enemy"
  | "pickup"
  | "prop" // trees, flags, gates: level objects and decor
  | "music" // world.music, loops
  | "sound"; // the sound action

export interface AssetEntry {
  /** Used as `lib:<name>`. */
  readonly name: string;
  readonly kind: AssetKind;
  /** One line for the AI: what it looks like. */
  readonly description: string;
  /** Named animations the model has (models only). Missing ones fall back to simple motion. */
  readonly animations?: readonly PlayerAnimation[];
}

const MOVES: readonly PlayerAnimation[] = ["idle", "move", "jump", "attack", "hurt"];
const CREATURE: readonly PlayerAnimation[] = ["idle", "move", "attack", "hurt"];

const character = (
  name: string,
  description: string,
  animations: readonly PlayerAnimation[] = MOVES,
): AssetEntry => ({ name, kind: "character", description, animations });
const vehicle = (name: string, description: string): AssetEntry => ({
  name,
  kind: "vehicle",
  description,
});
const enemy = (name: string, description: string): AssetEntry => ({
  name,
  kind: "enemy",
  description,
  animations: CREATURE,
});
const pickup = (name: string, description: string): AssetEntry => ({
  name,
  kind: "pickup",
  description,
});
const prop = (name: string, description: string): AssetEntry => ({
  name,
  kind: "prop",
  description,
});
const music = (name: string, description: string): AssetEntry => ({
  name,
  kind: "music",
  description,
});
const sound = (name: string, description: string): AssetEntry => ({
  name,
  kind: "sound",
  description,
});

export const ASSET_CATALOG: readonly AssetEntry[] = [
  // Player characters
  character("hero", "a cheerful round-headed hero in blue"),
  character("explorer", "a hooded ranger with a cape and quiver"),
  character("cat", "a small grey cat", ["idle", "move", "jump", "attack"]),
  // Vehicles
  vehicle("kart", "a purple go-kart with a helmeted driver"),
  vehicle("kart-red", "a pink go-kart with a helmeted driver"),
  // Enemies
  enemy("slime", "a green slime with little horns"),
  enemy("crab", "a beach crab"),
  enemy("beetle", "a buzzing bee-like bug that flies"),
  // Pickups
  pickup("star", "a gold star"),
  pickup("key", "a gold key"),
  pickup("fish", "an orange fish"),
  pickup("golden-fish", "a shiny golden fish, for a bonus"),
  pickup("gem-blue", "a blue gem"),
  pickup("gem-green", "a green gem"),
  pickup("gem-red", "a red gem"),
  pickup("heart", "a red heart that heals"),
  pickup("seashell", "a pink beach treasure (a pink gem)"),
  pickup("boost-pad", "a flat orange arrow on the ground"),
  // Props
  prop("flag", "a finish flag on a pole"),
  prop("start-arch", "a chequered start and finish arch"),
  prop("palm-tree", "a tall palm tree"),
  prop("pine-tree", "a pine tree"),
  prop("wooden-gate", "a wooden door that swings open"),
  prop("thorn-bush", "a dark green thorny bush"),
  // Music
  music("happy-tune", "bright and bouncy, for platformers"),
  music("surf-rock", "fast and sunny, for races"),
  music("amb-cave", "dripping cave ambience, a loop"),
  music("amb-wind", "windy ambience, a loop"),
  music("amb-sea", "sea waves ambience, a loop"),
  music("forest-walk", "calm and curious, for adventures"),
  music("sky-title", "a bright, easy chiptune for a title screen"),
  music("ww-title", "a broad brass and strings anthem over a march beat, for a wartime title"),
  music(
    "ww-coast",
    "a bright, heroic brass march at a gallop, for an arcade air battle over the sea",
  ),
  music("ww-fjord", "a fast, minor brass and strings march with a driving beat"),
  music("ww-delta", "a tense, staccato minor brass march, for marsh and river"),
  music("ww-ice", "a quick, cold minor brass piece over high strings, for ice and snow"),
  music("ww-docks", "a hard, riffing brass piece at a fast tempo, for a night raid"),
  music("ww-storm", "the fastest driving brass and strings piece, for a final battle"),
  music("ww-boss", "hard brass over a galloping beat and toms, for a boss"),
  music("ww-moon", "a quick, cheerful brass chase in a major key, for a bonus run"),
  music("sky-harbour", "a breezy, bouncy chiptune for a sunny sea"),
  music("sky-canyon", "a fast, driving chiptune for a canyon"),
  music("sky-marsh", "a slow, misty chiptune for a marsh"),
  music("sky-frost", "a crisp, sparkly chiptune for snow and ice"),
  music("sky-gears", "a busy, marching chiptune for a factory"),
  music("sky-storm", "a stormy, urgent chiptune for a finale"),
  music("sky-boss", "a quick chiptune for a boss fight"),
  // Sounds
  sound("ding", "a short bright ding"),
  sound("swing", "a stick swing"),
  sound("hit", "a soft thump for a hit"),
  sound("blip", "a tiny text blip"),
  sound("chime", "a bell chime for a found treasure"),
  sound("door", "a door opening"),
  sound("thud", "a heavy thud"),
  sound("splash", "a splash"),
  sound("roll", "a rolling whoosh"),
  sound("creak", "a creaking hinge"),
  sound("shot", "a soft quick shot, quiet enough to repeat"),
  sound("prop", "a propeller plane's engine passing by"),
  sound("guns", "a short burst of machine-gun fire"),
  sound("cannon", "a single heavy cannon shot"),
  sound("rocket", "a rocket hissing away"),
  sound("flak", "a dull anti-aircraft burst far off"),
  sound("boom-ship", "a big ship blowing up, with a groan of steel"),
  sound("splash-big", "a big splash of water"),
  sound("siren", "a short rising air-raid siren"),
  sound("radio", "a radio click, hiss and squelch"),
  sound("ww-clear", "a short brass fanfare over a snare roll, for clearing a stage"),
  sound("zap", "a laser zap"),
  sound("boom", "a small cartoon explosion"),
  sound("boom-big", "a big cartoon explosion, for a boss"),
  sound("bomb", "a whoosh then a blast, for a bomb"),
  sound("powerup", "a rising four-note power-up"),
  sound("medal", "sparkly chimes for a secret found"),
  sound("extend", "a short fanfare for an extra life"),
  sound("warn", "a friendly two-tone heads-up before a boss"),
  sound("graze", "a tiny tick, for a near miss"),
  sound("go", "a start signal"),
  sound("sparkle", "a magical sparkle"),
  sound("boing", "a springy bounce"),
  sound("gate-open", "a creaky gate opening"),
  sound("lap-bell", "a bell for a finished lap"),
  // Sounds the kit plays by itself (assets/feedback.ts); rules may use them too
  sound("pickup", "a cheerful pickup jingle"),
  sound("pop", "a soft pop, for a defeated enemy"),
  sound("hurt", "a bump, for getting hurt"),
  sound("fall", "a falling whistle"),
  sound("jump", "a short hop"),
  sound("swoosh", "a quick swoosh"),
  sound("win", "a happy fanfare"),
  sound("lose", "a sad trombone"),
];

const BY_NAME = new Map(ASSET_CATALOG.map((a) => [a.name, a]));

/** The catalog entry for `lib:<name>` (or a bare name), if the library has it. */
export function findAsset(ref: string): AssetEntry | undefined {
  return BY_NAME.get(ref.startsWith("lib:") ? ref.slice(4) : ref);
}

/** Every `lib:` reference anywhere in a recipe (or any JSON), in order, without repeats. */
export function libraryRefs(json: unknown): string[] {
  const found = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === "string") {
      if (/^lib:[a-z0-9][a-z0-9-]*$/.test(v)) found.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(json);
  return [...found];
}

/** `lib:` references the library doesn't have. */
export const unknownLibraryRefs = (json: unknown): string[] =>
  libraryRefs(json).filter((ref) => !findAsset(ref));
