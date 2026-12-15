/**
 * A build's painting, beside the AI's own work (session 15). Pictures are made from the draft's
 * vector looks and style as soon as they are there, and laid over a package that is handed out.
 * The draft itself never holds one, so the bot always plays the bare game, a checkpoint stays
 * small, and a resumed build paints again only what its store has lost.
 *
 * Nothing here can fail a build: a picture that isn't ready, or won't come, leaves the look it
 * stands for as it was.
 */
import type { Bundle } from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { type DressPlan, FULL_ART, QUICK_ART, planPictures } from "../art/dress.ts";
import type { PainterPool } from "../art/runner.ts";
import type { PictureStore } from "../art/store.ts";
import { sheetOf, wordsOf } from "../art/style.ts";
import { withOrderFiles } from "./assemble.ts";
import { type Design, dimensionOf } from "./design.ts";
import { type Draft, draftFolder } from "./draft.ts";
import type { FamilyAdapter } from "./families/types.ts";
import type { Mode } from "../types.ts";
import type { ProfileId } from "./profiles.ts";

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
}
export interface Dressed {
  readonly bundle: Bundle;
  readonly warnings: readonly string[];
}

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
  },
): Studio {
  // a kid's game carries no pictures until they can be checked one by one (session 15, section 7)
  if (!artist || o.mode !== "adult" || dimensionOf(o.design) === "3d")
    return { begin: () => undefined, dress: () => Promise.resolve(undefined) };
  const { painter, store } = artist;
  const { design, family } = o;
  const sheet = sheetOf(design, o.request);
  const words = wordsOf(design);
  const doing = new Map<string, Promise<void>>();
  const failed = new Map<string, string>();

  const folderOf = (draft: Draft) => draftFolder(withOrderFiles(draft, design, family));
  const planFor = (draft: Draft): DressPlan =>
    planPictures(folderOf(draft), {
      sheet,
      family: family.family,
      limits: o.profile === "quick" ? QUICK_ART : FULL_ART,
      words,
      first: design.cast.map((c) => c.id),
    });

  const paint = (plan: DressPlan): Promise<unknown> => {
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

  return {
    begin(draft) {
      try {
        void paint(planFor(draft));
      } catch {
        // a half-made draft may not be drawable yet; the next one is
      }
    },
    async dress(draft, waitMs) {
      try {
        const plan = planFor(draft);
        const all = paint(plan);
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          all,
          new Promise((r) => {
            timer = setTimeout(r, waitMs);
          }),
        ]);
        clearTimeout(timer);
        const on = plan.dress(folderOf(draft), (k) => store.get(k));
        if (on.used === 0) return undefined;
        const built = await buildBundle(on.folder);
        if (!built.bundle) return undefined;
        const bad = plan.jobs.filter((j) => failed.has(j.key)).map((j) => j.use);
        return {
          bundle: built.bundle,
          warnings: [
            ...(on.left.length
              ? [`left unpainted to keep the game small: ${on.left.join(", ")}`]
              : []),
            ...(bad.length ? [`could not be painted, so drawn plain: ${bad.join(", ")}`] : []),
          ],
        };
      } catch {
        return undefined;
      }
    },
  };
}
