/**
 * Dresses a game in painted pictures (session 15). The draft keeps the drawings as data (and, from
 * M5, painters' code): they are the truth, small and readable. The pictures are made from them in
 * the sandboxed child and laid over the finished package here, so a picture can be thrown away and
 * made again, a resumed build repaints nothing it has, and the bot, which plays the package
 * without them, proves the art can't change the game.
 */
import { createHash } from "node:crypto";
import { type Material, lightness, mix, rgb, seedOf } from "@forge/art-kit";
import {
  IMAGE_LIMITS,
  type BackgroundsFile,
  type ImagesFile,
  type Look,
  type LooksFile,
  type TileStyle,
  type TilesFile,
} from "@forge/game-lib";
import type { GameFolder } from "@forge/game-lib/build";
import { PLACE_UNITS, isPlace, onOneScreen, placeId } from "./places.ts";
import { BACK_W, PAINTED_LAYERS, type BackLayer } from "./backdrop.ts";
import type { Job, Painted } from "./core.ts";
import { TEXTURE_TILES, type GroundJob, type SceneryJob } from "./ground.ts";
import { PAINTER_PAD, UNITS, bounds, materialOf, originOf, painterOrigin } from "./looks.ts";
import { type StyleSheet, backdropSettings, settingsOf } from "./style.ts";

/** Changes whenever the kit's output does, so old pictures are not mistaken for new ones. */
export const ART_VERSION = 2;

export interface ArtLimits {
  readonly bytes: number;
  readonly pixels: number;
}
export const QUICK_ART: ArtLimits = { bytes: 6 * 1024 * 1024, pixels: 12_000_000 };
export const FULL_ART: ArtLimits = { bytes: 12 * 1024 * 1024, pixels: 16_000_000 };

/** One picture file to make and where it goes. Earlier ones matter more. */
export interface ArtJob {
  /** A hash of everything that decides the picture. */
  readonly key: string;
  readonly job: Job;
  /** What it is for, in words (`looks/fox`). */
  readonly use: string;
}

export interface DressPlan {
  readonly jobs: readonly ArtJob[];
  /** Puts the pictures that are ready over a package's files. */
  dress(folder: GameFolder, has: (key: string) => Painted | undefined): Dressed;
}
export interface Dressed {
  readonly folder: GameFolder;
  /** How many of the plan's pictures are in, and what was left out to stay inside the limits. */
  readonly used: number;
  readonly left: readonly string[];
}

export interface PlanOptions {
  readonly sheet: StyleSheet;
  readonly family: string;
  readonly limits: ArtLimits;
  /** What each look, theme and background is, in words (the design's sheet and cast). */
  readonly words: ReadonlyMap<string, string>;
  /** An AI's own drawing code for some looks, by id, already checked. */
  readonly painters?: ReadonlyMap<string, string>;
  /** Looks to make first (the hero, then the cast). */
  readonly first?: readonly string[];
}

/** A few fewer than a package may have, so a game's own pictures still fit. */
const MOST_PICTURES = IMAGE_LIMITS.imageAssets - 16;

const keyOf = (job: Job): string =>
  createHash("sha256")
    .update(`${ART_VERSION}:${JSON.stringify(job)}`)
    .digest("hex")
    .slice(0, 20);

/** A job under the hash of everything that decides its picture. */
export const keyed = (job: Job): { readonly key: string; readonly job: Job } => {
  const key = keyOf({ ...job, id: "" });
  return { key, job: { ...job, id: key } };
};
export const seedFor = (sheet: StyleSheet, id: string): number =>
  (sheet.seed + (seedOf(id) % 9973)) % 100000;

type View = "side" | "top" | "aerial" | "flat";
const viewOf = (folder: GameFolder, family: string): View => {
  if (family === "platformer") return "side";
  if (family === "adventure") return "top";
  if (family === "shooter") return "aerial";
  const code = Object.values(folder.sources).join("\n");
  return (/\bview:\s*"(top|aerial|flat)"/.exec(code)?.[1] as View | undefined) ?? "side";
};

