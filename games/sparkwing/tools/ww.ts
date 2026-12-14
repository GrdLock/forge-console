/**
 * Sparkwing Squadron's look data (session 13d): tile themes on the painted textures, the skies of
 * each stage, the drawing style (lettering by role, soft edges, no cartoon eye) and image looks
 * for every painted plane, ship, part and pickup. make-data adds these beside the old data until
 * the stages are rebuilt on them.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CODE } from "./content.ts";
import { THEMES } from "./paint/terrain.ts";

const paint = join(import.meta.dirname, "paint");
const read = <T>(file: string, empty: T): T =>
  existsSync(join(paint, file))
    ? (JSON.parse(readFileSync(join(paint, file), "utf8")) as T)
    : empty;

/** Painted pictures, as images.json takes them. */
export const IMAGES = read<Record<string, unknown>>("images.json", {});
const SIZES = read<Record<string, [number, number]>>("sizes.json", {});

/** Which tile kinds a texture covers (rock tops every raised kind). */
const KINDS: Record<string, (keyof typeof CODE)[]> = {
  rock: ["cliff", "crag", "mesa"],
  // still water takes the shallows' look where a stage has no picture of its own for it
  shallow: ["shallow", "pond"],
};

/** Where a missing kind borrows its picture: a kind in the same theme, or `theme:kind`. */
const FALLBACK: Partial<Record<keyof typeof CODE, string[]>> = {
  river: ["shallow", "deep"],
  pond: ["shallow", "deep"],
  shallow: ["deep"],
  deep: ["shallow"],
  dirt: ["sand", "cliff", "fjord:rock"],
  road: ["dirt", "dock", "deck", "docks:road"],
  field: ["grass", "marsh"],
  forest: ["fjord:forest"],
  grass: ["field", "marsh", "snow"],
  marsh: ["grass"],
  sand: ["dirt", "snow"],
  snow: ["ice", "sand"],
  ice: ["snow", "shallow"],
  dock: ["deck", "road", "storm:dock"],
  deck: ["dock", "road", "storm:deck"],
  roof: ["deck", "dock", "cliff", "storm:deck"],
  cliff: ["fjord:rock"],
  mesa: ["cliff", "fjord:rock"],
  crag: ["cliff", "fjord:rock"],
};

export const WW_TILES: Record<string, { styles: Record<string, Record<string, string>> }> =
  Object.fromEntries(
    Object.entries(THEMES).map(([theme, kinds]) => {
      const styles: Record<string, Record<string, string>> = {};
      for (const [kind, [, pal]] of Object.entries(kinds))
        for (const k of KINDS[kind] ?? [kind as keyof typeof CODE])
          styles[String(CODE[k])] = {
            fill: pal.mid,
            edge: pal.lo,
            accent: pal.hi,
            // a face is the same picture in shade (the texture is multiplied by this)
            front: "#86847e",
            texture: `tx-${theme}-${kind}`,
          };
      // a kind the stage's palette has no picture for borrows a near one (`FALLBACK`), so no
      // tile is ever left in the old cartoon colours
      for (const kind of Object.keys(CODE) as (keyof typeof CODE)[]) {
        const code = String(CODE[kind]);
        if (styles[code] || kind === "sky" || kind === "girder" || kind === "cloud") continue;
        for (const near of FALLBACK[kind] ?? []) {
          const [from, k] = near.includes(":") ? near.split(":") : [theme, near];
          const got = from === theme ? styles[String(CODE[k as keyof typeof CODE])] : undefined;
          const pal = from !== theme ? THEMES[from!]?.[k!]?.[1] : undefined;
          if (got) styles[code] = got;
          else if (pal)
            styles[code] = {
              fill: pal.mid,
              edge: pal.lo,
              accent: pal.hi,
              front: "#86847e",
              texture: `tx-${from}-${k}`,
            };
          if (styles[code]) break;
        }
      }
      // girders and cloud floors keep a plain look in every theme
      styles[String(CODE.girder)] = {
        fill: "#4a4c4e",
        edge: "#2e3032",
        accent: "#6a6c6e",
        front: "#1e2022",
      };
      // a cloud floor is the storm's grey, not snow
      styles[String(CODE.cloud)] = {
        fill: "#9ca4aa",
        edge: "#7a8288",
        accent: "#b8bec2",
        front: "#5e666c",
      };
      return [`ww-${theme}`, { styles }];
    }),
  );

