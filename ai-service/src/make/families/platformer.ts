/** The 2D platformer family (game-lib/src/platformer/, guide "Levels" and "Level design"). */
import { CHALLENGE_BANDS, MECHANICS } from "@forge/game-lib";
import type { Design } from "../design.ts";
import type { Draft, DraftFile } from "../draft.ts";
import { type FamilyAdapter, levelFiles, levelIdOf } from "./types.ts";

/** Text keys the platformer runtime shows itself (its screens, HUD, map and stall). */
export const PLATFORMER_TEXT = [
  "ui.start",
  "ui.continue",
  "ui.paused",
  "ui.resume",
  "ui.helper-on",
  "ui.helper-off",
  "ui.quit-map",
  "ui.back-title",
  "ui.complete",
  "ui.lanterns",
  "ui.lanterns-total",
  "ui.new-lanterns",
  "ui.coins",
  "ui.locked",
  "ui.needs-lanterns",
  "ui.stall-title",
  "ui.price",
  "ui.owned",
  "ui.equipped",
  "ui.back",
  "ui.back-item",
  "ui.leave",
  "ui.map-hint",
  "ui.menu-hint",
  "ui.skip",
  "ui.timer",
] as const;

/** Look ids the platformer runtime draws itself (besides the player's). */
export const PLATFORMER_LOOKS = [
  "enemy-walker",
  "enemy-hopper",
  "enemy-flyer",
  "enemy-shell",
  "enemy-shell-hide",
  "enemy-roller",
  "enemy-spiny",
  "drop",
  "wave",
  "coin",
  "lantern",
  "lantern-dim",
  "heart",
  "heart-empty",
  "heart-pickup",
  "boss-heart",
  "checkpoint",
  "checkpoint-on",
  "spring",
  "goal",
  "sign",
  "mover",
  "helper-icon",
  "path-dot",
  "path-dot-dim",
  "node-level",
  "node-done",
  "node-locked",
  "node-stall",
  "node-bonus",
  "star-on",
  "star-off",
  "panel",
  "panel-hi",
  "swatch",
] as const;

/** The player's look id from `src/main.ts` (`definePlatformer({ player: "..." })`), if written. */
export function heroFromCode(draft: Draft, option: string): string | null {
  const src = draft.sources["src/main.ts"] ?? "";
  const m = new RegExp(`\\b${option}\\s*:\\s*"([a-z0-9._:-]+)"`).exec(src);
  return m ? m[1]! : null;
}

/** Points along a gentle zig-zag across the 32 x 18 map, one per level. */
function mapPoints(n: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 16 : 3 + (26 * i) / (n - 1);
    const y = i % 2 === 0 ? 13 : 8;
    out.push({ x: Math.round(x * 2) / 2, y });
  }
  return out;
}

