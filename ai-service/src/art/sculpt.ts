/**
 * Models from an artist's code (session 15, M6). The code runs in the painter child, as painter
 * code does, and gets only the sculpting tools; bones, clips, texture and the `.glb` file are made
 * here. Then the models are put over a package's primitive ones, under the same names.
 */
import {
  type Deflate,
  MODEL_SHEET,
  ROUND_SHEET,
  type SculptStyle,
  mix,
  build,
  createSculptor,
  blank,
  encodePng,
  falseColours,
  fewerColours,
  modelSheet,
  over,
  roundSheet,
  seenOnly,
  writeGlb,
} from "@forge/art-kit";
import type { Model, PackageModelsFile } from "@forge/game-lib";
import type { GameFolder } from "@forge/game-lib/build";
import type { Evaluate, Painted } from "./core.ts";

export interface SculptJob {
  readonly kind: "sculpt";
  readonly id: string;
  /** JavaScript: `function sculpt(art) { … }`. */
  readonly source: string;
  /** What it must fill: half width, height and half length, and how high it starts. */
  readonly size: readonly [number, number, number];
  readonly foot: number;
  readonly style: SculptStyle;
  readonly seed: number;
  /** The texture's side, pixels. */
  readonly side: number;
  /** What its sheet is shown on, and the player's colour there. */
  readonly ground: string;
  readonly tint: string;
  readonly most: number;
  /** A child's game: its sheet shows every side large, for the art check. */
  readonly round?: boolean;
}

export function paintSculpture(
  job: SculptJob,
  evaluate: Evaluate,
  deflate: Deflate,
  harden: <T>(v: T) => T,
): Painted {
  const { art, finish } = createSculptor(job.seed);
  evaluate(job.source)(harden(art));
  const fit = { size: job.size, foot: job.foot };
  const whole = seenOnly(finish(), job.style, fit);
  const solid = build(whole, job.style, fit, job.side);
  if (solid.triangles > job.most)
    throw new Error(
      `it has ${solid.triangles} triangles and may have ${job.most}: fewer hard pieces, or fewer sides`,
    );
  const w = job.round ? ROUND_SHEET.w : MODEL_SHEET.w;
  const h = job.round ? ROUND_SHEET.h * 2 : MODEL_SHEET.h;
  let sheet = modelSheet(solid, job.ground, job.tint);
  if (job.round) {
    const flat = build(falseColours(whole), { ...job.style, medium: "flat" }, fit, job.side);
    sheet = blank(w, h);
    over(sheet, roundSheet(solid, job.ground, job.tint), 0, 0);
    over(sheet, roundSheet(flat, "#303030"), 0, h / 2);
  }
  return {
    id: job.id,
    png: encodePng(fewerColours(sheet), deflate),
    w,
    h,
    parts: [{ name: "main", z: 0, pivot: [0, 0], box: [0, 0, w, h], cell: [0, 0, w, h] }],
    model: {
      glb: writeGlb(solid, deflate, {
        pixel: job.style.medium === "pixel",
        line: job.style.ink,
      }),
      triangles: solid.triangles,
      clips: solid.clips.map((c) => c.name),
      size: solid.size,
      foot: solid.foot,
    },
  };
}