type Layer = Record<string, unknown>;
const sky = (top: string, bottom: string, layers: Layer[]) => ({ sky: [top, bottom], layers });
/** Shadows of clouds sliding over the ground (a painted image layer). */
const shadows = (alpha = 0.35): Layer => ({
  kind: "image",
  image: "cloud-shade",
  color: "#000000",
  factor: 1.12,
  alpha,
  speed: 0.4,
  place: "low",
});
/** Painted clouds passing above the planes (an image layer). */
const wisps = (image: string, alpha = 0.4, factor = 1.5): Layer => ({
  kind: "image",
  image,
  color: "#ffffff",
  factor,
  alpha,
  speed: 0.5,
  place: "high",
});
/** Painted clouds far below, seen through open sky and over the sea. */
const below = (image: string, alpha = 0.5): Layer => ({
  kind: "image",
  image,
  color: "#ffffff",
  factor: 0.7,
  alpha,
  speed: 0.2,
  place: "low",
});
export const WW_BACKGROUNDS = {
  "ww-coast": sky("#7f8e94", "#b4bcbc", [shadows(0.24), wisps("cloud-day", 0.3)]),
  "ww-fjord": sky("#5e6a72", "#9aa4a8", [
    below("cloud-thin", 0.22),
    shadows(0.24),
    wisps("cloud-thin", 0.3),
  ]),
  "ww-delta": sky("#8a8466", "#c0b48a", [
    below("cloud-thin", 0.18),
    shadows(0.21),
    wisps("cloud-thin", 0.25),
  ]),
  "ww-ice": sky("#7a8a96", "#c8d2d8", [
    below("cloud-thin", 0.25),
    shadows(0.18),
    wisps("cloud-day", 0.3),
  ]),
  "ww-docks": sky("#0c1018", "#1c2230", [below("cloud-night", 0.3), wisps("cloud-night", 0.35)]),
  "ww-storm": sky("#3e4448", "#8a7a5a", [
    shadows(0.3),
    below("cloud-storm", 0.35),
    wisps("cloud-storm", 0.35),
  ]),
  "ww-moon": sky("#0a1020", "#1c2840", [shadows(0.24), wisps("cloud-night", 0.4)]),
};

/** The drawing style: soft edges, no cartoon eye, period lettering by role. */
export const STYLE = {
  tiles: { outline: 0, highlight: false, rounding: 0.4, edges: "soft" },
  eye: "none",
  fx: "period",
  text: {
    title: {
      font: "stencil",
      outline: null,
      shadow: { color: "#000000", x: 0, y: 3, blur: 6, alpha: 0.6 },
      caps: true,
      spacing: 4,
      color: "#e8e2cc",
    },
    heading: {
      font: "stencil",
      outline: null,
      shadow: { color: "#000000", x: 0, y: 2, blur: 4, alpha: 0.6 },
      caps: true,
      spacing: 2,
      color: "#e8e2cc",
    },
    menu: {
      font: "condensed",
      weight: 700,
      outline: null,
      shadow: { color: "#000000", x: 0, y: 2, blur: 3, alpha: 0.7 },
      caps: true,
      spacing: 1,
      color: "#e4dfc8",
    },
    hud: {
      font: "condensed",
      weight: 700,
      outline: { color: "#101214", width: 3 },
      caps: true,
      spacing: 1,
      color: "#e8e2cc",
    },
    story: { font: "typewriter", outline: null, shadow: null, color: "#2a2620" },
    body: {
      font: "condensed",
      outline: null,
      shadow: { color: "#000000", x: 0, y: 2, blur: 3, alpha: 0.6 },
      color: "#e4dfc8",
    },
    small: {
      font: "condensed",
      outline: null,
      shadow: { color: "#000000", x: 0, y: 1, blur: 2, alpha: 0.6 },
      color: "#cfc9b2",
    },
  },
};

// ---- image looks ----------------------------------------------------------------------------

/** Native pixels a tile; painted pictures are twice that. */
const PX = 80;
const box = (id: string, frameW?: number, frameH?: number) => {
  const [w, h] = SIZES[id] ?? [PX, PX];
  const fw = (frameW ?? w) / PX;
  const fh = (frameH ?? h) / PX;
  return { x: -fw / 2, y: -fh / 2, w: fw, h: fh };
};

