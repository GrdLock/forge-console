import type { AreaSpec } from "./dsl.ts";
import { HALL, THIMBLEWICK } from "./ch1.ts";
import { BURROW } from "./ch2.ts";
import { MILL_IN, MOSSMERE } from "./ch3.ts";
import { QUARRY } from "./ch4.ts";
import { SALTREED } from "./ch5.ts";
import { KELPGLASS } from "./ch6.ts";
import { HIGHWHISTLE } from "./ch7.ts";
import { EDGE } from "./ch8.ts";
import { MARGIN } from "./margin.ts";

export const AREAS: AreaSpec[] = [
  THIMBLEWICK,
  HALL,
  BURROW,
  MOSSMERE,
  MILL_IN,
  QUARRY,
  SALTREED,
  KELPGLASS,
  HIGHWHISTLE,
  EDGE,
  MARGIN,
];
/** The chapters' areas in play order. */
export const CHAPTERS = [
  "thimblewick",
  "burrow",
  "mossmere",
  "quarry",
  "saltreed",
  "kelpglass",
  "highwhistle",
  "edge",
];
/** The bonus area: it opens with every lost corner. */
export const BONUS: string | null = "margin";