type Box = { readonly lo: readonly number[]; readonly hi: readonly number[] };
const rad = Math.PI / 180;
/** The box round a primitive model's parts: sizes in `models.json` are only about right. */
export function modelBox(m: Model): Box {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of m.parts) {
    const [a = 1, b = a, c = a] = p.size;
    let half = [a / 2, b / 2, c / 2];
    let up = 0;
    if (p.s === "cylinder") half = [Math.max(a, c) / 2, b / 2, Math.max(a, c) / 2];
    if (p.s === "cone" || p.s === "capsule") half = [a / 2, b / 2, a / 2];
    if (p.s === "torus") half = [(a + b) / 2, b / 2, (a + b) / 2];
    if (p.s === "lathe" && p.pts) {
      const r = Math.max(...p.pts.filter((_, i) => i % 2 === 0));
      const ys = p.pts.filter((_, i) => i % 2 === 1);
      half = [r, (Math.max(...ys) - Math.min(...ys)) / 2, r];
      up = (Math.max(...ys) + Math.min(...ys)) / 2;
    }
    const [rx, ry, rz] = (p.r ?? [0, 0, 0]).map((d) => d * rad) as [number, number, number];
    for (let k = 0; k < 8; k++) {
      let x = half[0]! * (k & 1 ? 1 : -1);
      let y = half[1]! * (k & 2 ? 1 : -1) + up;
      let z = half[2]! * (k & 4 ? 1 : -1);
      [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
      [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
      [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), z * Math.cos(ry) - x * Math.sin(ry)];
      [x, y, z].forEach((v, i) => {
        lo[i] = Math.min(lo[i]!, v + p.p[i]!);
        hi[i] = Math.max(hi[i]!, v + p.p[i]!);
      });
    }
  }
  return { lo, hi };
}

/** Which clip plays for each thing the games ask for, the first that the model has. */
const CLIPS: Readonly<Record<string, readonly string[]>> = {
  idle: ["idle"],
  move: ["run", "walk"],
  walk: ["walk"],
  run: ["run", "walk"],
  jump: ["jump"],
  hit: ["hit"],
  attack: ["attack", "hit"],
  use: ["attack"],
  reach: ["attack", "walk"],
  crawl: ["walk"],
  fly: ["fly", "walk"],
  scare: ["attack", "jump"],
};

/** Media that hold back on colour. */
const INK: Partial<Record<SculptStyle["medium"], { readonly saturation: number }>> = {
  ink: { saturation: 0.3 },
  pencil: { saturation: 0.75 },
  watercolour: { saturation: 0.85 },
};
/** The world's surfaces in the medium its models are made in; real ones need no brush. */
export function brushWorld(folder: GameFolder, medium: SculptStyle["medium"]): GameFolder {
  const path = dataPath(folder, "environments");
  if (!path || medium === "realistic" || medium === "gritty") return folder;
  const worlds = folder.data[path] as Record<string, { look?: object }>;
  return {
    ...folder,
    data: {
      ...folder.data,
      [path]: Object.fromEntries(
        Object.entries(worlds).map(([id, w]) => [
          id,
          { ...w, look: { brush: medium, ...INK[medium], ...w.look } },
        ]),
      ),
    },
  };
}

const luma = (c: string) =>
  [1, 3, 5].reduce((n, i, k) => n + parseInt(c.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k]!, 0) /
  255;
/** A colour no darker than `least`, of the same hue. */
const atLeast = (c: string, least: number): string =>
  luma(c) >= least ? c : mix(c, "#ffffff", (least - luma(c)) / (1 - luma(c)));

interface World {
  readonly sky: readonly [string, string];
  readonly ambient: string;
  readonly sun: { readonly color: string; readonly intensity: number };
  readonly ground: { readonly color: string; readonly color2?: string };
  readonly surfaces?: Readonly<Record<string, string>>;
  readonly look?: { readonly time?: number; readonly exposure?: number };
}
/**
 * A night a player can see in, and a race camera near enough to tell who is driving. Horror keeps
 * its dark: there the torch lights the way.
 */