type Look = Record<string, unknown>;

/** A plane: its body (damaged when hurt) and its propellers turning over it. */
function planeLook(img: string, frame: number, hit: number): Look {
  const b = box(img, frame, frame);
  return {
    size: [b.w * 0.36, b.h * 0.36],
    parts: [
      {
        shapes: [{ t: "image", img, frame: 0, ...b }],
        frames: { hurt: { list: [1, 0], fps: 10 }, hit: { list: [1] } },
      },
      {
        shapes: [{ t: "image", img, frame: 2, ...b }],
        frames: Object.fromEntries(
          ["idle", "run", "jump", "fall", "hurt", "hit", "attack", "special"].map((s) => [
            s,
            { list: [2, 3, 4], fps: 30 },
          ]),
        ),
        z: 1,
      },
    ],
    ...(hit ? {} : {}),
  };
}
const still = (img: string, hit = 0.4): Look => {
  const b = box(img);
  return {
    size: [b.w * hit, b.h * hit],
    parts: [{ shapes: [{ t: "image", img, frame: 0, ...b }] }],
  };
};

const plane = (id: string) => {
  const [, h] = SIZES[`plane-${id}`] ?? [128, 128];
  return planeLook(`plane-${id}`, h, 1);
};

/** A panel or HUD mark: its bottom centre is the look's origin, as the HUD lays them out. */
const panel = (img: string, frame = 0): Look => {
  const b = frame || img === "hud-marks" ? box(img, 64, 64) : box(img);
  return {
    size: [b.w / 2, b.h],
    parts: [{ shapes: [{ t: "image", img, frame, x: -b.w / 2, y: -b.h, w: b.w, h: b.h }] }],
  };
};
const UI: Record<string, string> = {
  "side-panel": "ui-side",
  "hud-box": "ui-box",
  "hud-box-tall": "ui-box-tall",
  "menu-panel": "ui-menu",
  "menu-small": "ui-menu-small",
  "menu-wide": "ui-menu-wide",
  "story-box": "ui-story",
};
/** The HUD marks, by their frame in `hud-marks`. */
const MARK_FRAMES: Record<string, number> = {
  "hud-pip": 0,
  "hud-pip-empty": 1,
  "hud-bomb": 2,
  "hud-life": 3,
};

/** The cast sheet's frames (paint/cast.ts, in its CAST order), centred, at a tile and a half. */
const CAST_FRAMES = ["chute", "boat", "light", "light-on", "emblem", "radio", "rocket"];
const castLook = (frame: number, tiles: number): Look => ({
  size: [tiles * 0.4, tiles * 0.4],
  parts: [
    {
      shapes: [
        { t: "image", img: "cast", frame, x: -tiles / 2, y: -tiles / 2, w: tiles, h: tiles },
      ],
    },
  ],
});
const CAST_SIZE: Record<string, number> = { rocket: 0.9, emblem: 2.4, radio: 1.8 };

export const WW_LOOKS: Record<string, Look> = Object.fromEntries([
  ...Object.entries(UI)
    .filter(([, img]) => IMAGES[img])
    .map(([look, img]): [string, Look] => [`ww-${look}`, panel(img)]),
  ...(IMAGES["cast"]
    ? CAST_FRAMES.map((n, i): [string, Look] => [`ww-${n}`, castLook(i, CAST_SIZE[n] ?? 1.5)])
    : []),
  ...(IMAGES["hud-marks"]
    ? Object.entries(MARK_FRAMES).map(([look, f]): [string, Look] => [
        `ww-${look}`,
        panel("hud-marks", f),
      ])
    : []),
  ...Object.keys(IMAGES)
    .filter(
      (id) =>
        !id.startsWith("tx-") &&
        !id.startsWith("ui-") &&
        !id.startsWith("hud-") &&
        id !== "cast" &&
        !id.startsWith("cloud-"),
    )
    .map((id): [string, Look] => {
      if (id.startsWith("plane-")) return [`ww-${id.slice(6)}`, plane(id.slice(6))];
      if (id.startsWith("bullet-")) return [`ww-${id.slice(7)}`, still(id, 0.3)];
      return [
        `ww-${id.replace(/^(ship|part|item)-/, "")}`,
        still(id, id.startsWith("ship-") ? 0.42 : 0.4),
      ];
    }),
]);
