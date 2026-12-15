/**
 * Short excerpts of the reference games for the AI's `get_example` tool (session 14): one piece
 * per system, each under about 2 KB, with every id and text key the game defines replaced by a
 * neutral placeholder (`<look-1>`, `<text-2>`), so the model sees how a system is written and
 * never the game's names. Used by scripts/write-ai-examples.ts.
 */
import type { Bundle } from "@forge/game-lib";

export interface Excerpt {
  readonly system: string;
  readonly what: string;
  readonly json: string;
}

const MAX = 2000;

/** Ids the game defines (keys of its id files) and its text keys, mapped to placeholders. */
function placeholders(bundle: Bundle): Map<string, string> {
  const map = new Map<string, string>();
  const counts = new Map<string, number>();
  const add = (value: string, kind: string) => {
    if (map.has(value)) return;
    const n = (counts.get(kind) ?? 0) + 1;
    counts.set(kind, n);
    map.set(value, `<${kind}-${n}>`);
  };
  const kinds: Record<string, string> = {
    looks: "look",
    tiles: "theme",
    backgrounds: "background",
    models: "model",
    environments: "environment",
    "racing.racers": "racer",
    "racing.karts": "part",
    "adventure.items": "item",
    "adventure.enemies": "enemy",
    "adventure.npcs": "npc",
    images: "image",
  };
  for (const [path, d] of Object.entries(bundle.manifest.data)) {
    const kind = kinds[d.schema];
    if (kind) for (const id of Object.keys((bundle.data[path] as object) ?? {})) add(id, kind);
    const file = path.replace(/^.*\//, "").replace(/\.json$/, "");
    if (/level|track|area|stage/.test(d.schema)) add(file, "level");
  }
  for (const key of Object.keys(bundle.text)) add(key, "text");
  return map;
}

/** Keys whose values name something the game defines (never a part kind or a shape). */
const REF_KEYS = new Set([
  "look",
  "looks",
  "model",
  "theme",
  "background",
  "portrait",
  "environment",
  "music",
  "player",
  "hero",
  "boss",
  "enemy",
  "enemies",
  "npc",
  "item",
  "items",
  "give",
  "dialogue",
  "level",
  "to",
  "racer",
  "rival",
  "kart",
  "wheels",
  "paint",
  "flag",
  "image",
  "sheet",
  "set",
  "box",
  "coin",
  "mount",
  "speaker",
  "who",
  "start",
  "area",
  "tracks",
  "chapters",
]);

function neutral(value: unknown, map: Map<string, string>, key = ""): unknown {
  if (typeof value === "string") {
    const isRef = REF_KEYS.has(key) || value.includes(".");
    const hit = isRef ? map.get(value) : undefined;
    if (hit) return hit;
    if (isRef)
      // "hero-up", "racer.dog" and the like: names built from a defined id
      for (const [id, ph] of map)
        if (id.length > 3 && value.startsWith(`${id}-`)) return ph + value.slice(id.length);
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => neutral(v, map, key));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [map.get(k) ?? k, neutral(v, map, k)]),
    );
  return value;
}

/** Halves the longest array until the JSON fits. */
function fit(value: unknown): string {
  let v = structuredClone(value);
  for (let i = 0; i < 40; i++) {
    const json = JSON.stringify(v);
    if (json.length <= MAX) return json;
    let longest: unknown[] | null = null;
    const walk = (x: unknown) => {
      if (Array.isArray(x)) {
        if (!longest || x.length > longest.length) longest = x;
        x.forEach(walk);
      } else if (x && typeof x === "object") Object.values(x).forEach(walk);
    };
    walk(v);
    if (!longest || (longest as unknown[]).length <= 1) {
      v = JSON.parse(json.slice(0, 0) || "{}");
      break;
    }
    (longest as unknown[]).splice(Math.ceil((longest as unknown[]).length / 2));
  }
  return JSON.stringify(v).slice(0, MAX);
}

const fileOf = (bundle: Bundle, schema: string) =>
  Object.entries(bundle.manifest.data)
    .filter(([, d]) => d.schema === schema)
    .map(([p]) => bundle.data[p] as Record<string, unknown>);