/** What a tile code is, per view: how to paint it, and words for its material. */
type TileUse = readonly [GroundJob["use"], Material | ""];
const SIDE: Readonly<Record<number, TileUse>> = {
  1: ["block", ""],
  2: ["plank", "wood"],
  3: ["block", "ice"],
  6: ["block", "stone"],
  9: ["block", ""],
  10: ["block", ""],
};
const TOP: Readonly<Record<number, TileUse>> = {
  1: ["floor", "leaf"],
  2: ["floor", "ground"],
  3: ["floor", "sand"],
  4: ["floor", "stone"],
  5: ["floor", "wood"],
  6: ["floor", "snow"],
  7: ["floor", "ice"],
  8: ["block", "stone"],
  11: ["block", "stone"],
  21: ["floor", "wood"],
  24: ["floor", "stone"],
  34: ["floor", "sand"],
};
const TOP_THINGS: Readonly<Record<number, SceneryJob["thing"]>> = {
  9: "tree",
  10: "hedge",
  12: "bush",
  13: "boulder",
};
/** What the page paints these with when a theme doesn't say: painted too, they match the rest. */
const PLAIN_THINGS: Readonly<Record<string, TileStyle>> = {
  9: { fill: "#2f8a47", edge: "#256c38", accent: "#4fae62" },
  10: { fill: "#3f9a4d", edge: "#2c7a3a", accent: "#5cb868" },
  12: { fill: "#3fae55", edge: "#2c8a40", accent: "#66cc78" },
  13: { fill: "#8c8f9a", edge: "#6a6d78", accent: "#adb0bb" },
};
const AIR: Readonly<Record<number, TileUse>> = {
  1: ["floor", "water"],
  2: ["floor", "water"],
  3: ["floor", "sand"],
  4: ["floor", "leaf"],
  5: ["floor", "leaf"],
  6: ["floor", "leaf"],
  8: ["floor", "ground"],
  11: ["floor", "stone"],
  12: ["floor", "stone"],
  13: ["floor", "stone"],
  14: ["floor", "snow"],
  15: ["floor", "ice"],
  18: ["floor", "metal"],
};

const filesOf = (folder: GameFolder, schema: string): [string, unknown][] =>
  Object.entries((folder.manifest as { data: Record<string, { schema: string }> }).data)
    .filter(([, d]) => d.schema === schema)
    .map(([p]) => [p, folder.data[p]]);

/** Tile codes a package's theme needs painted: the ones its style names. */
const coded = (styles: Readonly<Record<string, TileStyle>>) =>
  Object.entries(styles).map(([c, s]) => [Number(c), s] as const);

/** How light the places are that things stand in front of, 0 to 1 each. */
function scenery(folder: GameFolder, view: View): number[] {
  if (view === "side" || view === "flat")
    return filesOf(folder, "backgrounds").flatMap(([, f]) =>
      Object.values((f ?? {}) as BackgroundsFile).map((b) => lightness(rgb(mix(...b.sky, 0.6)))),
    );
  const floors = view === "top" ? TOP : AIR;
  return filesOf(folder, "tiles").flatMap(([, f]) =>
    Object.values((f ?? {}) as TilesFile).flatMap((t) =>
      coded(t.styles)
        .filter(([c]) => floors[c]?.[0] === "floor")
        .map(([, s]) => lightness(rgb(s.fill))),
    ),
  );
}

/** How far in lightness the cast keeps from what is behind it. */
const APART = 0.1;

/**
 * A hero, rival or danger as light as a place it stands in front of gets a bright or a dark edge,
 * whichever is further from that place, so a player never loses it.
 */
export function rimFor(look: Look, behind: readonly number[], sheet: StyleSheet): { rim?: string } {
  let [sum, area] = [0, 0];
  for (const s of look.parts.flatMap((p) => p.shapes)) {
    const fill = "fill" in s ? s.fill : undefined;
    if (typeof fill !== "string" || !fill.startsWith("#")) continue;
    const a =
      s.t === "circle"
        ? s.r * s.r * 3.14
        : s.t === "ellipse"
          ? s.rx * s.ry * 3.14
          : s.t === "rect"
            ? s.w * s.h
            : 0.05;
    sum += lightness(rgb(fill)) * a;
    area += a;
  }
  if (!area) return {};
  const own = sum / area;
  const lost = behind.filter((b) => Math.abs(b - own) < APART);
  if (!lost.length) return {};
  const mean = lost.reduce((a, b) => a + b, 0) / lost.length;
  return { rim: mean < 0.5 ? sheet.roles.light : sheet.roles.line };
}

