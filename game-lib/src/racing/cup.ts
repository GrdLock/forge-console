/** Cups: a few races in a row scored by points, with a rival in the last one. */
import type { CupsFile } from "./data.ts";

export interface CupRun {
  readonly cup: string;
  readonly klass: number;
  readonly itemsOn: boolean;
  /** Index of the race now being driven. */
  raceIndex: number;
  /** Points by racer id. */
  readonly points: Record<string, number>;
  /** The human's place in each finished race. */
  readonly places: number[];
  /** The ids that race, in grid order (the human first), fixed for the whole cup. */
  readonly field: string[];
  /** Acorns collected during the cup. */
  acorns: number;
}

export const pointsFor = (table: readonly number[], place: number): number => table[place - 1] ?? 0;

export function newCupRun(
  cups: CupsFile,
  cup: string,
  klass: number,
  itemsOn: boolean,
  field: readonly string[],
): CupRun {
  const points: Record<string, number> = {};
  for (const id of field) points[id] = 0;
  return { cup, klass, itemsOn, raceIndex: 0, points, places: [], field: [...field], acorns: 0 };
}

/** Adds one race's finish order (ids, best first) to the cup. */
export function addRace(
  run: CupRun,
  cups: CupsFile,
  order: readonly string[],
  humanPlace: number,
): void {
  order.forEach((id, i) => {
    run.points[id] = (run.points[id] ?? 0) + pointsFor(cups.points, i + 1);
  });
  run.places.push(humanPlace);
  run.raceIndex++;
}

/** The cup table, best first: by points, then by the better last race. */
export function cupStandings(run: CupRun, lastOrder: readonly string[]): string[] {
  return [...run.field].sort((a, b) => {
    const d = (run.points[b] ?? 0) - (run.points[a] ?? 0);
    if (d !== 0) return d;
    return lastOrder.indexOf(a) - lastOrder.indexOf(b);
  });
}

/** 1 gold, 2 silver, 3 bronze, 4 finished, by the human's cup place. */
export const medalFor = (place: number): number => Math.min(4, Math.max(1, place));