export function seeable(folder: GameFolder, family: string): GameFolder {
  if (family === "horror") return folder;
  const data: Record<string, unknown> = { ...folder.data };
  const path = dataPath(folder, "environments");
  if (path)
    data[path] = Object.fromEntries(
      Object.entries(folder.data[path] as Record<string, World>).map(([id, w]) => {
        if ((luma(w.sky[0]) + luma(w.sky[1]) + luma(w.ambient)) / 3 > 0.4) return [id, w];
        const { surfaces } = w;
        return [
          id,
          {
            ...w,
            ambient: atLeast(w.ambient, 0.7),
            sun: {
              color: atLeast(w.sun.color, 0.7),
              intensity: Math.max(w.sun.intensity, 1.8),
              dir: (w.sun as { dir?: unknown }).dir,
            },
            ground: {
              ...w.ground,
              color: atLeast(w.ground.color, 0.34),
              ...(w.ground.color2 ? { color2: atLeast(w.ground.color2, 0.38) } : {}),
            },
            ...(surfaces
              ? {
                  surfaces: Object.fromEntries(
                    Object.entries(surfaces).map(([k, c]) => [k, atLeast(c, 0.36)]),
                  ),
                }
              : {}),
            look: {
              ...w.look,
              exposure: Math.max(w.look?.exposure ?? 2, 2),
              ...(w.look?.time !== undefined
                ? { time: Math.min(0.8, Math.max(0.2, w.look.time)) }
                : {}),
            },
          },
        ];
      }),
    );
  const tuning = dataPath(folder, "racing.tuning");
  if (tuning) {
    const t = folder.data[tuning] as { cameraBack?: number; cameraUp?: number };
    data[tuning] = {
      ...t,
      cameraBack: Math.min(t.cameraBack ?? 8, 5.8),
      cameraUp: Math.min(t.cameraUp ?? 3, 2.7),
    };
  }
  return { ...folder, data } as GameFolder;
}

/** The entry of a finished model in place of a plain one. */
export function standIn(old: Model, asset: string, p: Painted): PackageModelsFile[string] {
  const { clips } = p.model!;
  const animations = Object.fromEntries(
    Object.entries(CLIPS).flatMap(([role, of]) => {
      const clip = of.find((c) => clips.includes(c));
      return clip ? [[role, clip]] : [];
    }),
  );
  return {
    gltf: asset,
    size: old.size,
    placed: true,
    ...(old.shadow !== undefined ? { shadow: old.shadow } : {}),
    ...(old.tint ? { tint: old.tint } : {}),
    ...(old.tint2 ? { tint2: old.tint2 } : {}),
    ...(clips.length ? { animations } : {}),
    ...(old.mounts ? { mounts: old.mounts } : {}),
    ...(old.mount ? { mount: old.mount } : {}),
  };
}

/** Puts finished models over a package's primitive ones; hit boxes and mounts stay as they were. */
export function dressModels(
  folder: GameFolder,
  made: ReadonlyMap<string, Painted>,
  limits: { readonly bytes: number; readonly triangles: number },
): { readonly folder: GameFolder; readonly used: number; readonly left: readonly string[] } {
  const path = modelsPath(folder);
  const left: string[] = [];
  if (!path) return { folder, used: 0, left };
  const next: PackageModelsFile = { ...(folder.data[path] as PackageModelsFile) };
  const assets: Record<string, string> = { ...folder.assets };
  const kinds: Record<string, { kind: string }> = {
    ...(folder.manifest as { assets?: Record<string, { kind: string }> }).assets,
  };
  let [bytes, triangles, used] = [0, 0, 0];
  for (const [id, p] of made) {
    const old = next[id];
    if (!old || "gltf" in old || !p.model) continue;
    const { glb } = p.model;
    if (bytes + glb.length > limits.bytes || triangles + p.model.triangles > limits.triangles) {
      left.push(id);
      continue;
    }
    bytes += glb.length;
    triangles += p.model.triangles;
    used++;
    const asset = `art-${p.id}`;
    assets[asset] = Buffer.from(glb).toString("base64");
    kinds[asset] = { kind: "model" };
    next[id] = standIn(old, asset, p);
  }
  return {
    folder: {
      ...folder,
      manifest: { ...folder.manifest, assets: kinds },
      data: { ...folder.data, [path]: next },
      assets,
    } as GameFolder,
    used,
    left,
  };
}

const dataPath = (folder: Pick<GameFolder, "manifest">, schema: string): string | undefined =>
  Object.entries((folder.manifest as { data: Record<string, { schema: string }> }).data).find(
    ([, d]) => d.schema === schema,
  )?.[0];
export const modelsPath = (folder: Pick<GameFolder, "manifest">): string | undefined =>
  dataPath(folder, "models");
