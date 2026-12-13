import type { AreaSpec } from "./dsl.ts";
import { HALL, THIMBLEWICK } from "./ch1.ts";
import { BURROW } from "./ch2.ts";
import { MILL_IN, MOSSMERE } from "./ch3.ts";
import { QUARRY } from "./ch4.ts";

export const AREAS: AreaSpec[] = [THIMBLEWICK, HALL, BURROW, MOSSMERE, MILL_IN, QUARRY];
/** The chapters' areas in play order. */
export const CHAPTERS = ["thimblewick", "burrow", "mossmere", "quarry"];
export const BONUS: string | null = null;
