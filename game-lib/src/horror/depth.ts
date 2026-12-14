/**
 * How much a night has in it, for the depth report: its rooms, tasks, threats, things to read
 * and use, puzzles, scares, the Last Hour's visits, and what the run so far met. A night below
 * its challenge band is `flat`, which blocks a built-in game.
 */
import type { LevelDepth } from "../bot/interface.ts";
import type { Building } from "./building.ts";
import type { NightData, ThreatsFile } from "./data.ts";
import type { NightSim } from "./night.ts";

/** The least a night of each challenge has (1 to 5). */
export const NIGHT_BANDS = [
  { rooms: 4, tasks: 2, threats: 1, notes: 2, visits: 3 },
  { rooms: 6, tasks: 3, threats: 1, notes: 3, visits: 5 },
  { rooms: 8, tasks: 3, threats: 2, notes: 3, visits: 7 },
  { rooms: 9, tasks: 4, threats: 2, notes: 4, visits: 9 },
  { rooms: 10, tasks: 4, threats: 3, notes: 4, visits: 11 },
] as const;

export function nightDepth(
  b: Building,
  n: NightData,
  threats: ThreatsFile,
  sim: NightSim | null,
): LevelDepth {
  const zones = new Set<string>();
  for (const it of n.interact) {
    const z = b.zoneAt(it.at[2] ?? 0, Math.floor(it.at[0]), Math.floor(it.at[1]));
    if (z) zones.add(z.id);
  }
  const notes = n.interact.filter(
    (i) => i.kind === "note" || i.kind === "card" || i.kind === "recording",
  ).length;
  const hides = n.interact.filter((i) => i.kind === "hide").length;
  const visits = n.lastHour?.plan.length ?? 0;
  const kinds = new Set(n.threats.map((t) => t.id));
  const traits = new Set<string>();
  for (const id of kinds)
    for (const [k, v] of Object.entries(threats[id]?.traits ?? {})) if (v) traits.add(k);
  const band = NIGHT_BANDS[n.challenge - 1]!;
  const problems: string[] = [];
  if (zones.size < band.rooms)
    problems.push(`uses ${zones.size} rooms, a challenge ${n.challenge} night needs ${band.rooms}`);
  if (n.tasks.length < band.tasks)
    problems.push(`has ${n.tasks.length} tasks, needs ${band.tasks}`);
  if (kinds.size < band.threats) problems.push(`has ${kinds.size} threats, needs ${band.threats}`);
  if (notes < band.notes) problems.push(`has ${notes} things to read, needs ${band.notes}`);
  if (n.lastHour && visits < band.visits)
    problems.push(`the Last Hour has ${visits} visits, needs ${band.visits}`);
  if (!hides && kinds.size) problems.push("has threats but nowhere to hide");
  return {
    measures: {
      challenge: n.challenge,
      signature: n.signature,
      rooms: zones.size,
      tasks: n.tasks.length,
      threats: [...kinds],
      traits: [...traits],
      notes,
      hides,
      puzzles: n.puzzles.length,
      scares: n.scares.length,
      visits,
      lastHourSeconds: n.lastHour?.seconds ?? 0,
      catches: sim?.stats.catches ?? 0,
      repelled: sim?.stats.repelled ?? 0,
      chases: sim?.stats.chases ?? 0,
      bangs: sim?.stats.bangs ?? 0,
      hidden: sim?.stats.hides ?? 0,
      torchSeconds: Math.round(sim?.stats.torchSecs ?? 0),
    },
    problems,
  };
}
