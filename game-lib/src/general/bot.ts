/**
 * The general playtest (session 14b): what the bot checks on a game of its own. A family game
 * has a depth report written for its kind; a general game can be anything, so the bot leans on
 * what every game must do instead: not crash, draw only what it may, run fast, run the same
 * twice, notice the player's buttons, never get stuck, be winnable (or scoreable), and report
 * the facts the design asked for. Each finding says whether it blocks.
 */
import { BUTTONS, type Button, NO_BUTTONS, type PadState } from "../core/input.ts";
import type { GameInstance } from "../core/runtime.ts";
import type { FrameScene } from "../scene/protocol.ts";
import type { FrameScene3D, LevelScene3D } from "../scene/protocol3d.ts";
import { ViewWatch } from "./clear-view.ts";
import type { GeneralUnderTest, Goal } from "./runtime.ts";

export const GENERAL_FINDINGS = [
  "crash",
  "scene",
  "slow",
  "nondeterministic",
  "no-input",
  "control-unused",
  "softlock",
  "unwinnable",
  "no-score",
  "unsafe-start",
  "cant-lose",
  "missing-fact",
  "short",
  "curve",
  "text",
  "camera",
] as const;
export type GeneralFindingKind = (typeof GENERAL_FINDINGS)[number];

export interface GeneralFinding {
  readonly kind: GeneralFindingKind;
  readonly detail: string;
  /** A blocking finding stops the game being accepted; the rest go to the fix round as notes. */
  readonly blocks: boolean;
}

export interface GeneralLevelReport {
  readonly level: string;
  readonly goal: Goal;
  /** The pilot finished it with the assist (or, for a score level, beat doing nothing). */
  readonly won: boolean;
  readonly seconds: number;
  readonly score: number;
  readonly findings: readonly GeneralFinding[];
  /** The same pilot without the assist: how hard it is. */
  readonly unassisted: {
    readonly won: boolean;
    readonly lost: boolean;
    readonly hurt: number;
    readonly seconds: number;
    readonly score: number;
  };
  readonly facts: Readonly<Record<string, number | string | boolean>>;
  /** Milliseconds a step (with its drawing) took on this machine: the 95th percentile and the worst. */
  readonly stepMs: { readonly p95: number; readonly max: number };
}

export interface GeneralPlaytestOptions {
  readonly levels?: readonly string[];
  readonly seed?: number;
  /** The pilot's time limit per level, in game seconds. */
  readonly maxSeconds?: number;
  /** Checks a scene as the page would; returns its faults. */
  readonly faultsOf: (scene: unknown, level: boolean) => readonly string[];
  /** What is wrong with where a frame's words are (`textProblems`). */
  readonly textOf?: (scene: FrameScene | FrameScene3D) => readonly string[];
  /** A clock in milliseconds (the host's `performance.now`); without one, speed is not measured. */
  readonly now?: () => number;
  /** Facts the design expects the game to report. */
  readonly expectFacts?: readonly string[];
  /** Slow-step limits in ms (defaults for a PC: 50 for any step, 2 for the 95th percentile). */
  readonly slowMax?: number;
  readonly slowP95?: number;
}

export interface GeneralPlaytestReport {
  readonly levels: readonly string[];
  readonly reports: readonly GeneralLevelReport[];
  /** Findings about the game as a whole (the curve). */
  readonly findings: readonly GeneralFinding[];
  readonly error?: string;
}

/** How long a player does nothing before the bot gives up on the level beating them. */
const IDLE_SECONDS = 150;

/** A level the bot wins faster than this is over before a player has got going. */
const SHORT_SECONDS = 15;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const padOf = (buttons: readonly Button[]): PadState => {
  const p: Record<string, boolean> = { ...NO_BUTTONS };
  for (const b of buttons) p[b] = true;
  return p as unknown as PadState;
};
const bitsOf = (p: PadState): number => {
  let n = 0;
  BUTTONS.forEach((b, i) => {
    if (p[b]) n |= 1 << i;
  });
  return n;
};
const padFromBits = (n: number): PadState => padOf(BUTTONS.filter((_, i) => (n & (1 << i)) !== 0));