export const platformer: FamilyAdapter = {
  family: "platformer",
  dimension: "2d",
  library: "1.3",
  define: "definePlatformer",
  heroOption: "player",
  signatures: MECHANICS,
  guideTrees: [],
  guideSections: [
    "`looks.json`",
    "`tiles.json`",
    "`backgrounds.json`",
    "`tuning.json`",
    "Levels (`platformer.level`)",
    "Level parts",
    "Level design",
    "World map, shop, story",
    "Text keys the platformer needs",
    "Looks the platformer draws itself",
  ],
  art: ["looks", "themes", "backgrounds"],
  schemas: [
    "looks",
    "images",
    "style2d",
    "tiles",
    "backgrounds",
    "platformer.tuning",
    "platformer.level",
    "platformer.shop",
    "platformer.story",
  ],
  foundation: [
    { path: "data/looks.json", schema: "looks", required: true, what: "every look" },
    {
      path: "data/tiles.json",
      schema: "tiles",
      required: true,
      what: "the themes, including one named map for the world map",
    },
    {
      path: "data/backgrounds.json",
      schema: "backgrounds",
      required: true,
      what: "the backgrounds, including one named map for the world map. Pick layer kinds that fit where each place is: indoors and industry (wall, girders, pipes, machines), castles and temples (pillars), underground (cave), towns (city), and the outdoor kinds (hills, mountains, trees, clouds, waves) only for places that are outside. Mountains behind a factory floor read as the wrong setting",
    },
    { path: "data/style.json", schema: "style2d", required: true, what: "the drawing style" },
    { path: "data/tuning.json", schema: "platformer.tuning", required: false, what: "the feel" },
    { path: "data/images.json", schema: "images", required: false, what: "pixel-art pictures" },
    { path: "data/shop.json", schema: "platformer.shop", required: false, what: "the stall" },
    {
      path: "data/story.json",
      schema: "platformer.story",
      required: false,
      what: "the intro and ending",
    },
  ],
  levelSchema: "platformer.level",
  levelPath: (index, designId) =>
    `data/levels/${String(index + 1).padStart(2, "0")}-${designId}.json`,
  levelNotes:
    "where it is (its theme and background), the route choices, where the checkpoints go, and the boss if it has one",
  requiredText: () => [...PLATFORMER_TEXT],
  requiredLooks(draft) {
    const hero = heroFromCode(draft, "player");
    return [...(hero ? [hero] : []), ...PLATFORMER_LOOKS];
  },
  orderFiles(design: Design, draft: Draft): Record<string, DraftFile> {
    const levels = levelFiles(draft, "platformer.level");
    if (levels.length === 0) return {};
    const points = mapPoints(levels.length);
    const perWorld = Math.max(1, Math.ceil(levels.length / 4));
    const nodes = levels.map(([path, f], i) => {
      const id = levelIdOf(path);
      const title = (f.value as { title?: string }).title ?? `level.${id}.title`;
      return {
        id: `n${String(i + 1)}`,
        x: points[i]!.x,
        y: points[i]!.y,
        kind: "level" as const,
        level: id,
        name: title,
        world: Math.min(8, 1 + Math.floor(i / perWorld)),
        ...(i > 0 ? { requires: [levelIdOf(levels[i - 1]![0])] } : {}),
      };
    });
    const edges = nodes.slice(1).map((n, i) => [nodes[i]!.id, n.id] as [string, string]);
    void design;
    return {
      "data/map.json": {
        schema: "platformer.world-map",
        value: {
          background: "map",
          theme: "map",
          music: design.music[0] ?? null,
          start: "n1",
          nodes,
          edges,
          finale: nodes.at(-1)!.id,
        },
      },
    };
  },
  familyProblems(bundle) {
    const out: string[] = [];
    const ids = (schema: string) =>
      Object.entries(bundle.manifest.data)
        .filter(([, d]) => d.schema === schema)
        .flatMap(([p]) => Object.keys((bundle.data[p] as object | undefined) ?? {}));
    if (!ids("tiles").includes("map"))
      out.push("data/tiles.json needs a theme named map (the world map's ground)");
    if (!ids("backgrounds").includes("map"))
      out.push("data/backgrounds.json needs a background named map (the world map's sky)");
    return out;
  },
  minLevels: 3,
  depthTargets(challenge) {
    const b = CHALLENGE_BANDS[Math.min(5, Math.max(1, Math.round(challenge))) as 1 | 2 | 3 | 4 | 5];
    return `the bot (running about 9 tiles a second, never hesitating) takes ${b.seconds[0]} to ${b.seconds[1]} s; at least ${b.routes} route(s) (a high and a low way, or a side path that rejoins); ${b.checkpoints} checkpoint(s); the run climbs or drops at least ${b.vertical} rows; at least ${b.mechanics} different mechanics met; the signature used in 4 places. A level that falls short is called flat. So build it long (roughly ${Math.round(b.seconds[0] * 9 * 1.3)} tiles of path or more) and tall`;
  },
  facts: ["lanternsInLevel", "coins", "enemies", "bossHearts"],
  levelAdvice(level) {
    const climbs =
      /\b(climb|tower|shaft|stack|chimney|ascent|ascend|up|summit|spire|well|lift|elevator|cliff)/i.test(
        `${level.name} ${level.setPiece} ${level.notes}`,
      );
    if (climbs)
      return "This level goes up: build it tall and narrow (about 60 to 110 wide and 80 to 120 high), the start at the bottom and the goal at the top, every platform in reach of a jump. Call get_example with system climb first and follow its shape.";
    return level.challenge >= 3
      ? "Use the height: a level at this challenge must climb or drop the rows above. If it has to go up a long way, get_example with system climb shows a climb."
      : "";
  },
};
