/**
 * How much a shooter stage has in it: what the pilot's run measured, held to the stage's
 * challenge band, its signature beats, its variety against the stage before, and (game-wide)
 * the curve. A shortfall is a `flat` finding: it blocks a built-in game and warns an AI one.
 */
import type { LevelDepth } from "../bot/interface.ts";
import type { Catalog } from "./parse.ts";
import type { StageLog } from "./stage.ts";
import type { Terrain } from "./terrain.ts";

export interface Band {
  readonly seconds: readonly [number, number];
  readonly waves: number;
  readonly enemyKinds: number;
  readonly patternKinds: number;
  readonly setpieces: number;
  readonly checkpoints: number;
  readonly rest: number;
  readonly peak: readonly [number, number];
  /** Hits at most on the pilot's run without the assist. */
  readonly hits: number;
}

/** Challenge 1 to 5. */
export const BANDS: readonly Band[] = [
  {
    seconds: [150, 260],
    waves: 14,
    enemyKinds: 4,
    patternKinds: 3,
    setpieces: 1,
    checkpoints: 2,
    rest: 2,
    peak: [25, 60],
    hits: 6,
  },
  {
    seconds: [170, 280],
    waves: 18,
    enemyKinds: 5,
    patternKinds: 4,
    setpieces: 1,
    checkpoints: 2,
    rest: 3,
    peak: [40, 90],
    hits: 7,
  },
  {
    seconds: [190, 300],
    waves: 22,
    enemyKinds: 6,
    patternKinds: 5,
    setpieces: 2,
    checkpoints: 2,
    rest: 4,
    peak: [60, 140],
    hits: 8,
  },
  {
    seconds: [200, 320],
    waves: 26,
    enemyKinds: 7,
    patternKinds: 6,
    setpieces: 2,
    checkpoints: 3,
    rest: 5,
    peak: [80, 200],
    hits: 9,
  },
  {
    seconds: [210, 340],
    waves: 30,
    enemyKinds: 8,
    patternKinds: 7,
    setpieces: 2,
    checkpoints: 3,
    rest: 6,
    peak: [100, 300],
    hits: 10,
  },
];
export const bandFor = (challenge: number): Band => BANDS[Math.max(1, Math.min(5, challenge)) - 1]!;

/** The whole game's pilot time with the assist, seconds (18 to 32 minutes). */
export const GAME_SECONDS = { min: 18 * 60, max: 32 * 60 } as const;

export interface DepthInput {
  readonly cat: Catalog;
  readonly stageId: string;
  readonly log: StageLog;
  readonly terrain: Terrain;
  /** The stage was cleared on this run. */
  readonly done: boolean;
  /** Seconds the run took. */
  readonly seconds: number;
}

/** Enemy kinds a stage's data can send (waves, ground parts, riders, the boss's launches). */
export function stageEnemies(cat: Catalog, stageId: string): Set<string> {
  const st = cat.stages.get(stageId);
  const out = new Set<string>();
  if (!st) return out;
  for (const w of st.spec.waves) {
    out.add(w.enemy);
    if (w.leader) out.add(w.leader);
  }
  for (const p of st.parts) out.add(p.enemy);
  for (const m of st.spec.movers) for (const c of m.carries) out.add(c.enemy);
  const boss = cat.bosses[st.spec.boss];
  for (const ph of boss?.phases ?? []) for (const w of ph.launch) out.add(w.enemy);
  return out;
}

/** What a stage's data brings: motions, pattern kinds, hazards and terrain (for the curve). */
export function stageThings(cat: Catalog, stageId: string): Set<string> {
  const st = cat.stages.get(stageId);
  const out = new Set<string>();
  if (!st) return out;
  for (const w of st.spec.waves) out.add(`motion:${w.move.kind}`);
  for (const e of stageEnemies(cat, stageId))
    for (const f of cat.enemies[e]?.fire ?? []) {
      const p = cat.patterns[f];
      if (p) out.add(`pattern:${p.kind}`);
    }
  for (const h of st.spec.hazards) out.add(`hazard:${h.kind}`);
  for (const c of new Set(st.tiles)) out.add(`tile:${c}`);
  if (st.spec.movers.length) out.add("terrain:movers");
  for (const s of st.spec.setpieces) out.add(`setpiece:${s.kind}`);
  return out;
}

