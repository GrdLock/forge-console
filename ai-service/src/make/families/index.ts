/** The families the AI service can make, by name (session 14). */
import { adventureFamily } from "./adventure.ts";
import { platformer } from "./platformer.ts";
import { racing } from "./racing.ts";
import type { FamilyAdapter } from "./types.ts";

export const FAMILY_ADAPTERS: Readonly<Record<string, FamilyAdapter>> = {
  platformer,
  racing,
  adventure: adventureFamily,
};

/** Families with an adapter (what a design may pick). */
export const availableFamilies = (): string[] => Object.keys(FAMILY_ADAPTERS);

export type { FamilyAdapter } from "./types.ts";
