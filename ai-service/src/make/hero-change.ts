/**
 * Another hero for a game that is already made (session 15, M8): the player's drawing, as drawn
 * or made again in the game's medium. The shell sends only the hero's own look or model, never the
 * game, and gets back the part that changes.
 */
import {
  type HeroPatch,
  type LooksFile,
  type PackageModelsFile,
  looksFileSchema,
  modelsFileSchema,
  sha256Hex,
} from "@forge/game-lib";
import { drawingForAi } from "../art/drawn.ts";
import type { Mode } from "../types.ts";
import { ART_CHECK, type AskJudge, type StampArt } from "./artcheck/index.ts";
import { type Design, dimensionOf } from "./design.ts";
import { adapterFor } from "./families/index.ts";
import {
  type Hero,
  asParts,
  drawnPatch,
  heroLookIds,
  heroModelId,
  paintedLook,
  sculptedModel,
} from "./hero.ts";
import { PAINTER_PLAN, drawSubject } from "./painters.ts";
import type { MakeDeps } from "./pipeline.ts";
import type { Profile } from "./profiles.ts";
import { sculptSubject } from "./sculptors.ts";
import { studioFor } from "./studio.ts";
import type { RunRequest } from "../loop/runner.ts";

export interface HeroFiles {
  readonly looks?: LooksFile;
  readonly models?: PackageModelsFile;
}
export interface HeroChange {
  readonly patch?: HeroPatch;
  /** Why there is none, in words for the player. */
  readonly why?: string;
}

/** The hero's looks or models from outside: a few, each of them sound. */
export function readHeroFiles(m: Record<string, unknown>): HeroFiles | undefined {
  const out: { looks?: LooksFile; models?: PackageModelsFile } = {};
  if (m.looks !== undefined) {
    const r = looksFileSchema.safeParse(m.looks);
    if (!r.success) return undefined;
    out.looks = r.data as LooksFile;
  }
  if (m.models !== undefined) {
    const r = modelsFileSchema.safeParse(m.models);
    if (!r.success) return undefined;
    out.models = r.data as PackageModelsFile;
  }
  return out.looks || out.models ? out : undefined;
}

const NO_HERO = "This game has no hero to see, so a drawing can't be it.";

export async function changeHero(
  deps: MakeDeps,
  o: {
    readonly hero: Hero;
    readonly mode: Mode;
    readonly profile: Profile;
    readonly design: Design;
    readonly files: HeroFiles;
    /** The game's other picture files, by hash, for the guard to add to the stamp. */
    readonly others?: readonly string[];
    readonly onChecked?: StampArt;
    readonly signal?: AbortSignal;
  },
): Promise<HeroChange> {
  const { hero, design, profile } = o;
  const kid = o.mode !== "adult";
  const files: HeroFiles =
    dimensionOf(design) === "3d"
      ? o.files.models
        ? { models: o.files.models }
        : {}
      : o.files.looks
        ? { looks: o.files.looks }
        : {};
  const run = async (step: "look" | "paint", r: Omit<RunRequest, "budget" | "signal">) => {
    await deps.runTask(step, false, {
      ...r,
      budget: profile.budgets[step],
      signal: o.signal ?? new AbortController().signal,
    });
  };
  const look: AskJudge = (r) =>
    run("look", {
      system: { stable: r.system, extra: "" },
      prompt: r.prompt,
      images: r.images,
      tools: r.tools,
    });
  const keep = async (patch: HeroPatch): Promise<HeroChange> => {
    if (kid && !hero.secret) {
      if (!o.onChecked) return { why: "Nobody could look at it just now. Try again in a bit." };
      const assets = await Promise.all(Object.values(patch.assets).map((a) => sha256Hex(a.data)));
      const others = o.others ?? [];
      await o.onChecked({
        checkVersion: ART_CHECK,
        assets,
        ...(others.length ? { with: others } : {}),
      });
    }
    return { patch };
  };

  if (hero.how === "drawn") {
    const patch = await drawnPatch(hero, design, files, kid, look);
    if (!patch) return { why: NO_HERO };
    if ("fault" in patch)
      return { why: "This drawing can't go in the game. Let's change it a bit." };
    return keep(patch);
  }

  const family = adapterFor(design);
  if (!family) return { why: NO_HERO };
  const studio = studioFor(deps.artist, {
    design,
    family,
    mode: o.mode,
    profile: profile.id,
    look,
    ...(o.onChecked ? { onChecked: o.onChecked } : {}),
  });
  if (!studio.open) return { why: "Nothing can be painted just now." };
  const { redraws } = PAINTER_PLAN[profile.id];
  const drawn = drawingForAi(hero.drawing);
  const shared = { design, redraws, kid, drawn } as const;
  const paint = (r: Omit<RunRequest, "budget" | "signal">) => run("paint", r);
  const what = hero.what ?? "the hero, as the player drew it";
  const none = { why: "It didn't work out this time. Try again, or use it just as you drew it." };
  if (studio.models) {
    const id = files.models && heroModelId(design, files.models);
    if (!id) return { why: NO_HERO };
    const model = asParts(files.models![id]!);
    const source = await sculptSubject({ id, name: "the hero", what }, model, {
      ...shared,
      studio: studio.models,
      sheet: studio.sheet,
      run: paint,
    });
    const made = source && (await studio.models.make(model, id, source));
    return made && made.model ? keep(sculptedModel(id, model, made)) : none;
  }
  const id = files.looks && heroLookIds(design, files.looks)[0];
  if (!id) return { why: NO_HERO };
  const old = files.looks![id]!;
  const source = await drawSubject({ id, name: "the hero", what }, old, {
    ...shared,
    studio,
    ground: studio.sheet.paper,
    run: paint,
  });
  const made = source && (await studio.paintLook(old, id, source));
  return made && made.png && !made.error ? keep(paintedLook(id, old, made, studio.sheet)) : none;
}