export function planPictures(folder: GameFolder, o: PlanOptions): DressPlan {
  const { sheet, words } = o;
  const jobs = new Map<string, ArtJob>();
  const pixelArt = sheet.medium === "pixel";
  const add = (use: string, job: Job): string => {
    const k = keyed(job);
    if (!jobs.has(k.key)) jobs.set(k.key, { ...k, use });
    return k.key;
  };
  const seed = (id: string) => seedFor(sheet, id);
  const view = viewOf(folder, o.family);

  // looks
  const looks = new Map<string, { key: string; look: Look; scale: number; own: boolean }>();
  const lookFile = (filesOf(folder, "looks")[0]?.[1] ?? {}) as LooksFile;
  const order = [
    ...(o.first ?? []).filter((id) => id in lookFile),
    ...Object.keys(lookFile).filter((id) => !(o.first ?? []).includes(id)),
  ];
  const behind = scenery(folder, view);
  for (const id of order) {
    const look = lookFile[id]!;
    if (look.parts.some((p) => p.frames || p.shapes.some((s) => s.t === "image"))) continue;
    const b = bounds(look);
    const tall = Math.max(b.x1 - b.x0, b.y1 - b.y0);
    if (!(tall > 0.05) || tall > 40) continue;
    const px = lookScale(look, sheet);
    const source = o.painters?.get(id);
    if (source !== undefined) {
      const key = add(`looks/${id}`, painterJob(look, source, px, seed(id), sheet));
      looks.set(id, { key, look, scale: px, own: true });
      continue;
    }
    const what = words.get(`looks/${id}`) ?? id.replace(/[-_.]/g, " ");
    const key = add(`looks/${id}`, {
      kind: "look",
      id,
      look,
      material: materialOf(what),
      ...((o.first ?? []).includes(id) ? rimFor(look, behind, sheet) : {}),
      scale: px / UNITS,
      seed: seed(id),
      style: settingsOf(sheet, px * Math.max(0.5, Math.min(1, 0.3 + tall * 0.3))),
    });
    looks.set(id, { key, look, scale: px, own: false });
  }

  // tiles
  const px = pixelArt ? 40 : 48;
  const tiles: {
    theme: string;
    code: string;
    key: string;
    slot: "texture" | "cap" | "image";
  }[] = [];
  const table = view === "top" ? TOP : view === "aerial" ? AIR : SIDE;
  for (const [, file] of filesOf(folder, "tiles"))
    for (const [theme, t] of Object.entries((file ?? {}) as TilesFile)) {
      const place = words.get(`themes/${theme}`) ?? theme.replace(/[-_.]/g, " ");
      const unsaid = o.family === "adventure" ? PLAIN_THINGS : {};
      for (const [code, tile] of coded({ ...unsaid, ...t.styles })) {
        if (tile.texture || tile.image) continue;
        const thing = view === "top" ? TOP_THINGS[code] : undefined;
        const style = settingsOf(sheet, px);
        if (thing) {
          const key = add(`themes/${theme}`, {
            kind: "scenery",
            // the same tree in every theme is one picture
            id: tile === unsaid[code] ? "any" : theme,
            thing,
            tile,
            scale: px / UNITS,
            seed: seed(thing),
            style,
          });
          tiles.push({ theme, code: String(code), key, slot: "image" });
          continue;
        }
        const use: TileUse | undefined =
          view === "flat" ? (code > 0 ? ["cell", ""] : undefined) : table[code];
        if (!use) continue;
        const base = {
          id: theme,
          tile,
          what: place,
          ...(use[1] ? { material: use[1] } : {}),
          use: use[0],
          scale: px / UNITS,
          seed: seed(`${use[0]}${use[1]}`),
          style: { ...style, calm: 0.6 },
        };
        tiles.push({
          theme,
          code: String(code),
          key: add(`themes/${theme}`, { kind: "ground", ...base }),
          slot: "texture",
        });
        if (view === "side" && use[0] === "block" && code !== 9 && code !== 10)
          tiles.push({
            theme,
            code: String(code),
            key: add(`themes/${theme}`, { kind: "cap", ...base }),
            slot: "cap",
          });
      }
    }

  // backdrops: only a view from the side has one
  const backs = new Map<string, { layer: number | "sky" | "place"; key: string }[]>();
  const still = onOneScreen(o.family, folder.sources);
  if (view === "side" || view === "flat")
    for (const [, file] of filesOf(folder, "backgrounds"))
      for (const [id, bg] of Object.entries((file ?? {}) as BackgroundsFile)) {
        const list: { layer: number | "sky" | "place"; key: string }[] = [];
        // an artist painted the whole place
        const own = still ? o.painters?.get(placeId(id)) : undefined;
        if (own !== undefined) {
          const key = add(`backgrounds/${id}`, placeJob(own, seed(placeId(id)), sheet));
          backs.set(id, [{ layer: "place", key }]);
          continue;
        }
        const skies = bg.layers.filter((l) => SKY_KINDS.has(l.kind));
        const factors = bg.layers.map((l) => l.factor);
        const near = Math.max(0.05, ...factors);
        const scale = pixelArt ? 1 / (sheet.pixel ?? 3) : 0.5;
        const common = {
          kind: "backdrop" as const,
          id,
          sky: bg.sky,
          night: darkSky(bg.sky),
          seed: seed(id),
          style: backdropSettings(sheet),
        };
        list.push({
          layer: "sky",
          key: add(`backgrounds/${id}`, {
            ...common,
            layers: skies.map(steady),
            part: "sky" as const,
            far: 1,
            scale,
          }),
        });
        bg.layers.forEach((l, i) => {
          if (!PAINTED_LAYERS.has(l.kind) || SKY_KINDS.has(l.kind)) return;
          list.push({
            layer: i,
            key: add(`backgrounds/${id}`, {
              ...common,
              layers: [steady(l)],
              part: "band" as const,
              far: Math.max(0, Math.min(1, 1 - l.factor / near)),
              scale,
            }),
          });
        });
        backs.set(id, list);
      }

  return {
    jobs: [...jobs.values()],
    dress(folder, has) {
      const images: ImagesFile = {};
      const assets: Record<string, string> = { ...folder.assets };
      const kinds: Record<string, { kind: string }> = {
        ...(folder.manifest as { assets?: Record<string, { kind: string }> }).assets,
      };
      const left: string[] = [];
      let [bytes, pixels] = [0, 0];
      const ready = new Map<string, Painted>();
      for (const { key, use } of jobs.values()) {
        const p = has(key);
        if (!p?.png || p.error) continue;
        if (
          ready.size >= MOST_PICTURES ||
          bytes + p.png.length > o.limits.bytes ||
          pixels + p.w * p.h > o.limits.pixels
        ) {
          left.push(use);
          continue;
        }
        bytes += p.png.length;
        pixels += p.w * p.h;
        ready.set(key, p);
      }
      /** The picture's asset, put in the package the first time something uses it. */
      const asset = (key: string): string => {
        const id = `art-${key}`;
        if (!(id in assets)) {
          assets[id] = Buffer.from(ready.get(key)!.png!).toString("base64");
          kinds[id] = { kind: "image" };
        }
        return id;
      };
      const data = { ...folder.data };

      const lookPath = filesOf(folder, "looks")[0]?.[0];
      if (lookPath) {
        const next: LooksFile = { ...(folder.data[lookPath] as LooksFile) };
        for (const [id, { key, look, scale, own }] of looks) {
          const p = ready.get(key);
          if (p) next[id] = dressLook(look, p, key, scale, images, asset, sheet, own);
        }
        data[lookPath] = next;
      }
      for (const [path, file] of filesOf(folder, "tiles")) {
        const next = structuredClone(file) as TilesFile;
        for (const t of tiles) {
          const p = ready.get(t.key);
          const styles = next[t.theme]?.styles;
          const st =
            styles?.[t.code] ??
            (PLAIN_THINGS[t.code] ? structuredClone(PLAIN_THINGS[t.code]) : undefined);
          if (!p || !styles || !st) continue;
          styles[t.code] = st;
          const name = `${t.slot}-${t.key}`;
          images[name] = {
            asset: asset(t.key),
            scale: px,
            smooth: !pixelArt,
            repeat: t.slot !== "image",
          };
          st[t.slot] = name;
        }
        data[path] = next;
      }
      for (const [path, file] of filesOf(folder, "backgrounds")) {
        const next = structuredClone(file) as BackgroundsFile;
        for (const [id, list] of backs) {
          const bg = next[id];
          if (!bg) continue;
          const layers: (BackLayer | null)[] = [...bg.layers];
          let sky: BackLayer | undefined;
          for (const { layer, key } of list) {
            const p = ready.get(key);
            if (!p) continue;
            const name = `back-${key}`;
            images[name] = { asset: asset(key), scale: 40, smooth: !pixelArt, repeat: true };
            const [, top, , tall] = p.parts[0]!.box;
            if (layer === "place") {
              sky = { kind: "image", color: bg.sky[0], factor: 0, image: name, y: 1, height: 1 };
              // only weather stays in front of it
              bg.layers.forEach((l, i) => {
                if (l.kind !== "rain" && l.kind !== "snow") layers[i] = null;
              });
            } else if (layer === "sky") {
              sky = { kind: "image", color: bg.sky[0], factor: 0, image: name, y: 1, height: 1 };
              bg.layers.forEach((l, i) => {
                if (SKY_KINDS.has(l.kind)) layers[i] = null;
              });
            } else {
              const was = bg.layers[layer]!;
              layers[layer] = {
                kind: "image",
                color: was.color,
                factor: was.factor,
                image: name,
                y: Math.min(1.2, top + tall),
                height: tall,
                ...(was.yFactor !== undefined ? { yFactor: was.yFactor } : {}),
                ...(was.speed !== undefined ? { speed: was.speed } : {}),
                ...(was.alpha !== undefined ? { alpha: was.alpha } : {}),
              };
            }
          }
          bg.layers = [...(sky ? [sky] : []), ...layers.filter((l) => l !== null)].slice(0, 12);
        }
        data[path] = next;
      }
      if (!Object.keys(images).length) return { folder, used: 0, left };
      const manifest = folder.manifest as { data: Record<string, { schema: string }> };
      const own = filesOf(folder, "images")[0];
      const path = own?.[0] ?? "data/images.json";
      data[path] = { ...((own?.[1] ?? {}) as ImagesFile), ...images };
      softEdges(folder, data, sheet);
      return {
        folder: {
          ...folder,
          manifest: {
            ...folder.manifest,
            library: "1.6",
            data: { ...manifest.data, [path]: { schema: "images" } },
            assets: kinds,
          },
          data,
          assets,
        },
        used: ready.size,
        left: [...new Set(left)],
      };
    },
  };
}

