import type { AreaSpec } from "./dsl.ts";
import { HALL, THIMBLEWICK } from "./ch1.ts";
import { BURROW } from "./ch2.ts";

export const AREAS: AreaSpec[] = [THIMBLEWICK, HALL, BURROW];
/** The chapters' areas in play order. */
export const CHAPTERS = ["thimblewick", "burrow"];
export const BONUS: string | null = null;