/** The look's family: its id up to the last dash, so `bee-red` and `bee-blue` are one. */
const family = (look: string) =>
  look.replace(/-(red|blue|green|gold|pink|purple|dark|light|ice|snow|night|[a-z]?\d+)$/, "");

/** Variety against the stage before (none for the first). */
export function varietyProblems(
  cat: Catalog,
  stageId: string,
  prevId: string | undefined,
): string[] {
  if (!prevId) return [];
  const a = cat.stages.get(stageId);
  const b = cat.stages.get(prevId);
  if (!a || !b) return [];
  const out: string[] = [];
  const mine = stageEnemies(cat, stageId);
  const theirs = stageEnemies(cat, prevId);
  const fresh = [...mine].filter((e) => !theirs.has(e));
  if (mine.size && fresh.length / mine.size < 0.4)
    out.push(`only ${fresh.length} of ${mine.size} enemy kinds are new against ${prevId}`);
  const looks = [...mine].map((e) => family(cat.enemies[e]?.look ?? e));
  const before = new Set([...theirs].map((e) => family(cat.enemies[e]?.look ?? e)));
  const same = looks.filter((l) => before.has(l)).length;
  if (looks.length && same / looks.length > 0.6)
    out.push(`its enemies are mostly ${prevId}'s looks in new colours (a recolour)`);
  for (const k of ["theme", "background", "music", "signature"] as const)
    if (a.spec[k] === b.spec[k]) out.push(`same ${k} as ${prevId} (${a.spec[k]})`);
  const hz = new Set(a.spec.hazards.map((h) => h.kind));
  const hzBefore = new Set(b.spec.hazards.map((h) => h.kind));
  if (hz.size && [...hz].every((k) => hzBefore.has(k)))
    out.push(`no hazard kind ${prevId} didn't have`);
  return out;
}

export function shooterDepth(input: DepthInput): LevelDepth {
  const { cat, stageId, log, terrain } = input;
  const st = cat.stages.get(stageId)!;
  const spec = st.spec;
  const band = bandFor(spec.challenge);
  const boss = cat.bosses[spec.boss];
  const beats = log.beats.map((b) => b.beat);
  // a remix finale uses its signature by asking for the earlier tricks: each one it gets counts
  const bossUsed =
    spec.signature === "remix"
      ? Object.values(log.bossUsed).filter((n) => n > 0).length
      : (log.bossUsed[spec.signature] ?? 0);
  const signatureUses = log.beats.length + (bossUsed > 0 ? 1 : 0);
  const rows = st.height;
  const measures: Record<string, number | string | boolean | readonly string[]> = {
    challenge: spec.challenge,
    signature: spec.signature,
    seconds: Math.round(input.seconds),
    waves: log.waves,
    formations: [...log.formations].sort(),
    enemyKinds: log.enemyKinds.size,
    patternKinds: [...log.patternKinds].sort(),
    motions: [...log.motions].sort(),
    beats,
    signatureUses,
    setpieces: spec.setpieces.map((s) => s.kind),
    checkpoints: spec.checkpoints.length,
    rest: log.calm,
    peak: log.peak,
    busiest: log.busiest,
    bossTime: Math.round(log.bossTime),
    bossUsed,
    forks: [...log.forks].sort(),
    hazards: [...new Set(spec.hazards.map((h) => h.kind))].sort(),
    movers: spec.movers.length,
    wallRows: terrain.wallRows(),
    hits: log.hits,
    livesLost: log.livesLost,
    bombs: log.bombs,
    rolls: log.rolls,
    won: input.done,
  };
  const problems: string[] = [];
  if (!input.done) return { measures, problems };
  const want = (have: number, need: number, what: string) => {
    if (have < need) problems.push(`${what}: ${have} (band ${spec.challenge} wants ${need})`);
  };
  if (input.seconds < band.seconds[0] || input.seconds > band.seconds[1])
    problems.push(
      `takes ${Math.round(input.seconds)} s (band ${spec.challenge} wants ${band.seconds[0]} to ${band.seconds[1]})`,
    );
  want(log.waves, band.waves, "waves");
  want(log.enemyKinds.size, band.enemyKinds, "enemy kinds");
  want(log.patternKinds.size, band.patternKinds, "pattern kinds");
  want(spec.setpieces.length, band.setpieces, "set pieces");
  want(spec.checkpoints.length, band.checkpoints, "checkpoints");
  want(log.calm, band.rest, "calm stretches");
  if (log.peak < band.peak[0] || log.peak > band.peak[1])
    problems.push(
      `peak ${log.peak} bullets (band ${spec.challenge} wants ${band.peak[0]} to ${band.peak[1]})`,
    );
  if (log.formations.size < Math.min(4, spec.challenge + 1))
    problems.push(
      `only ${log.formations.size} formation kinds (band ${spec.challenge} wants ${Math.min(4, spec.challenge + 1)})`,
    );
  // the beats, in order: teach (safe), danger (with bullets), mix, then the boss's test
  const first = (b: string) => log.beats.find((x) => x.beat === b);
  const teach = first("teach");
  const danger = first("danger");
  const mix = first("mix");
  if (!teach) problems.push("no teach beat");
  else if (teach.bullets > 0)
    problems.push(`the teach beat has ${teach.bullets} enemy bullets on screen (it must be safe)`);
  if (!danger) problems.push("no danger beat");
  else if (teach && danger.t < teach.t)
    problems.push("the danger beat comes before the teach beat");
  if (!mix) problems.push("no mix beat");
  else if (danger && mix.t < danger.t) problems.push("the mix beat comes before the danger beat");
  if (boss && boss.tests !== spec.signature)
    problems.push(`the boss tests ${boss.tests}, not the signature ${spec.signature}`);
  if (bossUsed === 0 && spec.signature !== "remix")
    problems.push(`the pilot never used the signature (${spec.signature}) against the boss`);
  if (signatureUses < 4)
    problems.push(`the signature is used ${signatureUses} times (wants at least 4)`);
  for (const s of spec.setpieces) {
    // rows count down from the bottom: the share flown when the set piece begins
    const flown = 1 - s.row / rows;
    if (flown < 0.2 || flown > 0.85)
      problems.push(
        `set piece ${s.kind} at ${Math.round(flown * 100)}% of the stage (wants 20% to 85%)`,
      );
  }
  const idx = cat.world.stages.indexOf(stageId);
  problems.push(...varietyProblems(cat, stageId, idx > 0 ? cat.world.stages[idx - 1] : undefined));
  return { measures, problems };
}