/** Painted ground meets open sky softly; line art keeps its line. */
function softEdges(folder: GameFolder, data: Record<string, unknown>, sheet: StyleSheet): void {
  const style = filesOf(folder, "style2d")[0];
  if (!style || ["cel", "ink", "pixel", "flat", "papercut"].includes(sheet.medium)) return;
  const was = style[1] as { tiles?: object };
  data[style[0]] = { ...was, tiles: { ...was.tiles, outline: 0, highlight: false, edges: "soft" } };
}

/** Kinds painted into the sky itself: they don't move with the camera enough to notice. */
const SKY_KINDS: ReadonlySet<string> = new Set(["stars", "sun"]);
const darkSky = (sky: readonly [string, string]) =>
  sky.every((c) => [1, 3, 5].reduce((n, i) => n + parseInt(c.slice(i, i + 2), 16), 0) < 330);
/** Only what decides the picture: how fast a layer moves is not part of it. */
const steady = (l: BackLayer): BackLayer => ({
  kind: l.kind,
  color: l.color,
  factor: 0,
  ...(l.y !== undefined ? { y: l.y } : {}),
  ...(l.seed !== undefined ? { seed: l.seed } : {}),
});

/** Pixels a tile for a look's picture. */
export function lookScale(look: Look, sheet: StyleSheet): number {
  if (sheet.medium === "pixel") return 40;
  const b = bounds(look);
  const tall = Math.max(b.x1 - b.x0, b.y1 - b.y0);
  return Math.max(24, Math.min(tall < 3 ? 88 : 64, 480 / tall));
}

