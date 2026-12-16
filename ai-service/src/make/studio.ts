/**
 * A build's painting, beside the AI's own work (session 15). Pictures are made from the draft's
 * vector looks and style as soon as they are there, and laid over a package that is handed out.
 * The draft itself never holds one, so the bot always plays the bare game, a checkpoint stays
 * small, and a resumed build paints again only what its store has lost.
 *
 * Nothing here can fail a build: a picture that isn't ready, or won't come, leaves the look it
 * stands for as it was.
 */
import type { Bundle, Look, LooksFile, Model } from "@forge/game-lib";
import { type GameFolder, buildBundle } from "@forge/game-lib/build";
import { createHash } from "node:crypto";
import { checkPainter } from "../art/check.ts";
import {
  type DressPlan,
  FULL_ART,
  QUICK_ART,
  keyed,
  lookScale,
  painterJob,
  planPictures,
  seedFor,
  vectorJob,
} from "../art/dress.ts";
import type { Painted } from "../art/core.ts";
import type { PainterPool } from "../art/runner.ts";
import { bounds } from "../art/looks.ts";
import { isPlace, placesOf } from "../art/places.ts";
import type { PictureStore } from "../art/store.ts";
import { type StyleSheet, sheetOf, wordsOf } from "../art/style.ts";
import { ART_CHECK, type AskJudge, NOT_LOOKED, type StampArt, checkArt } from "./artcheck/index.ts";
import { withOrderFiles } from "./assemble.ts";
import { type Design, dimensionOf } from "./design.ts";
import { type Draft, draftFolder } from "./draft.ts";
import type { FamilyAdapter } from "./families/types.ts";
import type { Mode } from "../types.ts";
import type { ProfileId } from "./profiles.ts";
import { type ModelStudio, studio3dFor } from "./studio3d.ts";

/** What a build needs to paint: somewhere to run the painters, and where finished pictures go. */
export interface Artist {
  readonly painter: PainterPool;
  readonly store: PictureStore;
}

export interface Studio {
  /** Starts painting what a draft needs; returns at once. */
  begin(draft: Draft): void;
  /**
   * The draft's game with its pictures on, once they are ready or `waitMs` is over. Undefined
   * when there is nothing to put on it (then the bare bundle is the game).
   */
  dress(draft: Draft, waitMs: number): Promise<Dressed | undefined>;
  readonly sheet: StyleSheet;
  /** Whether this game is painted at all. */
  readonly open: boolean;
  /** A look as code alone paints it, for an artist to better. */
  plainLook(look: Look, id: string, what: string): Promise<Painted | undefined>;
  /** One look painted from an artist's code, as the game would have it. */
  paintLook(look: Look, id: string, source: string): Promise<Painted>;
  /** Kid mode: why the art check stops that picture, or undefined. */
  fault(look: Look, id: string, source: string): Promise<string | undefined>;
  /** A 3D game's models are sculpted instead of its looks being painted. */
  readonly models?: ModelStudio;
}

/** An artist's drawing code for a look, and the look it was drawn for. */
export interface Drawing {
  readonly source: string;
  readonly of: string;
}
/**
 * Marks the look a drawing belongs to: once its parts are elsewhere or of another size, the
 * drawing no longer fits. How a part moves and what colour it was make no difference to that.
 */
export const lookMark = (look: Look | Model): string => {
  const tenth = (v: number) => Math.round(v * 10) / 10;
  const fits = isLook(look)
    ? look.parts.map((p) => {
        const b = bounds({ ...look, parts: [p] });
        return [
          [b.x0, b.y0, b.x1, b.y1].map(tenth),
          (p.pivot ?? [0, 0]).map(tenth),
          p.z ?? 0,
          p.shapes.flatMap((s) => (s.t === "eye" ? [[s.x, s.y, s.r].map(tenth)] : [])),
          isPlace(look) ? (look as { was?: string }).was : 0,
        ];
      })
    : look;
  return createHash("sha256").update(JSON.stringify(fits)).digest("hex").slice(0, 16);
};
/** A look's parts are made of shapes; a model's part is one. */
const isLook = (look: Look | Model): look is Look =>
  look.parts.every((p) => "shapes" in (p as object));
/**
 * The game with the player's drawing as its hero, or undefined when it can't be. A `secret`
 * drawing is one no provider may see: the caller shows a judge the game without it, and the
 * guard, not this build's stamp, lets its file in.
 */
export type PutHero = (
  bundle: Bundle,
) => Promise<
  { readonly bundle: Bundle; readonly secret: readonly string[] } | { readonly why: string }
>;
export interface Dressed {
  /** The same game as a judge may see it, when that isn't `bundle` itself. */
  readonly shown?: Bundle;
  readonly bundle: Bundle;
  readonly warnings: readonly string[];
}

/**
 * A dressed folder as a package, the player's drawing in it, and in kid mode the stamp for its
 * files: exactly those that were checked, so a drawing nobody could check isn't in it.
 */