/** One stage as the curve sees it. */
export interface CurveStage {
  readonly id: string;
  readonly challenge: number;
  readonly peak: number;
  readonly seconds: number;
}

/** The game-wide curve: challenge never drops, each stage brings something new, the peak broadly rises, the finale remixes, the time fits. */
export function shooterCurve(
  cat: Catalog,
  stages: readonly CurveStage[],
  gameSeconds: number | null,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let last = 0;
  let lastPeak = 0;
  for (const s of stages) {
    if (s.challenge < last) out.push(`${s.id}: challenge ${s.challenge} drops after ${last}`);
    last = Math.max(last, s.challenge);
    const things = stageThings(cat, s.id);
    const fresh = [...things].filter((t) => !t.startsWith("tile:") && !seen.has(t));
    if (seen.size && !fresh.length)
      out.push(`${s.id}: brings nothing new (no new motion, pattern, hazard or terrain)`);
    for (const t of things) seen.add(t);
    if (lastPeak && s.peak < lastPeak * 0.7)
      out.push(`${s.id}: peak ${s.peak} bullets is under 70% of the stage before (${lastPeak})`);
    lastPeak = s.peak;
  }
  const finale = stages[stages.length - 1];
  if (finale && stages.length > 4) {
    const st = cat.stages.get(finale.id);
    const boss = st ? cat.bosses[st.spec.boss] : undefined;
    const earlier = new Set(stages.slice(0, -1).map((s) => cat.stages.get(s.id)?.spec.signature));
    const named = new Set(
      (boss?.phases ?? []).map((p) => p.tests).filter((t) => t && earlier.has(t)),
    );
    if (named.size < 4)
      out.push(
        `${finale.id}: the finale asks for ${named.size} earlier signatures (wants at least 4)`,
      );
  }
  if (gameSeconds !== null && (gameSeconds < GAME_SECONDS.min || gameSeconds > GAME_SECONDS.max))
    out.push(
      `the whole game takes the pilot ${Math.round(gameSeconds)} s (wants ${GAME_SECONDS.min} to ${GAME_SECONDS.max})`,
    );
  return out;
}
