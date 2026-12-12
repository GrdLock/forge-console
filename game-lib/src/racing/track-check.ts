/**
 * Static checks of a track, run when the game is built and by the bot. Each problem is a short
 * sentence; none means the track is sound enough to race on.
 */
import type { TrackData } from "./data.ts";
import { DEFAULT_TUNING } from "./vehicle.ts";
import { FLAG, type Road, type Track, buildTrack } from "./track.ts";
import { dist } from "./vec3.ts";

export const TRACK_LIMITS = {
  minLength: 450,
  maxLength: 2200,
  minWidth: 8,
  maxGrade: 0.27,
  maxBankDeg: 32,
  /** A road may cross another only when this many metres above it. */
  deckGap: 6,
} as const;

export interface TrackReport {
  readonly problems: string[];
  readonly length: number;
  readonly maxGrade: number;
  readonly maxBank: number;
  readonly climb: number;
  readonly sharpest: number;
}

function roadStats(road: Road): { grade: number; bank: number; climb: number; sharp: number } {
  // the frame eases back to level over 12 m after a sticky stretch: no banking limit there
  const nearSticky = new Array<boolean>(road.n).fill(false);
  const reach = Math.ceil(14 / road.h);
  for (let i = 0; i < road.n; i++) {
    if ((road.flags[i]! & FLAG.sticky) === 0) continue;
    for (let d = -reach; d <= reach; d++) {
      const j = road.closed ? (((i + d) % road.n) + road.n) % road.n : i + d;
      if (j >= 0 && j < road.n) nearSticky[j] = true;
    }
  }
  let grade = 0;
  let bank = 0;
  let climb = 0;
  let sharp = 0;
  for (let i = 0; i < road.n; i++) {
    const sticky = nearSticky[i]!;
    if (!sticky) grade = Math.max(grade, Math.abs(road.fwd[i]![1]));
    if (!sticky)
      bank = Math.max(bank, (Math.acos(Math.min(1, Math.max(-1, road.up[i]![1]))) * 180) / Math.PI);
    sharp = Math.max(sharp, Math.abs(road.curv[i]!));
    const j = (i + 1) % road.n;
    if (road.closed || j > i) climb += Math.max(0, road.pos[j]![1] - road.pos[i]![1]);
  }
  return { grade, bank, climb, sharp };
}