/** A scene with its tick taken out, to compare two moments. */
const sceneKey = (scene: unknown): string => {
  if (typeof scene !== "object" || scene === null) return "";
  const { tick: _tick, ...rest } = scene as Record<string, unknown>;
  void _tick;
  return JSON.stringify(rest);
};

const percentile = (values: number[], p: number): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
};

/** The part of a 2D frame's sprites that solid screen panels hide, or null with none to see. */
export function coveredPart(scene: unknown): number | null {
  const frame = scene as Partial<FrameScene>;
  const cam = frame.camera;
  if (!cam || !Array.isArray(frame.sprites) || typeof cam.zoom !== "number") return null;
  const solid = (frame.panels ?? []).filter((p) => p.space === "screen" && (p.alpha ?? 1) >= 0.9);
  let seen = 0;
  let hidden = 0;
  for (const s of frame.sprites) {
    if (s.screen) continue;
    // the look's middle is about half a tile over its feet
    const x = (s.x - cam.x) * 40 * cam.zoom;
    const y = (s.y - 0.5 - cam.y) * 40 * cam.zoom;
    if (x < 0 || x > 1280 || y < 0 || y > 720) continue;
    seen++;
    if (solid.some((p) => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h)) hidden++;
  }
  return seen ? hidden / seen : null;
}

export function isGeneralUnderTest(t: unknown): t is GeneralUnderTest {
  return (
    typeof t === "object" && t !== null && typeof (t as GeneralUnderTest).snapshot === "function"
  );
}

/** Plays every level of a general game and reports what a player would hit. */
export function playtestGeneral(
  instance: GameInstance,
  options: GeneralPlaytestOptions,
): GeneralPlaytestReport {
  const t = instance.test;
  if (!isGeneralUnderTest(t))
    return { levels: [], reports: [], findings: [], error: "not a general game" };
  let levels: string[];
  try {
    levels = t.levels();
  } catch (e) {
    return {
      levels: [],
      reports: [],
      findings: [],
      error: `the game did not start: ${message(e)}`,
    };
  }
  const wanted = options.levels ? levels.filter((l) => options.levels!.includes(l)) : levels;
  const reports = wanted.map((level) => playOneGeneral(instance, t, level, options));
  const findings: GeneralFinding[] = [];
  // the curve: a later level shouldn't be plainly easier than the first (a warning)
  const timed = reports.filter(
    (r) => r.unassisted.won && (r.goal === "win" || r.goal === "versus"),
  );
  if (timed.length >= 3) {
    const first = timed[0]!;
    const last = timed[timed.length - 1]!;
    if (
      last.unassisted.seconds < first.unassisted.seconds * 0.6 &&
      last.unassisted.hurt <= first.unassisted.hurt
    )
      findings.push({
        kind: "curve",
        detail: `the last level (${last.level}) is quicker and kinder than the first (${first.level})`,
        blocks: false,
      });
  }
  return { levels, reports, findings };
}

