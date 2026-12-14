/**
 * The depth report for a track: what is in it (length, bends, climb, jumps, surfaces, routes,
 * hazards …) and what the bot's lap showed (boosts hit, drifts, landings). A track below what
 * its `challenge` (1 to 5) claims is `flat`: that blocks a built-in game and warns for others.
 */
import type { TrackData } from "./data.ts";
import { FLAG, type Track } from "./track.ts";

export interface RunCounts {
  pads: number;
  driftBoosts: number;
  landings: number;
  hazardHits: number;
  spins: number;
  branchesDriven: string[];
  surfacesDriven: string[];
}
export const emptyRun = (): RunCounts => ({
  pads: 0,
  driftBoosts: 0,
  landings: 0,
  hazardHits: 0,
  spins: 0,
  branchesDriven: [],
  surfacesDriven: [],
});

export interface TrackDepth {
  length: number;
  bends: number;
  tightBends: number;
  climb: number;
  jumps: number;
  boostPads: number;
  surfaces: number;
  branches: number;
  hazards: number;
  banked: number;
  loops: number;
  wind: number;
  lapChanges: number;
  features: number;
  challenge: number;
  signature: string;
  run: RunCounts;
}

export const TRACK_BANDS: Readonly<
  Record<number, { length: number; bends: number; features: number }>
> = {
  1: { length: 450, bends: 3, features: 1 },
  2: { length: 600, bends: 5, features: 2 },
  3: { length: 800, bends: 7, features: 3 },
  4: { length: 900, bends: 8, features: 4 },
  5: { length: 1000, bends: 10, features: 5 },
};

export function trackDepth(
  data: TrackData,
  track: Track,
  run: RunCounts,
  climb: number,
): TrackDepth {
  const main = track.main;
  // a bend is a stretch of road that turns tighter than 1/100 m, counted once
  let bends = 0;
  let tight = 0;
  let inBend = false;
  let inTight = false;
  for (let i = 0; i < main.n; i++) {
    const k = Math.abs(main.curv[i]!);
    if (k > 0.01 && !inBend) {
      bends++;
      inBend = true;
    } else if (k < 0.006) inBend = false;
    if (k > 0.03 && !inTight) {
      tight++;
      inTight = true;
    } else if (k < 0.02) inTight = false;
  }
  const surfaces = new Set<number>();
  for (const r of track.roads) for (const s of r.surf) surfaces.add(s);
  let banked = 0;
  for (let i = 0; i < main.n; i++) {
    const a = (Math.acos(Math.min(1, Math.max(-1, main.up[i]![1]))) * 180) / Math.PI;
    if ((main.flags[i]! & FLAG.sticky) === 0 && a > 12) banked++;
  }
  let loops = 0;
  let prev = false;
  for (let i = 0; i < main.n; i++) {
    const st = (main.flags[i]! & FLAG.sticky) !== 0 && main.up[i]![1] < 0.3;
    if (st && !prev) loops++;
    prev = st;
  }
  const ramps = data.parts.filter((p) => p.kind === "ramp").length;
  const jumps = ramps + (ramps === 0 && run.landings > 0 ? 1 : 0);
  const hazards = data.hazards.length;
  const wind = data.wind.length;
  const boostPads = data.parts.filter((p) => p.kind === "boost").length;
  const lapChanges = data.changes.length;
  const features = [
    boostPads >= 2,
    jumps >= 1,
    surfaces.size >= 2,
    track.branches.length >= 1,
    hazards >= 1,
    banked >= 20,
    loops >= 1,
    wind >= 1,
    lapChanges >= 1,
    tight >= 3,
    climb >= 10,
  ].filter(Boolean).length;
  return {
    length: Math.round(main.length),
    bends,
    tightBends: tight,
    climb: Math.round(climb),
    jumps,
    boostPads,
    surfaces: surfaces.size,
    branches: track.branches.length,
    hazards,
    banked,
    loops,
    wind,
    lapChanges,
    features,
    challenge: data.challenge,
    signature: data.signature,
    run,
  };
}

/** What falls short of the track's claimed challenge. */
export function depthProblems(d: TrackDepth): string[] {
  const out: string[] = [];
  const band = TRACK_BANDS[d.challenge] ?? TRACK_BANDS[1]!;
  if (d.length < band.length)
    out.push(`challenge ${d.challenge} needs a track of ${band.length} m, this is ${d.length} m`);
  if (d.bends < band.bends)
    out.push(`challenge ${d.challenge} needs ${band.bends} bends, this has ${d.bends}`);
  if (d.features < band.features)
    out.push(
      `challenge ${d.challenge} needs ${band.features} track features (pads, jumps, surfaces, routes, hazards, banking, loops, wind, tight bends, climbs), this has ${d.features}`,
    );
  switch (d.signature) {
    case "boost-pads":
      if (d.boostPads < 3) out.push(`signature boost-pads needs 3 pads, has ${d.boostPads}`);
      else if (d.run.pads < 2) out.push("the bot's lap hit fewer than 2 boost pads");
      break;
    case "drifting":
      if (d.tightBends < 3) out.push(`signature drifting needs 3 tight bends, has ${d.tightBends}`);
      break;
    case "jumps":
      if (d.jumps < 1) out.push("signature jumps needs a ramp or a crest");
      break;
    case "surfaces":
      if (d.surfaces < 3) out.push(`signature surfaces needs 3 surfaces, has ${d.surfaces}`);
      break;
    case "splits":
    case "shortcuts":
      if (d.branches < 1) out.push(`signature ${d.signature} needs a branch road`);
      break;
    case "wind":
      if (d.wind < 1) out.push("signature wind needs a windy stretch");
      break;
    case "ice":
      if (d.surfaces < 2) out.push("signature ice needs an icy surface");
      break;
    case "timed-hazards":
      if (d.hazards < 2) out.push(`signature timed-hazards needs 2 hazards, has ${d.hazards}`);
      break;
    case "loops":
      if (d.loops < 1) out.push("signature loops needs a loop");
      break;
    default:
      break;
  }
  return out;
}