export async function finishBundle(
  folder: GameFolder,
  hero: PutHero | undefined,
  stamp: StampArt | undefined,
): Promise<Dressed | undefined> {
  const built = await buildBundle(folder);
  if (!built.bundle) return undefined;
  const put = await hero?.(built.bundle).catch(() => ({ why: "it didn't fit the game" }));
  const on = put && "bundle" in put ? put : undefined;
  const bundle = on?.bundle ?? built.bundle;
  const checked = Object.values(bundle.manifest.assets)
    .map((a) => a.sha256)
    .filter((h) => !on?.secret.includes(h));
  // no stamp kept, no pictures
  if (stamp && checked.length) await stamp({ checkVersion: ART_CHECK, assets: checked });
  return {
    bundle,
    ...(on?.secret.length ? { shown: built.bundle } : {}),
    warnings: put && "why" in put ? [`the drawing isn't the hero: ${put.why}`] : [],
  };
}

/** What an artist may draw of a draft: its looks, and its places when it stays on one screen. */
export const looksToDraw = (draft: Draft, family: string): LooksFile => ({
  ...((Object.values(draft.files).find((f) => f.schema === "looks")?.value ?? {}) as LooksFile),
  ...placesOf(family, draft.sources, Object.values(draft.files)),
});

/** Pictures sent to a painter at once: few, so the first ones are ready early. */
const BATCH = 12;

