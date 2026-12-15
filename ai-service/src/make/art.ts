/**
 * A game's pictures, places and sounds while it is being made (session 14b). The design names
 * them all (the ids sheet) and code writes a plain stand-in for each at once, so the rules and
 * the art are written side by side. The draft keeps the list of stand-ins still to be replaced
 * (`draft.art`): nothing may be missing from it when the game is finished.
 */
import type { Design, Sheet } from "./design.ts";
import type { Draft } from "./draft.ts";

export const ART_KINDS = [
  "looks",
  "themes",
  "backgrounds",
  "models",
  "environments",
  "sounds",
  "songs",
] as const;
export type ArtKind = (typeof ART_KINDS)[number];

/** The file and data schema each kind lives in: an object of entries by id. */
export const ART_FILES: Readonly<
  Record<ArtKind, { readonly path: string; readonly schema: string }>
> = {
  looks: { path: "data/looks.json", schema: "looks" },
  themes: { path: "data/tiles.json", schema: "tiles" },
  backgrounds: { path: "data/backgrounds.json", schema: "backgrounds" },
  models: { path: "data/models.json", schema: "models" },
  environments: { path: "data/environments.json", schema: "environments" },
  sounds: { path: "data/sfx.json", schema: "sfx" },
  songs: { path: "data/songs.json", schema: "songs" },
};

/** Data schemas that are art: the files the art task writes. */
export const ART_SCHEMAS: ReadonlySet<string> = new Set([
  ...Object.values(ART_FILES).map((f) => f.schema),
  "images",
  "style2d",
]);

export const kindOfSchema = (schema: string): ArtKind | undefined =>
  ART_KINDS.find((k) => ART_FILES[k].schema === schema);

/** A stand-in still to be drawn. */
export interface ArtItem {
  readonly kind: ArtKind;
  readonly id: string;
  readonly what: string;
  readonly w?: number;
  readonly h?: number;
  readonly d?: number;
}

export const artKey = (kind: ArtKind, id: string): string => `${kind}/${id}`;

/** Mixes a colour toward black (k under 0) or white. */
function shade(hex: string, k: number): string {
  const to = k < 0 ? 0 : 255;
  const f = Math.abs(k);
  const part = (i: number) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
    return Math.round(v + (to - v) * f)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${part(0)}${part(1)}${part(2)}`;
}

const light = (hex: string): number =>
  [1, 3, 5].reduce((n, i) => n + parseInt(hex.slice(i, i + 2), 16), 0) / 765;

/** A plain, valid entry of a kind: enough to play with, never meant to be kept. */
export function standIn(item: ArtItem, palette: readonly string[], n: number): unknown {
  const sorted = [...palette].sort((a, b) => light(a) - light(b));
  const dark = sorted[0] ?? "#20242c";
  const bright = sorted.at(-1) ?? "#f0f0f0";
  const middle = palette.filter((c) => c !== dark);
  const own = middle[n % Math.max(1, middle.length)] ?? "#8a8f99";
  const w = item.w ?? 1;
  const h = item.h ?? 1;
  switch (item.kind) {
    case "looks":
      return {
        size: [Math.max(0.05, Math.min(40, w / 2)), Math.max(0.05, Math.min(40, h))],
        parts: [
          {
            shapes: [
              { t: "rect", x: -w / 2, y: -h, w, h, r: Math.min(w, h) / 5, fill: own },
              {
                t: "rect",
                x: -w / 2 + w * 0.15,
                y: -h + h * 0.12,
                w: w * 0.7,
                h: h * 0.2,
                fill: shade(own, 0.35),
              },
            ],
          },
        ],
      };
    case "themes":
      return {
        styles: Object.fromEntries(
          Array.from({ length: 24 }, (_, i) => i + 1).map((code) => {
            const c = code === 1 ? shade(dark, 0.15) : (middle[(code + n) % middle.length] ?? own);
            return [String(code), { fill: c, edge: shade(c, -0.35), top: shade(c, 0.25) }];
          }),
        ),
      };
    case "backgrounds":
      return { sky: [shade(dark, 0.05), shade(dark, 0.3)], layers: [] };
    case "models":
      return {
        size: [w / 2, h, (item.d ?? w) / 2],
        parts: [{ s: "rbox", p: [0, h / 2, 0], size: [w, h, item.d ?? w], c: own }],
      };
    case "environments":
      return {
        sky: [shade(own, 0.1), shade(own, 0.6)],
        sun: { dir: [0.5, -1, 0.35], color: "#fff6e0", intensity: 1.1 },
        ambient: shade(bright, -0.35),
        fog: { color: shade(own, 0.6), near: 60, far: 320 },
        ground: { color: shade(own, -0.2) },
      };
    case "sounds":
      return { wave: "triangle", from: 440 + 60 * (n % 8), seconds: 0.12, volume: 0.35 };
    case "songs":
      return {
        tempo: 100,
        patterns: {
          a: {
            pluck: [60, 0, 0, 0, 64, 0, 0, 0, 67, 0, 0, 0, 64, 0, 0, 0],
            bass: [36, 0, 0, 0, 0, 0, 0, 0, 43, 0, 0, 0, 0, 0, 0, 0],
          },
        },
        order: ["a"],
      };
  }
}

/** Adds a stand-in for an id that has no entry yet, and puts it on the list to draw. */
export function addStandIn(draft: Draft, item: ArtItem, palette: readonly string[]): boolean {
  const { path, schema } = ART_FILES[item.kind];
  const file = (draft.files[path]?.value ?? {}) as Record<string, unknown>;
  if (item.id in file) return false;
  draft.files[path] = {
    schema,
    value: { ...file, [item.id]: standIn(item, palette, Object.keys(file).length) },
  };
  draft.art = { ...draft.art, [artKey(item.kind, item.id)]: item };
  return true;
}

/** The items of a design's ids sheet. */
export function sheetItems(sheet: Sheet | undefined): ArtItem[] {
  if (!sheet) return [];
  return ART_KINDS.flatMap((kind) =>
    (
      sheet[kind] as readonly { id: string; what: string; w?: number; h?: number; d?: number }[]
    ).map((e) => ({ kind, ...e })),
  );
}

/** Stand-ins for everything in the sheet. */
export function addSheet(draft: Draft, design: Design): void {
  for (const item of sheetItems(design.sheet)) addStandIn(draft, item, design.style.palette);
}

/** Stores real entries of a kind and takes them off the list. */
export function storeArt(draft: Draft, kind: ArtKind, entries: Record<string, unknown>): void {
  const { path, schema } = ART_FILES[kind];
  const file = (draft.files[path]?.value ?? {}) as Record<string, unknown>;
  draft.files[path] = { schema, value: { ...file, ...entries } };
  const art = { ...draft.art };
  for (const id of Object.keys(entries)) delete art[artKey(kind, id)];
  draft.art = art;
}

/**
 * Takes the entries of an art file that a task wrote itself (not through `write_art`) off the
 * list: they are no longer the stand-ins of `before`.
 */
export function settleArt(draft: Draft, path: string, before: unknown): void {
  const file = draft.files[path];
  const kind = file && kindOfSchema(file.schema);
  if (!kind || !draft.art) return;
  const was = (before ?? {}) as Record<string, unknown>;
  const now = (file.value ?? {}) as Record<string, unknown>;
  const art = { ...draft.art };
  for (const id of Object.keys(now))
    if (JSON.stringify(now[id]) !== JSON.stringify(was[id])) delete art[artKey(kind, id)];
  draft.art = art;
}

export const artLeft = (draft: Draft): ArtItem[] => Object.values(draft.art ?? {});
