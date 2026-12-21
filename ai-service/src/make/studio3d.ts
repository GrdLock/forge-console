/**
 * A 3D build's sculpting room (session 15, M6): the AI's own models of what carries the game,
 * made beside the levels and put over the plain ones of the same name when the game is handed
 * out. As with pictures, the draft never holds one, the bot plays the bare game, and nothing here
 * can fail a build.
 */
import { seedOf } from "@forge/art-kit";
import type { Model, PackageModelsFile } from "@forge/game-lib";
import { checkPainter } from "../art/check.ts";
import type { Painted } from "../art/core.ts";
import { keyed } from "../art/dress.ts";
import { type SculptJob, brushWorld, dressModels, modelBox, seeable } from "../art/sculpt.ts";
import { type StyleSheet, sheetOf } from "../art/style.ts";
import { NOT_LOOKED, type AskJudge, type StampArt, checkArt } from "./artcheck/index.ts";
import { withOrderFiles } from "./assemble.ts";
import type { Design } from "./design.ts";
import { type Draft, draftFolder } from "./draft.ts";
import type { FamilyAdapter } from "./families/types.ts";
import type { Mode } from "../types.ts";
import type { ProfileId } from "./profiles.ts";
import {
  type Artist,
  type Drawing,
  type PutHero,
  type Studio,
  finishBundle,
  lookMark,
} from "./studio.ts";

export interface ModelStudio {
  readonly medium: SculptJob["style"]["medium"];
  /** One model made from an artist's code, as the game would have it. */
  make(model: Model, id: string, source: string): Promise<Painted>;
  /** Kid mode: why the art check stops it, or undefined. */
  fault(model: Model, id: string, source: string): Promise<string | undefined>;
}

/** Triangles and bytes of one model, and of all a game may have. */
const LIMITS: Readonly<Record<ProfileId, { one: number; all: number; bytes: number }>> = {
  quick: { one: 18_000, all: 110_000, bytes: 7 * 1024 * 1024 },
  standard: { one: 22_000, all: 140_000, bytes: 10 * 1024 * 1024 },
  deep: { one: 26_000, all: 190_000, bytes: 13 * 1024 * 1024 },
  local: { one: 18_000, all: 110_000, bytes: 7 * 1024 * 1024 },
};

const LOWPOLY = /\blow[- ]?poly|\bfacet/i;
export const medium3d = (sheet: StyleSheet, design: Design, request = ""): ModelStudio["medium"] =>
  LOWPOLY.test(`${design.style.note} ${design.style.why} ${request}`) || sheet.medium === "flat"
    ? "lowpoly"
    : sheet.medium;