export function studioFor(
  artist: Artist | undefined,
  o: {
    readonly design: Design;
    readonly family: FamilyAdapter;
    readonly mode: Mode;
    readonly profile: ProfileId;
    readonly request?: string;
    /** Another medium than the design's own (`make:art --medium`). */
    readonly medium?: StyleSheet["medium"] | "lowpoly";
    /** The drawings the artists have made so far, by look. */
    readonly drawings?: () => Readonly<Record<string, Drawing>>;
    /** Kid mode: the judge for the art check, and who keeps its stamps. Without both, no pictures. */
    readonly look?: AskJudge;
    readonly onChecked?: StampArt;
    /** The player's own drawing as the hero: puts it in the finished bundle. */
    readonly hero?: PutHero;
  },
): Studio {
  // a kid's game carries only pictures that were checked one by one (session 15, section 7)
  const kid = o.mode !== "adult";
  if (!artist || (kid && !(o.look && o.onChecked)))
    return {
      begin: () => undefined,
      // the player's drawing needs no painter
      dress: async (draft) =>
        o.hero
          ? finishBundle(
              draftFolder(withOrderFiles(draft, o.design, o.family)),
              o.hero,
              kid ? o.onChecked : undefined,
            ).catch(() => undefined)
          : undefined,
      open: false,
      sheet: sheetOf(o.design, o.request),
      plainLook: () => Promise.resolve(undefined),
      paintLook: () => Promise.reject(new Error("nothing is painted here")),
      fault: () => Promise.resolve(NOT_LOOKED),
    };
  if (dimensionOf(o.design) === "3d") return studio3dFor(artist, o);
  const { painter, store } = artist;
  const { design, family } = o;
  const medium = o.medium === "lowpoly" ? "flat" : o.medium;
  const sheet = { ...sheetOf(design, o.request), ...(medium ? { medium } : {}) };
  const words = wordsOf(design);
  const doing = new Map<string, Promise<void>>();
  const failed = new Map<string, string>();
  /** Kid mode: what this build's own check passed. Nothing from a store or a checkpoint counts. */
  const passed = new Map<string, Painted>();
  const stopped = new Map<string, string>();
  const checking = new Map<string, Promise<void>>();

  const folderOf = (draft: Draft) => draftFolder(withOrderFiles(draft, design, family));
  /** Drawings that still fit their look and whose picture is not known to be bad. */
  const drawingsFor = (draft: Draft): ReadonlyMap<string, string> => {
    const out = new Map<string, string>();
    const looks = looksToDraw(draft, family.family);
    for (const [id, d] of Object.entries(o.drawings?.() ?? {})) {
      const look = looks[id];
      // a checkpoint comes from outside, so its code is checked again
      if (!look || d.of !== lookMark(look) || checkPainter(d.source).length) continue;
      const { key } = ownJob(look, id, d.source);
      if (!failed.has(key) && !stopped.has(key)) out.set(id, d.source);
    }
    return out;
  };
  const planFor = (draft: Draft): DressPlan =>
    planPictures(folderOf(draft), {
      painters: drawingsFor(draft),
      sheet,
      family: family.family,
      limits: o.profile === "quick" ? QUICK_ART : FULL_ART,
      words,
      first: design.cast.map((c) => c.id),
    });

  /** Has every painted picture of a plan looked at, once each. */
  const check = (plan: DressPlan): Promise<unknown> => {
    const todo = plan.jobs.flatMap((j) => {
      const p = store.get(j.key);
      const known = passed.has(j.key) || stopped.has(j.key) || checking.has(j.key);
      return p && !known ? [[j.key, p] as const] : [];
    });
    if (todo.length) {
      const done = checkArt(todo, o.look!).then((c) => {
        for (const [k, p] of c.passed) passed.set(k, p);
        // what nobody could look at may be asked about again; a fault stands
        for (const [k, why] of c.failed) if (why !== NOT_LOOKED) stopped.set(k, why);
      });
      for (const [k] of todo)
        checking.set(
          k,
          done.catch(() => undefined).finally(() => checking.delete(k)),
        );
    }
    return Promise.all(plan.jobs.map((j) => checking.get(j.key)));
  };

  const paint = async (plan: DressPlan): Promise<unknown> => {
    await brush(plan);
    return kid ? check(plan) : undefined;
  };
  const brush = (plan: DressPlan): Promise<unknown> => {
    const todo = plan.jobs.filter(
      (j) => !store.get(j.key) && !doing.has(j.key) && !failed.has(j.key),
    );
    for (let i = 0; i < todo.length; i += BATCH) {
      const some = todo.slice(i, i + BATCH);
      const done = painter.paint(some.map((j) => j.job)).then(
        (list) => {
          for (const p of list)
            if (p.error) failed.set(p.id, p.error);
            else store.set(p.id, p);
        },
        (e: unknown) => {
          for (const j of some) failed.set(j.key, e instanceof Error ? e.message : String(e));
        },
      );
      for (const j of some)
        doing.set(
          j.key,
          done.finally(() => doing.delete(j.key)),
        );
    }
    return Promise.all(plan.jobs.map((j) => doing.get(j.key)));
  };

  const ownJob = (look: Look, id: string, source: string) =>
    keyed(painterJob(look, source, lookScale(look, sheet), seedFor(sheet, id), sheet));
  const one = async (look: Look, id: string, source: string): Promise<[string, Painted]> => {
    const { key, job } = ownJob(look, id, source);
    const had = store.get(key);
    if (had) return [key, had];
    const [p] = await painter.paint([job]);
    if (p && !p.error) store.set(key, p);
    return [key, p ?? { id: key, w: 0, h: 0, parts: [], error: "it wasn't painted" }];
  };
  /** Plans, paints, and plans again while a drawing turned out bad: the plain look takes over. */
  const painted = async (draft: Draft): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      const before = drawingsFor(draft).size;
      await paint(planFor(draft));
      if (drawingsFor(draft).size === before) return;
    }
  };

  return {
    sheet,
    open: true,
    async plainLook(look, id, what) {
      const px = lookScale(look, sheet);
      const { key, job } = keyed(vectorJob(look, what, px, seedFor(sheet, id), sheet));
      const had = store.get(key);
      if (had) return had;
      const [p] = await painter.paint([job]).catch(() => []);
      if (!p || p.error) return undefined;
      store.set(key, p);
      return p;
    },
    async paintLook(look, id, source) {
      const [key, p] = await one(look, id, source);
      // what was checked is what is used
      return passed.get(key) ?? p;
    },
    async fault(look, id, source) {
      if (!kid) return undefined;
      const [key, p] = await one(look, id, source);
      const c = await checkArt([[key, p]], o.look!);
      const good = c.passed.get(key);
      if (good) {
        passed.set(key, good);
        return undefined;
      }
      const why = c.failed.get(key) ?? NOT_LOOKED;
      if (why !== NOT_LOOKED) stopped.set(key, why);
      return why;
    },
    begin(draft) {
      try {
        void painted(draft).catch(() => undefined);
      } catch {
        // a half-made draft may not be drawable yet; the next one is
      }
    },
    async dress(draft, waitMs) {
      try {
        const all = painted(draft);
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          all,
          new Promise((r) => {
            timer = setTimeout(r, waitMs);
          }),
        ]);
        clearTimeout(timer);
        const plan = planFor(draft);
        const on = plan.dress(folderOf(draft), (k) => (kid ? passed.get(k) : store.get(k)));
        if (on.used === 0 && !o.hero) return undefined;
        const done = await finishBundle(on.folder, o.hero, kid ? o.onChecked : undefined);
        if (!done) return undefined;
        const not = plan.jobs.filter((j) => stopped.has(j.key));
        const bad = plan.jobs.filter((j) => failed.has(j.key)).map((j) => j.use);
        return {
          bundle: done.bundle,
          ...(done.shown ? { shown: done.shown } : {}),
          warnings: [
            ...done.warnings,
            ...(on.left.length
              ? [`left unpainted to keep the game small: ${on.left.join(", ")}`]
              : []),
            ...not.map((j) => `the art check stopped ${j.use}: ${stopped.get(j.key)!}`),
            ...(bad.length ? [`could not be painted, so drawn plain: ${bad.join(", ")}`] : []),
          ],
        };
      } catch {
        return undefined;
      }
    },
  };
}
