/** The families the AI service can make, by name (session 14). */
import { adventureFamily } from "./adventure.ts";
import { custom2d, custom3d } from "./custom.ts";
import { type Design, dimensionOf } from "../design.ts";
import { platformer } from "./platformer.ts";
import { horrorFamily } from "./horror.ts";
import { racing } from "./racing.ts";
import { shooterFamily } from "./shooter.ts";
import type { FamilyAdapter } from "./types.ts";

export const FAMILY_ADAPTERS: Readonly<Record<string, FamilyAdapter>> = {
  platformer,
  racing,
  adventure: adventureFamily,
  shooter: shooterFamily,
  horror: horrorFamily,
  custom: custom2d,
};

/** The adapter a design is built with (a game of its own has one for 2D and one for 3D). */
export function adapterFor(design: Design): FamilyAdapter | undefined {
  if (design.family === "custom") return dimensionOf(design) === "3d" ? custom3d : custom2d;
  return FAMILY_ADAPTERS[design.family];
}

/** Families with an adapter (what a design may pick). */
export const availableFamilies = (): string[] => Object.keys(FAMILY_ADAPTERS);

export type { FamilyAdapter } from "./types.ts";