/** The entry of an id file with the most detail that still fits. */
function richest(file: Record<string, unknown> | undefined): unknown {
  if (!file) return undefined;
  const fits = Object.values(file)
    .map((v) => ({ v, n: JSON.stringify(v).length }))
    .filter((e) => e.n <= MAX)
    .sort((a, b) => b.n - a.n);
  return fits[0]?.v;
}

const omit = (v: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(Object.entries(v).filter(([k]) => !keys.includes(k)));

export function excerptsOf(bundle: Bundle): Excerpt[] {
  const map = placeholders(bundle);
  const out: Excerpt[] = [];
  const add = (system: string, what: string, value: unknown) => {
    if (value === undefined) return;
    out.push({ system, what, json: fit(neutral(value, map)) });
  };
  const levels = (schema: string) => fileOf(bundle, schema);
  add("look", "one look, drawn from shapes", richest(fileOf(bundle, "looks")[0]));
  add("theme", "one tile theme", richest(fileOf(bundle, "tiles")[0]));
  add("background", "one background with its layers", richest(fileOf(bundle, "backgrounds")[0]));
  const style = fileOf(bundle, "style2d")[0];
  if (style) add("style", "a style.json", style);
  if (bundle.manifest.family === "platformer") {
    const mid = levels("platformer.level")[Math.floor(levels("platformer.level").length / 2)];
    if (mid) {
      add("level-fields", "a level's fields, without its layout", omit(mid, ["layout", "rows"]));
      const layout = mid.layout as { width: number; height: number; pieces: { rows: string[] }[] };
      // the piece with the most going on in it that still fits
      const detail = (rows: string[]) => rows.join("").replace(/[ #]/g, "").length;
      const piece = [...(layout?.pieces ?? [])]
        .filter((p) => JSON.stringify(p).length <= MAX * 1.5)
        .sort((a, b) => detail(b.rows) - detail(a.rows))[0];
      if (piece)
        add("level-piece", "one layout piece of a level (its rows read top to bottom)", {
          ...piece,
          // the solid ground below a piece says nothing: keep two rows of it
          rows: piece.rows.filter(
            (r, i, all) => i < 3 || !/^#+$/.test(r) || !/^#+$/.test(all[i - 2] ?? ""),
          ),
        });
    }
  }
  if (bundle.manifest.family === "platformer") {
    // a climb: the tallest level, its fields and a band of its rows, so a level that has to go up
    // has something to follow (a level built only sideways is flat at the higher challenges)
    type Lv = { layout?: { width: number; height: number; pieces: { rows: string[] }[] } };
    const tall = [...(levels("platformer.level") as Lv[])]
      .filter((l) => l.layout && l.layout.height > l.layout.width)
      .sort((a, b) => b.layout!.height / b.layout!.width - a.layout!.height / a.layout!.width)[0];
    const piece = tall?.layout?.pieces[0];
    if (tall && piece) {
      const width = piece.rows[0]?.length ?? 1;
      const band = Math.max(8, Math.floor((MAX * 0.75) / (width + 3)));
      const from = Math.max(0, Math.floor(piece.rows.length / 2 - band / 2));
      add(
        "climb",
        `a climbing level: ${tall.layout!.width} wide and ${tall.layout!.height} high, the start at the bottom and the goal at the top; ${band} of its rows from the middle, read top to bottom, platforms in reach of a jump (4 rows up at most) zig-zagging between walls`,
        {
          ...omit(tall as Record<string, unknown>, [
            "layout",
            "signs",
            "deco",
            "movers",
            "wind",
            "formations",
          ]),
          layout: {
            width: tall.layout!.width,
            height: tall.layout!.height,
            pieces: [{ ...piece, rows: piece.rows.slice(from, from + band) }],
          },
        },
      );
    }
  }
  if (bundle.manifest.family === "shooter") {
    type St = Record<string, unknown> & { rows?: string[]; waves?: unknown[] };
    const stages = levels("shooter.stage") as St[];
    const mid = stages[Math.floor(stages.length / 2)];
    if (mid) {
      add(
        "stage-fields",
        "a stage's fields, without its rows, waves and terrain",
        omit(mid, ["rows", "waves", "parts", "movers", "hazards", "forks", "setpieces"]),
      );
      add("waves", "a stage's first waves", (mid.waves ?? []).slice(0, 6));
      const rows = mid.rows ?? [];
      const from = Math.max(0, Math.floor(rows.length / 2) - 20);
      add("stage-rows", "40 of a stage's rows from the middle (row 0 is the top)", {
        rows: rows.slice(from, from + 40),
        setpieces: mid.setpieces,
      });
    }
    add("enemy", "an enemy", richest(fileOf(bundle, "shooter.enemies")[0]));
    add("pattern", "a bullet pattern", richest(fileOf(bundle, "shooter.patterns")[0]));
    add("boss", "a boss with its parts and phases", richest(fileOf(bundle, "shooter.bosses")[0]));
    add("weapon", "a weapon", richest(fileOf(bundle, "shooter.weapons")[0]));
  }
  if (bundle.manifest.family === "horror") {
    type Floor = { id: string; level: number; rows: string[]; zones: unknown[] };
    const building = fileOf(bundle, "horror.building")[0] as
      (Record<string, unknown> & { floors?: Floor[] }) | undefined;
    const floor = building?.floors?.[0];
    if (floor)
      add("floor", "one floor of a building: its rows and a few of its rooms (zones)", {
        ...floor,
        zones: floor.zones.slice(0, 3),
      });
    if (building)
      add(
        "building-parts",
        "a building's stairs, doors, fixtures, furniture and the lodge (a few of each)",
        Object.fromEntries(
          ["stairs", "doors", "fixtures", "furniture", "points", "lodge"].map((k) => {
            const v = building[k];
            return [k, Array.isArray(v) ? v.slice(0, 4) : v];
          }),
        ),
      );
    const nights = levels("horror.night") as Record<string, unknown>[];
    const night = nights[Math.floor(nights.length / 2)];
    if (night) {
      add(
        "night-fields",
        "a night's fields, its tasks and threats",
        omit(night, ["interact", "events", "puzzles", "scares", "lastHour"]),
      );
      add("night-interact", "a night's things to use and its puzzles", {
        interact: night.interact,
        puzzles: night.puzzles,
      });
      add("night-events", "a night's events and its Last Hour", {
        events: night.events,
        lastHour: night.lastHour,
      });
    }
    add("threat", "a threat", richest(fileOf(bundle, "horror.threats")[0]));
  }
  if (bundle.manifest.family === "racing") {
    const t = levels("racing.track")[Math.floor(levels("racing.track").length / 2)];
    if (t) add("track", "a track (points cut short)", t);
    add("racer", "a racer", richest(fileOf(bundle, "racing.racers")[0]));
    add("kart-part", "a vehicle part", richest(fileOf(bundle, "racing.karts")[0]));
    add("model", "a model made of primitives", richest(fileOf(bundle, "models")[0]));
    add("environment", "an environment", richest(fileOf(bundle, "environments")[0]));
  }
  if (bundle.manifest.family === "adventure") {
    const a = levels("adventure.area")[1];
    if (a) {
      add(
        "area-fields",
        "an area's fields, without its tiles and parts",
        omit(a, ["rows", "layout", "parts"]),
      );
      const rows = (a.rows as string[] | undefined) ?? [];
      if (rows.length >= 11)
        add("room", "one 20 by 11 room of an area's rows, with the legend", {
          rows: rows.slice(0, 11).map((r) => r.slice(0, 20)),
          legend: a.legend,
          parts: ((a.parts as { x: number; y: number }[] | undefined) ?? []).filter(
            (p) => p.x < 20 && p.y < 11,
          ),
        });
    }
    add("item", "an item or tool", richest(fileOf(bundle, "adventure.items")[0]));
    add("enemy", "an enemy or boss", richest(fileOf(bundle, "adventure.enemies")[0]));
    add("dialogue", "a talk tree", richest(fileOf(bundle, "adventure.dialogue")[0]));
  }
  return out;
}