/** A living cartoon eye looks wrong on a lifelike face, so in these media the artist paints it. */
export const paintsEyes = (medium: StyleSheet["medium"]): boolean =>
  ["realistic", "gritty", "oil", "ink", "pencil"].includes(medium);

/** The job that repaints a look's own shapes. */
export function vectorJob(
  look: Look,
  what: string,
  px: number,
  seed: number,
  sheet: StyleSheet,
): Job {
  const b = bounds(look);
  const tall = Math.max(b.x1 - b.x0, b.y1 - b.y0);
  return {
    kind: "look",
    id: "",
    look,
    material: materialOf(what),
    scale: px / UNITS,
    seed,
    style: settingsOf(sheet, px * Math.max(0.5, Math.min(1, 0.3 + tall * 0.3))),
  };
}

/** The job for an AI's own drawing of a look, the same wherever it is asked for. */
function placeJob(source: string, seed: number, sheet: StyleSheet): Job {
  const scale = sheet.medium === "pixel" ? 1280 / (sheet.pixel ?? 3) / PLACE_UNITS[0] : 2.5;
  return {
    kind: "paint",
    id: "",
    source,
    width: PLACE_UNITS[0],
    height: PLACE_UNITS[1],
    scale,
    seed,
    style: backdropSettings(sheet),
  };
}