export function studio3dFor(
  artist: Artist,
  o: {
    readonly design: Design;
    readonly family: FamilyAdapter;
    readonly mode: Mode;
    readonly profile: ProfileId;
    readonly request?: string;
    readonly medium?: ModelStudio["medium"];
    readonly drawings?: () => Readonly<Record<string, Drawing>>;
    readonly look?: AskJudge;
    readonly onChecked?: StampArt;
    readonly hero?: PutHero;
  },
): Studio {
  const { painter, store } = artist;
  const { design } = o;
  const kid = o.mode !== "adult";
  const sheet = sheetOf(design, o.request);
  const medium = o.medium ?? medium3d(sheet, design, o.request);
  const limits = LIMITS[o.profile];
  const doing = new Map<string, Promise<Painted>>();
  const failed = new Map<string, string>();
  const passed = new Map<string, Painted>();
  const stopped = new Map<string, string>();

  const jobOf = (model: Model, id: string, source: string) => {
    const { lo, hi } = modelBox(model);
    const size = [0, 2].map((i) => Math.max(0.02, Math.abs(lo[i]!), Math.abs(hi[i]!)));
    const job: SculptJob = {
      kind: "sculpt",
      id,
      source,
      size: [size[0]!, Math.max(0.02, hi[1]! - lo[1]!), size[1]!],
      foot: lo[1]!,
      style: { medium, ink: sheet.roles.line, seed: (sheet.seed + seedOf(id)) % 100000 },
      seed: seedOf(id) % 100000,
      side: 512,
      ground: medium === "neon" ? "#2a2c3a" : "#8f9796",
      tint: model.tint ?? "#c23b2e",
      most: limits.one,
      ...(kid ? { round: true } : {}),
    };
    return keyed(job);
  };
  const make = (model: Model, id: string, source: string): Promise<Painted> => {
    const { key, job } = jobOf(model, id, source);
    const had = store.get(key) ?? doing.get(key);
    if (had) return Promise.resolve(had);
    const bad = (error: string): Painted => ({ id: key, w: 0, h: 0, parts: [], error });
    const done = painter
      .paint([job])
      .then(([p]) => p ?? bad("it wasn't made"))
      .catch((e: unknown) => bad(e instanceof Error ? e.message : String(e)))
      .then((p) => {
        if (p.error) failed.set(key, p.error);
        else store.set(key, p);
        doing.delete(key);
        return p;
      });
    doing.set(key, done);
    return done;
  };
  const fault = async (model: Model, id: string, source: string): Promise<string | undefined> => {
    if (!kid) return undefined;
    const p = await make(model, id, source);
    if (passed.has(p.id)) return undefined;
    const c = await checkArt([[p.id, p]], o.look!);
    const good = c.passed.get(p.id);
    if (good) {
      passed.set(p.id, good);
      return undefined;
    }
    const why = c.failed.get(p.id) ?? NOT_LOOKED;
    if (why !== NOT_LOOKED) stopped.set(p.id, why);
    return why;
  };

  /** The artists' models that still belong to this draft: made, and in kid mode checked. */
  const ready = async (draft: Draft): Promise<Map<string, Painted>> => {
    const out = new Map<string, Painted>();
    const models = (Object.values(draft.files).find((f) => f.schema === "models")?.value ??
      {}) as PackageModelsFile;
    await Promise.all(
      Object.entries(o.drawings?.() ?? {}).map(async ([id, d]) => {
        const model = models[id];
        // a checkpoint comes from outside, so its code is checked again
        if (!model || "gltf" in model || d.of !== lookMark(model)) return;
        if (checkPainter(d.source, "sculpt").length) return;
        const p = await make(model, id, d.source);
        if (p.error || (kid && (await fault(model, id, d.source)))) return;
        out.set(id, kid ? passed.get(p.id)! : p);
      }),
    );
    // in the drawings' order, so the hero is never the one left out
    const order = Object.keys(o.drawings?.() ?? {});
    return new Map([...out].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])));
  };

  return {
    sheet,
    open: true,
    models: {
      medium,
      // what was checked is what is used
      make: async (model, id, source) => {
        const p = await make(model, id, source);
        return passed.get(p.id) ?? p;
      },
      fault,
    },
    plainLook: () => Promise.resolve(undefined),
    paintLook: () => Promise.reject(new Error("a 3D game has models")),
    fault: () => Promise.resolve(NOT_LOOKED),
    begin(draft) {
      void ready(draft).catch(() => undefined);
    },
    async dress(draft, waitMs) {
      try {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const made = await Promise.race([
          ready(draft),
          new Promise<undefined>((r) => {
            timer = setTimeout(() => r(undefined), waitMs);
          }),
        ]);
        clearTimeout(timer);
        const folder = draftFolder(withOrderFiles(draft, design, o.family));
        const on = dressModels(
          seeable(brushWorld(folder, medium), design.family),
          made ?? new Map(),
          {
            bytes: limits.bytes,
            triangles: limits.all,
          },
        );
        if (!on.used && on.folder === folder && !o.hero) return undefined;
        const done = await finishBundle(on.folder, o.hero, kid ? o.onChecked : undefined);
        if (!done) return undefined;
        return {
          ...done,
          warnings: [
            ...done.warnings,
            ...(on.left.length ? [`left plain to keep the game small: ${on.left.join(", ")}`] : []),
            ...[...stopped.values()].map((why) => `the art check stopped a model: ${why}`),
          ],
        };
      } catch {
        return undefined;
      }
    },
  };
}