function playOneGeneral(
  instance: GameInstance,
  t: GeneralUnderTest,
  level: string,
  o: GeneralPlaytestOptions,
): GeneralLevelReport {
  const seed = o.seed ?? 1;
  const maxSeconds = o.maxSeconds ?? 240;
  const findings: GeneralFinding[] = [];
  const add = (kind: GeneralFindingKind, detail: string, blocks: boolean) => {
    if (findings.some((f) => f.kind === kind && f.detail === detail)) return;
    if (findings.filter((f) => f.kind === kind).length >= 6) return;
    findings.push({ kind, detail, blocks });
  };
  const sceneFaults = (scene: unknown, isLevel: boolean) => {
    for (const f of o.faultsOf(scene, isLevel)) add("scene", f, true);
  };
  const drawProblems = () => {
    for (const p of t.drawProblems()) add("scene", p, true);
  };
  let goal: Goal = "win";
  let facts: Record<string, number | string | boolean>;
  const empty = (): GeneralLevelReport => ({
    level,
    goal,
    won: false,
    seconds: 0,
    score: 0,
    findings,
    unassisted: { won: false, lost: false, hurt: 0, seconds: 0, score: 0 },
    facts: {},
    stepMs: { p95: 0, max: 0 },
  });

  // 1. the level's own scene and the first frame, as the page gets them
  try {
    t.start(level, { seed, assist: { invulnerable: true } });
    goal = t.goal();
    for (const scene of instance.step(NO_BUTTONS).scenes)
      sceneFaults(scene, scene.type === "level" || scene.type === "level3d");
    drawProblems();
  } catch (e) {
    add("crash", message(e), true);
    return empty();
  }

  // 2. the pilot with the assist: the route, the speed, being stuck, and the inputs for replays
  const inputs: number[] = [];
  const times: number[] = [];
  let won = false;
  let seconds = 0;
  let score = 0;
  const frames = Math.ceil(maxSeconds * 60);
  try {
    t.start(level, { seed, assist: { invulnerable: true } });
    let best = 0;
    let bestAt = 0;
    let lastHash = t.hash();
    let sameFor = 0;
    let looked = 0;
    let covered = 0;
    const words = new Map<string, number>();
    const level3d = t.levelScene() as LevelScene3D;
    const watch = level3d.type === "level3d" ? new ViewWatch(level3d.blocks ?? [], 10) : null;
    for (let i = 0; i < frames; i++) {
      const pad = t.pilot();
      inputs.push(bitsOf(pad));
      const before = o.now?.() ?? 0;
      t.step(pad);
      const scene = t.scene();
      if (o.now && i >= 10) times.push(o.now() - before);
      if (i % 30 === 0) {
        sceneFaults(scene, false);
        for (const p of o.textOf?.(scene as FrameScene | FrameScene3D) ?? [])
          words.set(p, (words.get(p) ?? 0) + 1);
        const part = coveredPart(scene);
        if (part !== null) {
          looked++;
          if (part > 0.5) covered++;
        }
      }
      if (watch && i % 10 === 0) watch.look(scene as FrameScene3D);
      const st = t.status();
      seconds = (i + 1) / 60;
      score = t.score();
      if (st.outcome === "won") {
        won = true;
        break;
      }
      if (st.outcome === "lost") break;
      if (i % 60 === 59) {
        const h = t.hash();
        sameFor = h === lastHash ? sameFor + 1 : 0;
        lastHash = h;
        if (sameFor >= 10) {
          add("softlock", `nothing changed for 10s at ${Math.round(seconds)}s${where(t)}`, true);
          break;
        }
      }
      if (st.progress > best + 0.005) {
        best = st.progress;
        bestAt = seconds;
      } else if (goal !== "score" && seconds - bestAt > 40) {
        add("softlock", `no progress for 40s at ${Math.round(best * 100)}%${where(t)}`, true);
        break;
      }
    }
    drawProblems();
    // words that pass over each other for a moment are life; ones that stay are a mistake
    const looks = Math.ceil(inputs.length / 30);
    for (const [p, n] of [...words].sort((a, b) => b[1] - a[1]))
      if (n >= 2) add("text", p, n > looks * 0.2);
    for (const p of watch?.problems() ?? []) add("camera", p.detail, p.blocks);
    if (looked > 0 && covered > looked / 2)
      add(
        "scene",
        "a panel covers most of the sprites, so the player can't see the game: draw the panel behind play before the first sprite",
        true,
      );
    // what the game says about itself once it has been played, not as it starts
    facts = t.facts();
    for (const name of o.expectFacts ?? [])
      if (!(name in facts))
        add(
          "missing-fact",
          `the game does not report "${name}" (its facts: ${Object.keys(facts).join(", ")}; a fact's name is lower-case letters, digits, . - and _)`,
          true,
        );
  } catch (e) {
    add("crash", message(e), true);
    return { ...empty(), seconds };
  }
  if (won && seconds < SHORT_SECONDS)
    add(
      "short",
      `the bot finished it in ${seconds.toFixed(1)}s; a level should keep it busy for at least ${String(SHORT_SECONDS)}s, so ask for more (a higher target, more waves, a bigger board, a tougher rival)`,
      false,
    );
  if (!won && goal !== "score" && !findings.some((f) => f.kind === "softlock"))
    add(
      "unwinnable",
      `the pilot did not finish in ${maxSeconds}s with the assist${where(t)}`,
      true,
    );

  // 3. speed
  const slowMax = o.slowMax ?? 50;
  const slowP95 = o.slowP95 ?? 2;
  const slow = () => percentile(times, 0.95) > slowP95 || times.some((ms) => ms > slowMax);
  // a pause of the machine lands on any step, the game's own slow step on the same one every
  // time: play it again and keep each step's best before blaming the game
  try {
    for (let again = 0; o.now && again < 2 && slow(); again++) {
      t.start(level, { seed, assist: { invulnerable: true } });
      for (let i = 0; i < inputs.length; i++) {
        const before = o.now();
        t.step(padFromBits(inputs[i]!));
        t.scene();
        const ms = o.now() - before;
        if (i >= 10 && ms < (times[i - 10] ?? 0)) times[i - 10] = ms;
      }
    }
  } catch (e) {
    add("crash", message(e), true);
  }
  const p95 = percentile(times, 0.95);
  const max = times.reduce((a, b) => Math.max(a, b), 0);
  if (o.now) {
    if (max > slowMax) add("slow", `a step took ${max.toFixed(1)} ms (at most ${slowMax})`, true);
    if (p95 > slowP95)
      add(
        "slow",
        `steps take ${p95.toFixed(2)} ms at the 95th percentile (at most ${slowP95})`,
        true,
      );
    else if (p95 > slowP95 / 2)
      add("slow", `steps take ${p95.toFixed(2)} ms at the 95th percentile`, false);
  }

  // 4. determinism: the same seed and inputs give the same states
  const replay = (upTo: number, each: number, onEach: (i: number) => void): void => {
    t.start(level, { seed, assist: { invulnerable: true } });
    for (let i = 0; i < upTo; i++) {
      t.step(padFromBits(inputs[i] ?? 0));
      if (i % each === each - 1) onEach(i);
    }
  };
  try {
    const span = Math.min(inputs.length, 20 * 60);
    const first: string[] = [];
    replay(span, 60, () => first.push(t.hash()));
    const second: string[] = [];
    replay(span, 60, () => second.push(t.hash()));
    const at = first.findIndex((h, i) => h !== second[i]);
    if (at >= 0)
      add(
        "nondeterministic",
        `two runs with the same seed and buttons differ after ${at + 1}s`,
        true,
      );
  } catch (e) {
    add("crash", message(e), true);
  }

  // 5. the buttons reach the game: from moments of the run, each control against doing nothing
  try {
    const controls = t.controls();
    const moments = [0.1, 0.4, 0.7].map((f) => Math.max(1, Math.floor(inputs.length * f)));
    const snaps: unknown[] = [];
    replay(Math.max(...moments), 1, (i) => {
      if (moments.includes(i + 1)) snaps.push(t.snapshot());
    });
    const changed = new Set<Button>();
    let any = false;
    const runFrom = (
      snap: unknown,
      pad: (i: number) => PadState,
    ): { hash: string; scene: string } => {
      t.restore(snap);
      for (let i = 0; i < 60; i++) {
        t.step(pad(i));
        if (t.status().outcome !== "playing") break;
      }
      return { hash: t.hash(), scene: sceneKey(t.scene()) };
    };
    for (const snap of snaps) {
      const still = runFrom(snap, () => NO_BUTTONS);
      for (const b of controls) {
        if (changed.has(b)) continue;
        const held = runFrom(snap, () => padOf([b]));
        const tapped = runFrom(snap, (i) => (i % 12 < 2 ? padOf([b]) : NO_BUTTONS));
        if (
          held.hash !== still.hash ||
          held.scene !== still.scene ||
          tapped.hash !== still.hash ||
          tapped.scene !== still.scene
        ) {
          changed.add(b);
          any = true;
        }
      }
    }
    if (controls.length && snaps.length) {
      if (!any) add("no-input", "none of the game's buttons changes anything", true);
      else
        for (const b of controls)
          if (!changed.has(b))
            add("control-unused", `the ${b} button never changes anything`, false);
    }
    if (!controls.length) add("no-input", "the game declares no controls", true);
  } catch (e) {
    add("crash", message(e), true);
  }

  // 6. without the assist: the pilot (how hard), doing nothing (safe start, can it be lost, the score to beat)
  const unassisted = { won: false, lost: false, hurt: 0, seconds: 0, score: 0 };
  try {
    t.start(level, { seed, assist: { invulnerable: false } });
    const loose = Math.ceil(Math.min(maxSeconds, 180) * 60);
    for (let i = 0; i < loose; i++) {
      t.step(t.pilot());
      const st = t.status();
      unassisted.seconds = (i + 1) / 60;
      unassisted.hurt = st.hurt;
      if (st.outcome !== "playing") {
        unassisted.won = st.outcome === "won";
        unassisted.lost = st.outcome === "lost";
        break;
      }
    }
    unassisted.score = t.score();
  } catch (e) {
    add("crash", message(e), true);
  }
  let idleScore = 0;
  try {
    t.start(level, { seed, assist: { invulnerable: false } });
    let lost = false;
    for (let i = 0; i < IDLE_SECONDS * 60; i++) {
      t.step(NO_BUTTONS);
      const st = t.status();
      if (i === 119 && (st.hurt > 0 || st.outcome === "lost"))
        add("unsafe-start", "hurt or lost in the first two seconds with no input", true);
      if (st.outcome === "won" && goal !== "survive" && i < 600)
        add("unwinnable", "the level wins itself with no input", true);
      if (st.outcome !== "playing") {
        lost = st.outcome === "lost";
        break;
      }
    }
    idleScore = t.score();
    if (!lost && !unassisted.lost && goal !== "score")
      add("cant-lose", "neither doing nothing nor the pilot ever lost", false);
  } catch (e) {
    add("crash", message(e), true);
  }
  if (goal === "score") {
    const beat = unassisted.score > 0 && unassisted.score >= 2 * Math.max(0, idleScore);
    if (!beat)
      add(
        "no-score",
        `the pilot scored ${unassisted.score}, doing nothing scored ${idleScore}`,
        true,
      );
    if (!unassisted.won && !unassisted.lost)
      add(
        "no-score",
        `a run without the assist never ended in ${Math.round(unassisted.seconds)}s`,
        true,
      );
    won = beat;
    score = unassisted.score;
  }

  // 7. random buttons for 30 s: nothing a player can press crashes it or draws a fault
  try {
    t.start(level, { seed: seed + 1, assist: { invulnerable: false } });
    let r = (seed * 2654435761) >>> 0 || 1;
    let pad = NO_BUTTONS;
    for (let i = 0; i < 30 * 60; i++) {
      if (i % 6 === 0) {
        r ^= r << 13;
        r ^= r >>> 17;
        r ^= r << 5;
        r >>>= 0;
        pad = padFromBits(r & ((1 << BUTTONS.length) - 1) & ~(1 << BUTTONS.indexOf("start")));
      }
      t.step(pad);
      if (i % 30 === 0) sceneFaults(t.scene(), false);
      if (t.status().outcome !== "playing")
        t.start(level, { seed: seed + 2 + i, assist: { invulnerable: false } });
    }
    drawProblems();
  } catch (e) {
    add("crash", `with random buttons: ${message(e)}`, true);
  }

  return {
    level,
    goal,
    won,
    seconds: Math.round(seconds * 10) / 10,
    score,
    findings,
    unassisted: { ...unassisted, seconds: Math.round(unassisted.seconds * 10) / 10 },
    facts,
    stepMs: { p95: Math.round(p95 * 1000) / 1000, max: Math.round(max * 100) / 100 },
  };
}

function where(t: GeneralUnderTest): string {
  try {
    const facts = Object.entries(t.ownFacts())
      .filter(([, v]) => v !== "" && v !== false)
      .map(([k, v]) => `${k} ${String(v)}`)
      .join(", ");
    return facts ? ` (${facts.slice(0, 300)})` : "";
  } catch {
    return "";
  }
}