export function checkTrack(data: TrackData, built?: Track): TrackReport {
  const problems: string[] = [];
  const track = built ?? buildTrack(data);
  const main = track.main;
  if (main.length < TRACK_LIMITS.minLength)
    problems.push(`track is ${main.length.toFixed(0)} m long (at least ${TRACK_LIMITS.minLength})`);
  if (main.length > TRACK_LIMITS.maxLength)
    problems.push(`track is ${main.length.toFixed(0)} m long (at most ${TRACK_LIMITS.maxLength})`);
  let maxGrade = 0;
  let maxBank = 0;
  let climb = 0;
  let sharpest = 0;
  for (const road of track.roads) {
    const st = roadStats(road);
    maxGrade = Math.max(maxGrade, st.grade);
    maxBank = Math.max(maxBank, st.bank);
    if (road === main) climb = st.climb;
    sharpest = Math.max(sharpest, st.sharp);
    const minW = Math.min(...road.width);
    if (minW < TRACK_LIMITS.minWidth)
      problems.push(
        `road ${road.id} is ${minW.toFixed(1)} m wide somewhere (at least ${TRACK_LIMITS.minWidth})`,
      );
    if (st.grade > TRACK_LIMITS.maxGrade)
      problems.push(
        `road ${road.id} climbs ${(st.grade * 100).toFixed(0)}% somewhere (at most ${TRACK_LIMITS.maxGrade * 100})`,
      );
    if (st.bank > TRACK_LIMITS.maxBankDeg)
      problems.push(
        `road ${road.id} banks ${st.bank.toFixed(0)}° outside a loop (at most ${TRACK_LIMITS.maxBankDeg})`,
      );
  }

  // roads crossing at the same height
  const near = (a: Road, b: Road, sameRoad: boolean): void => {
    const stride = 3;
    for (let i = 0; i < a.n; i += stride) {
      for (let j = sameRoad ? i + stride : 0; j < b.n; j += stride) {
        const pa = a.pos[i]!;
        const pb = b.pos[j]!;
        const dh = Math.hypot(pa[0] - pb[0], pa[2] - pb[2]);
        if (dh > (a.width[i]! + b.width[j]!) / 2 + 1) continue;
        if (Math.abs(pa[1] - pb[1]) >= TRACK_LIMITS.deckGap) continue;
        if ((a.flags[i]! & FLAG.gap) !== 0 || (b.flags[j]! & FLAG.gap) !== 0) continue;
        let ds = Math.abs(i * a.h - j * b.h);
        if (sameRoad && a.closed) ds = Math.min(ds, a.length - ds);
        if (sameRoad && ds < Math.max(a.width[i]!, 14) * 2.2) continue;
        if (!sameRoad) {
          // a branch starts and ends on the main road
          const br = track.branches.find((x) => x.road === a || x.road === b);
          if (br) {
            const m = a === main ? i * a.h : j * b.h;
            const own = br.data;
            const m0 = own.from - 40;
            const m1 = own.to + 40;
            if (m >= m0 && m <= m1) continue;
          }
        }
        problems.push(
          `roads ${a.id} and ${b.id} cross at the same height near ${(a === main ? i * a.h : j * b.h).toFixed(0)} m (a deck needs ${TRACK_LIMITS.deckGap} m)`,
        );
        return;
      }
    }
  };
  near(main, main, true);
  for (const b of track.branches) {
    near(main, b.road, false);
    near(b.road, b.road, true);
  }

  // branches
  const spans = track.branches.map((b) => b.data);
  for (const b of spans) {
    if (b.from >= b.to) problems.push(`branch ${b.id} ends before it starts`);
    if (b.to > main.length - 1) problems.push(`branch ${b.id} ends past the start line`);
    if (b.to - b.from < 40) problems.push(`branch ${b.id} is under 40 m of road`);
  }
  for (let i = 0; i < spans.length; i++)
    for (let j = i + 1; j < spans.length; j++) {
      const a = spans[i]!;
      const c = spans[j]!;
      if (a.from < c.to + 30 && c.from < a.to + 30)
        problems.push(`branches ${a.id} and ${c.id} overlap`);
    }
  const ids = new Set(["main", ...spans.map((b) => b.id)]);
  for (const p of data.parts)
    if (!ids.has(p.road)) problems.push(`a part is on road ${p.road}, which does not exist`);
  for (const h of data.hazards)
    if (!ids.has(h.road)) problems.push(`a hazard is on road ${h.road}, which does not exist`);
  for (const ch of data.changes) {
    for (const id of [ch.open, ch.close])
      if (id && !spans.some((b) => b.id === id))
        problems.push(`lap ${ch.lap} changes branch ${id}, which does not exist`);
  }
  for (const p of data.parts) {
    if ("s" in p && p.s > main.length) problems.push(`a ${p.kind} is past the end of the road`);
  }

  // gaps need a ramp ahead that carries a slow kart over
  const g = DEFAULT_TUNING.gravity;
  const slow = DEFAULT_TUNING.topSpeed * 0.85 * 0.8;
  for (const road of track.roads) {
    let i = 0;
    while (i < road.n) {
      if ((road.flags[i]! & FLAG.gap) === 0) {
        i++;
        continue;
      }
      let j = i;
      while (j < road.n && (road.flags[j]! & FLAG.gap) !== 0) j++;
      const from = i * road.h;
      const to = j * road.h;
      const drawbridge = data.hazards.some(
        (h) => h.kind === "drawbridge" && h.s >= from - 1 && (h.to ?? 0) <= to + 1,
      );
      if (!drawbridge) {
        const roadId = road.id;
        const ramp = data.parts.find(
          (p) => p.kind === "ramp" && p.road === roadId && p.s < from && p.s > from - 70,
        );
        if (!ramp || ramp.kind !== "ramp")
          problems.push(`a gap at ${from.toFixed(0)} m on ${road.id} has no ramp before it`);
        else {
          const reach = slow * ((2 * ramp.lift) / g) * 0.85 - (from - ramp.s);
          if (reach < to - from + 3)
            problems.push(
              `the gap at ${from.toFixed(0)} m on ${road.id} is too wide (${(to - from).toFixed(0)} m) for the ramp's jump`,
            );
        }
      }
      i = j;
    }
  }

  // the start line should be clear
  const f0 = main.pos[0]!;
  const f1 = main.pos[Math.min(main.n - 1, Math.floor(40 / main.h))]!;
  if (dist(f0, f1) < 20) problems.push("the first 40 m of the road bend back on themselves");

  return { problems, length: main.length, maxGrade, maxBank, climb, sharpest };
}