export function painterJob(
  look: Look,
  source: string,
  px: number,
  seed: number,
  sheet: StyleSheet,
): Job {
  if (isPlace(look)) return placeJob(source, seed, sheet);
  const b = bounds(look);
  const tall = Math.max(b.x1 - b.x0, b.y1 - b.y0);
  return {
    kind: "paint",
    id: "",
    source,
    width: (b.x1 - b.x0) * UNITS + PAINTER_PAD * 2,
    height: (b.y1 - b.y0) * UNITS + PAINTER_PAD * 2,
    scale: px / UNITS,
    seed,
    parts: true,
    style: settingsOf(sheet, px * Math.max(0.5, Math.min(1, 0.3 + tall * 0.3))),
  };
}

/** The look with each part's shapes replaced by its picture; live eyes stay on top. */
export function dressLook(
  look: Look,
  p: Painted,
  key: string,
  scale: number,
  images: ImagesFile,
  asset: (key: string) => string,
  sheet: StyleSheet,
  /** The AI drew it: it has more room round it, and in some media its own eyes. */
  own: boolean,
): Look {
  const pixelArt = sheet.medium === "pixel";
  const [ox, oy] = own ? painterOrigin(look) : originOf(look);
  const live = !(own && paintsEyes(sheet.medium));
  return {
    ...look,
    parts: look.parts.map((part, i) => {
      const mine = p.parts.flatMap((q, n) => (q.name === `p${String(i)}` ? [{ q, n }] : []));
      if (!mine.length) return part;
      return {
        ...part,
        shapes: [
          ...mine.map(({ q, n }) => {
            const img = `look-${key}-${String(n)}`;
            images[img] = {
              asset: asset(key),
              box: [...q.cell],
              scale,
              smooth: !pixelArt,
              repeat: false,
            };
            const [x, y, w, h] = q.box;
            return {
              t: "image" as const,
              img,
              x: (x - ox) / UNITS,
              y: (y - oy) / UNITS,
              w: w / UNITS,
              h: h / UNITS,
              ...(q.tint ? { tint: true } : {}),
            };
          }),
          ...part.shapes.filter((s) => live && s.t === "eye"),
        ],
      };
    }),
  };
}

export { BACK_W, TEXTURE_TILES };
