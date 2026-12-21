/**
 * The shell's build queue (session 14): game packages are made in the background by the AI
 * service as jobs, one at a time, and the shell polls them. Each build lives in the store of the
 * mode that asked for it, with its design, its stage line and the job's latest checkpoint, so a
 * build that was cut off (the app closed, the mode changed) carries on from where it got to.
 *
 * Session 14b: the game so far can be played while the rest is made. The newest *preview* is kept
 * beside its build and played through `make.playPartial`, never in the library. Its save is kept
 * under the build's id and moves to the finished game when every level it had is still there.
 *
 * Kid mode: a kid may play a preview only when the look check saw its first level and found
 * nothing unsuitable, or an adult approved that very preview; anything else waits. A kid needs play time left to start a build, but building doesn't use it up. A kid's
 * finished game joins the kid's library only once its look was checked; a game nobody could look
 * at waits for an adult's approval (`approve`). A kid sees and cancels only kid builds.
 */
import { type MadeBefore, madeBeforeFromUnknown, madeBeforeListSchema } from "@forge/ai-service";
import type { HeroData, JobPollData, RemoteMaker } from "@forge/ai-service/remote";
import type { KeyValueStore } from "@forge/platform";
import { type Bundle, checkPackage } from "@forge/game-lib";
import { type Levels, STRICT, effective, fits, hasGentle } from "./content.ts";
import { ShellError, isRecord } from "./errors.ts";
import { type ArtCovers, kidMayCarry } from "./library.ts";
import type { ArtStamp } from "./guard/art.ts";
import type { Mode } from "./protocol.ts";

export type BuildState =
  | "queued"
  /** Not started: it waits for a grown-up to say yes (a kid's build over the month's limit). */
  | "held"
  | "running"
  | "needs-approval"
  | "ready"
  | "failed"
  | "cancelled";

/** The parts of a build, in order. */
export type BuildPhase = "foundation" | "levels" | "checking" | "looking" | "ready";

/** What the launcher shows for a build. */
export interface BuildView {
  readonly id: string;
  readonly title: string;
  readonly state: BuildState;
  /** The stage line: "Building level 3 of 6: The Flooded Hall", "Checking the game"… */
  readonly stage: string;
  readonly startedAt: number;
  /** A rough guess of the whole build in minutes ("about 10"), never money. */
  readonly minutes?: number;
  /** The finished game, when there is one. */
  readonly gameId?: string;
  readonly error?: string;
  /** For an adult's list: the child it belongs to. */
  readonly child?: string;
  /** The plan's pitch (what the player agreed to) and a short line about it: "2D racing · cartoon style". */
  readonly pitch?: string;
  readonly meta?: string;
  /** The names of the levels, how many are done, and which part of the build it is in. */
  readonly levelNames?: readonly string[];
  readonly levelsDone?: number;
  readonly phase?: BuildPhase;
  /** What has been drawn so far, newest last, and what is being drawn now. */
  readonly art?: readonly string[];
  /** A small picture per drawn thing (a data URL), adult builds only. */
  readonly artPics?: Readonly<Record<string, string>>;
  readonly drawing?: string;
  /** The game so far: how many levels, and whether this mode may play it now. */
  readonly preview?: { readonly levels: number; readonly of: number; readonly playable: boolean };
  /** Adults only (session 19): where it is made, and whether it waits for that to come back. */
  readonly where?: Tier;
  readonly waiting?: boolean;
}

/** Where a build runs (session 19). A build keeps its tier unless an adult moves it. */
export type Tier = "cloud" | "home";

/** The game so far, in the store of the build's mode. */
interface StoredPreview {
  readonly bundle: unknown;
  readonly levels: readonly string[];
  readonly of: number;
  readonly look: unknown;
  /** An adult let this preview in (a newer one has to be let in again). */
  readonly approved?: boolean;
}

/**
 * Whether a look verdict lets a kid in: it must be there, be readable and have found nothing
 * unsuitable. The same rule as the AI service's, held again here, where it counts.
 */
export const lookLetsKidIn = (look: unknown): boolean =>
  isRecord(look) && Array.isArray(look.unsuitable) && look.unsuitable.length === 0;

/**
 * What a kid-made game may not be, whatever the AI service says of it. Its picture files are the
 * guard's to judge (`kidMayCarry`).
 */
export function tooMuchForKids(bundle: Bundle, levels: Levels = STRICT): boolean {
  const c = bundle.manifest.content;
  // horror only with a gentle setting, and everything inside this child's levels
  if (bundle.manifest.family === "horror" && !hasGentle(c)) return true;
  return !fits(levels, effective(c, { legacyKid: true })).ok;
}

interface StoredBuild {
  readonly id: string;
  readonly mode: Mode;
  readonly title: string;
  readonly request: string;
  readonly design: unknown;
  readonly profile?: string;
  readonly maxUsd?: number;
  readonly minutes?: number;
  /** The player's drawing, to be the hero. */
  readonly hero?: HeroData;
  state: BuildState;
  stage: string;
  readonly startedAt: number;
  job?: string;
  next: number;
  checkpoint?: unknown;
  /** Kept while an adult has to approve a kid's game. */
  bundle?: unknown;
  gameId?: string;
  error?: string;
  preview?: { levels: number; of: number; playable: boolean };
  pitch?: string;
  meta?: string;
  levelNames?: string[];
  levelsDone?: number;
  phase?: BuildPhase;
  art?: string[];
  artPics?: Record<string, string>;
  drawing?: string;
  /** Where it is made; left out, the cloud (builds from before session 19). */
  tier?: Tier;
  /** Its tier went away mid-build: it waits at its checkpoint. */
  waiting?: boolean;
}

export interface BuildsDeps {
  readonly maker: () => Promise<RemoteMaker>;
  readonly stores: Readonly<Record<Mode, KeyValueStore>>;
  readonly now: () => number;
  /** The levels of the child these builds belong to (default Strict). */
  readonly levels?: () => Levels;
  /** Stores a finished package in the library of the mode; returns the game's id. */
  readonly keep: (mode: Mode, bundle: unknown, design: unknown) => Promise<string>;
  /** Pictures of a game for the look check, or null when this host can't take any. */
  readonly snapshot?: (
    mode: Mode,
    bundle: unknown,
    shots: readonly unknown[],
  ) => Promise<string[] | null>;
  /** The guard's word on a kid-made game's picture files; left out, none may have any. */
  readonly covers?: ArtCovers;
  /**
   * Hands the guard a stamp from the AI service. Only where the shell starts that service itself
   * (a PC); in the OS image the service tells the guard on its own socket and sends none here.
   */
  readonly stampArt?: (stamp: ArtStamp) => Promise<void>;
  /** The finished game takes over from its build: the build's save moves to it when `same`. */
  readonly takeOver?: (mode: Mode, buildId: string, gameId: string, same: boolean) => Promise<void>;
  readonly record?: (mode: Mode, text: string, ok: boolean, gameId?: string) => Promise<void>;
  /** What a build cost, in dollars, once it has ended (finished, failed or stopped). */
  readonly spent?: (mode: Mode, usd: number) => Promise<void>;
  /** Waits between polls (tests pass a fast one). */
  readonly wait?: () => Promise<void>;
  /**
   * Why builds should hold off now (a low battery that isn't charging), or null. A held build
   * stops its job and carries on from its last checkpoint once this says null again.
   */
  readonly pausedBy?: () => string | null;
  /**
   * Whether a tier can make games now (session 19). Given, a build whose tier went away (the
   * internet, or the home PC asleep) waits at its checkpoint and carries on when it is back;
   * left out, such a build fails as before.
   */
  readonly reachable?: (mode: Mode, tier: Tier) => Promise<boolean>;
}

/** A low battery pauses builds: below this percentage and not charging. */
export const BUILD_BATTERY_PERCENT = 15;

const PREFIX = "build:";
const PREVIEWS = "preview:";
const PRINTS = "make:prints";
/** What each finished game leaves for the next design (title, hero, setting...), per mode. */
const BEFORE = "make:before";
const MAX_BEFORE_KEPT = 30;
const MAX_PRINTS = 50;
const MODES: Mode[] = ["adult", "kid"];

/** The stage line for one event (plain words for the launcher). */
export function stageOf(e: Record<string, unknown>): string | undefined {
  switch (e.kind) {
    case "foundation":
      return "Laying the foundations";
    case "level":
      return `Building level ${String(e.n)} of ${String(e.of)}: ${String(e.name)}`;
    case "level-ready":
      return `Level ${String(e.n)} of ${String(e.of)} works`;
    case "level-dropped":
      return `Level ${String(e.n)} didn't work out and was left out`;
    case "painting":
      return `Painting ${String(e.name)}`;
    case "painted":
      return `${String(e.name)} is painted`;
    case "checking":
      return "Checking the whole game";
    case "looking":
      return "Looking at the game";
    case "fixing":
      return `Fixing problems (round ${String(e.round)})`;
    case "code":
      return "Teaching the game something new for a level";
    case "ready":
      return "Ready to play";
    default:
      return undefined;
  }
}

const MAX_ART = 12;

/** The design's level names, for the stage list. */
function levelNamesOf(design: unknown): { levelNames?: string[] } {
  if (!isRecord(design) || !Array.isArray(design.levels)) return {};
  const names = design.levels
    .map((l) => (isRecord(l) && typeof l.name === "string" ? l.name.slice(0, 50) : ""))
    .filter(Boolean)
    .slice(0, 30);
  return names.length ? { levelNames: names } : {};
}

/** What an event changes in the picture of how far the build is (the Making screen reads it). */
/** A picture the AI service sent with a "painted" event: a small image, as a data URL. */
const PICTURE = /^data:image\/(png|jpeg|svg\+xml);base64,[A-Za-z0-9+/=]{1,40000}$/;

export function noteEvent(
  b: Pick<StoredBuild, "phase" | "levelsDone" | "art" | "artPics" | "drawing">,
  e: Record<string, unknown>,
  /** Pictures only for adult builds: a kid's pictures wait for the art check's stamp. */
  pictures = false,
): void {
  switch (e.kind) {
    case "foundation":
      b.phase = "foundation";
      break;
    case "level":
      b.phase = "levels";
      break;
    case "level-ready":
    case "level-dropped":
      b.phase = "levels";
      b.levelsDone = Math.max(b.levelsDone ?? 0, Number(e.n) || 0);
      break;
    case "painting":
      b.drawing = String(e.name).slice(0, 40);
      break;
    case "painted": {
      const name = String(e.name).slice(0, 40);
      b.art = [...(b.art ?? []).filter((x) => x !== name), name].slice(-MAX_ART);
      if (pictures && typeof e.picture === "string" && PICTURE.test(e.picture))
        b.artPics = Object.fromEntries(
          [...Object.entries(b.artPics ?? {}), [name, e.picture]].filter(([k]) =>
            b.art!.includes(k as string),
          ),
        );
      if (b.drawing === name) delete b.drawing;
      break;
    }
    case "checking":
    case "fixing":
      b.phase = "checking";
      break;
    case "looking":
      b.phase = "looking";
      break;
    case "ready":
      b.phase = "ready";
      delete b.drawing;
      break;
  }
}

export interface Builds {
  start(
    mode: Mode,
    build: {
      title: string;
      request: string;
      design: unknown;
      profile?: string;
      /** The most this build may spend, in dollars; the AI service stops adding work past it. */
      maxUsd?: number;
      hero?: HeroData;
      minutes?: number;
      /** The plan's pitch and the line about it ("2D racing · cartoon style"). */
      pitch?: string;
      meta?: string;
      /** Wait for a grown-up before starting (`approve` lets it go). */
      hold?: boolean;
      /** Where it is made (session 19); left out, the cloud. */
      tier?: Tier;
    },
  ): Promise<BuildView>;
  /** This mode's builds; `adultView` adds where each is made (an adult looking at a kid's). */
  list(mode: Mode, adultView?: boolean): Promise<BuildView[]>;
  /**
   * An adult moves a build to another tier ("Finish on the home PC", or back to the cloud). The
   * shell lets only an adult ask, for their own builds and a child's alike.
   */
  retier(mode: Mode, id: string, tier: Tier): Promise<BuildView>;
  /** The games this mode has made, for the design step (only this mode's own, never the other's). */
  madeBefore(mode: Mode): Promise<MadeBefore[]>;
  cancel(mode: Mode, id: string): Promise<void>;
  /** An adult lets a kid's game in that had no look check, or a held kid build start. */
  approve(id: string): Promise<BuildView>;
  /** The game so far, checked again, if this mode may play it. */
  preview(mode: Mode, id: string): Promise<{ bundle: Bundle; title: string }>;
  /** Carries on with any build that was cut off. Safe to call more than once. */
  resume(): Promise<void>;
  /** Resolves when the queue has nothing left to run (tests). */
  idle(): Promise<void>;
}

export function createBuilds(deps: BuildsDeps): Builds {
  const wait = deps.wait ?? (() => new Promise<void>((r) => setTimeout(r, 2000)));
  const covers: ArtCovers = deps.covers ?? (() => Promise.resolve(false));
  let pumping: Promise<void> | undefined;

  const key = (id: string) => PREFIX + id;
  async function load(mode: Mode, id: string): Promise<StoredBuild | undefined> {
    const raw = await deps.stores[mode].get(key(id));
    if (!raw) return undefined;
    try {
      const b = JSON.parse(raw) as unknown;
      // a build is only trusted in the store of the mode that asked for it
      return isRecord(b) && b.mode === mode && b.id === id
        ? (b as unknown as StoredBuild)
        : undefined;
    } catch {
      return undefined;
    }
  }
  /**
   * Builds cancelled in this process. A running build holds its own copy and saves it after
   * every poll; a cancel that lands between its read and its write must still win, so a save
   * of a cancelled build always says so.
   */
  const cancelled = new Set<string>();
  const save = (b: StoredBuild) => {
    if (cancelled.has(b.id) && b.state !== "cancelled") {
      b.state = "cancelled";
      b.stage = "Stopped";
    }
    return deps.stores[b.mode].set(key(b.id), JSON.stringify(b));
  };
  async function all(mode: Mode): Promise<StoredBuild[]> {
    const out: StoredBuild[] = [];
    for (const k of await deps.stores[mode].keys(PREFIX)) {
      const b = await load(mode, k.slice(PREFIX.length));
      if (b) out.push(b);
    }
    return out.sort((a, b) => a.startedAt - b.startedAt);
  }
  const view = (b: StoredBuild, adult = b.mode === "adult"): BuildView => ({
    id: b.id,
    title: b.title,
    state: b.state,
    stage:
      b.preview?.playable && b.state === "running"
        ? `${b.preview.levels === 1 ? "Level 1 is" : `${b.preview.levels} of ${b.preview.of} levels are`} ready to play. ${b.stage}`
        : b.stage,
    startedAt: b.startedAt,
    ...(b.minutes ? { minutes: b.minutes } : {}),
    ...(b.pitch ? { pitch: b.pitch } : {}),
    ...(b.meta ? { meta: b.meta } : {}),
    ...(b.levelNames?.length ? { levelNames: b.levelNames } : {}),
    ...(b.levelsDone ? { levelsDone: b.levelsDone } : {}),
    ...(b.phase ? { phase: b.phase } : {}),
    ...(b.art?.length ? { art: b.art } : {}),
    ...(b.artPics && Object.keys(b.artPics).length ? { artPics: b.artPics } : {}),
    ...(b.drawing ? { drawing: b.drawing } : {}),
    ...(b.preview && (b.state === "running" || b.state === "queued") ? { preview: b.preview } : {}),
    ...(b.gameId ? { gameId: b.gameId } : {}),
    ...(b.error ? { error: b.error } : {}),
    // where a game is made, and that it waits for it, is an adult's business
    ...(adult ? { where: b.tier ?? "cloud", ...(b.waiting ? { waiting: true } : {}) } : {}),
  });

  async function prints(mode: Mode): Promise<unknown[]> {
    try {
      const p = JSON.parse((await deps.stores[mode].get(PRINTS)) ?? "[]") as unknown;
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }

  async function madeBefore(mode: Mode): Promise<MadeBefore[]> {
    try {
      const p = madeBeforeListSchema.safeParse(
        JSON.parse((await deps.stores[mode].get(BEFORE)) ?? "[]"),
      );
      return p.success ? p.data : [];
    } catch {
      return [];
    }
  }

  async function loadPreview(mode: Mode, id: string): Promise<StoredPreview | undefined> {
    try {
      const p = JSON.parse((await deps.stores[mode].get(PREVIEWS + id)) ?? "null") as unknown;
      return isRecord(p) && Array.isArray(p.levels) ? (p as unknown as StoredPreview) : undefined;
    } catch {
      return undefined;
    }
  }

  /** The preview as this mode may play it, or undefined: the package checked, and kid mode's rule. */
  async function playablePreview(
    mode: Mode,
    p: StoredPreview | undefined,
  ): Promise<Bundle | undefined> {
    if (!p) return undefined;
    // anything that isn't exactly adult is held to the kid rule
    const adult = mode === "adult";
    if (!adult && !lookLetsKidIn(p.look) && p.approved !== true) return undefined;
    const checked = await checkPackage(p.bundle);
    if (!checked.ok) return undefined;
    if (!adult && tooMuchForKids(checked.bundle, deps.levels?.())) return undefined;
    if (!adult && !(await kidMayCarry(checked.bundle, covers))) return undefined;
    return { ...checked.bundle, manifest: { ...checked.bundle.manifest, madeIn: mode } };
  }

  /** Keeps the newest preview; one that doesn't check out is not kept at all. */
  async function keepPreview(b: StoredBuild, p: NonNullable<JobPollData["preview"]>) {
    if (!(await checkPackage(p.bundle)).ok) return;
    const stored: StoredPreview = {
      bundle: p.bundle,
      levels: p.levels.map(String).slice(0, 40),
      of: p.of,
      look: p.look,
    };
    await deps.stores[b.mode].set(PREVIEWS + b.id, JSON.stringify(stored));
    b.preview = {
      levels: stored.levels.length,
      of: stored.of,
      playable: (await playablePreview(b.mode, stored)) !== undefined,
    };
  }

  /** The build has its game: the save moves over if every level the preview had is still there. */
  async function handOver(b: StoredBuild, gameId: string, bundle: unknown) {
    const p = await loadPreview(b.mode, b.id);
    if (p) {
      const data = isRecord(bundle) && isRecord(bundle.data) ? Object.keys(bundle.data) : [];
      const kept = new Set(data.map((path) => path.replace(/^.*\//, "").replace(/\.json$/, "")));
      await deps.takeOver?.(
        b.mode,
        b.id,
        gameId,
        p.levels.every((l) => kept.has(l)),
      );
    }
    await deps.stores[b.mode].delete(PREVIEWS + b.id);
    delete b.preview;
  }

  async function finish(b: StoredBuild, bundle: unknown, report: Record<string, unknown>) {
    const kept = [...(await prints(b.mode)), report.fingerprint].filter(Boolean).slice(-MAX_PRINTS);
    await deps.stores[b.mode].set(PRINTS, JSON.stringify(kept));
    const mine = madeBeforeFromUnknown(report.design);
    if (mine)
      await deps.stores[b.mode].set(
        BEFORE,
        JSON.stringify([...(await madeBefore(b.mode)), mine].slice(-MAX_BEFORE_KEPT)),
      );
    if (b.mode === "kid" && !report.look) {
      b.state = "needs-approval";
      b.stage = "Waiting for a grown-up to look at it";
      b.bundle = bundle;
    } else {
      b.gameId = await deps.keep(b.mode, bundle, b.design);
      await handOver(b, b.gameId, bundle);
      b.state = "ready";
      b.stage = "Ready to play";
      await deps.record?.(b.mode, b.title, true, b.gameId);
    }
    await spend(b, typeof report.cost === "object" ? report.cost : b.checkpoint);
    delete b.checkpoint;
  }

  /** Counts what the build cost against the month (once: the build is over). */
  async function spend(b: StoredBuild, from: unknown): Promise<void> {
    const c = isRecord(from) && isRecord(from.cost) ? from.cost : from;
    const usd = isRecord(c) && typeof c.usd === "number" ? c.usd : 0;
    if (usd > 0) await deps.spent?.(b.mode, usd).catch(() => undefined);
  }

  /** Saves a running build, unless it was cancelled meanwhile (then the run stops). */
  async function commit(b: StoredBuild): Promise<boolean> {
    const current = await load(b.mode, b.id);
    if (!current || current.state === "cancelled") return false;
    await save(b);
    return true;
  }

  /** Holds a build while the host says to (its job stopped, its checkpoint kept). */
  async function hold(b: StoredBuild, maker: RemoteMaker): Promise<boolean> {
    let reason = deps.pausedBy?.() ?? null;
    if (!reason) return true;
    if (b.job) await maker.cancel(b.mode, b.job).catch(() => undefined);
    delete b.job;
    const before = b.stage;
    while (reason) {
      b.stage = `Paused: ${reason}`;
      if (!(await commit(b))) return false;
      await wait();
      reason = deps.pausedBy?.() ?? null;
    }
    b.stage = before.startsWith("Paused") ? "Carrying on" : before;
    return commit(b);
  }

  /** Its tier is gone: wait at the checkpoint until it (or the tier an adult moved it to) is back. */
  async function waitForTier(b: StoredBuild): Promise<boolean> {
    b.waiting = true;
    const words = (t: Tier) =>
      b.mode === "kid"
        ? "Waiting to carry on"
        : t === "home"
          ? "Waiting for your home PC"
          : "Waiting for the internet";
    b.stage = words(b.tier ?? "cloud");
    if (!(await commit(b))) return false;
    for (;;) {
      await wait();
      const current = await load(b.mode, b.id);
      if (!current || current.state === "cancelled") return false;
      // an adult may have moved it meanwhile
      if (current.tier && current.tier !== b.tier) {
        b.tier = current.tier;
        b.stage = words(b.tier ?? "cloud");
        if (!(await commit(b))) return false;
      }
      if (await deps.reachable!(b.mode, b.tier ?? "cloud").catch(() => false)) break;
    }
    delete b.waiting;
    b.stage = "Carrying on";
    return commit(b);
  }

  /** Runs one build until it ends or the shell stops polling it. */
  async function run(b: StoredBuild): Promise<void> {
    const maker = await deps.maker();
    if (!(await hold(b, maker))) return;
    if (!b.job) {
      const { id } = await maker.start(b.mode, {
        design: b.design,
        request: b.request,
        ...(b.profile ? { profile: b.profile } : {}),
        ...(b.maxUsd ? { maxUsd: b.maxUsd } : {}),
        ...(b.checkpoint ? { checkpoint: b.checkpoint } : {}),
        ...(b.hero ? { hero: b.hero } : {}),
        ...(b.tier ? { tier: b.tier } : {}),
        others: await prints(b.mode),
      });
      b.job = id;
      b.next = 0;
      b.state = "running";
      if (!(await commit(b))) {
        await maker.cancel(b.mode, id).catch(() => undefined);
        return;
      }
    }
    for (;;) {
      const current = await load(b.mode, b.id);
      if (!current || current.state === "cancelled") {
        await maker.cancel(b.mode, b.job).catch(() => undefined);
        return;
      }
      let poll;
      try {
        poll = await maker.poll(b.mode, b.job, b.next);
      } catch {
        // the job is gone (the service restarted, or it ended long ago): start again from the
        // last checkpoint
        delete b.job;
        if (!(await commit(b))) return;
        return run(b);
      }
      b.next = poll.next;
      for (const e of poll.events) {
        b.stage = stageOf(e) ?? b.stage;
        noteEvent(b, e, b.mode === "adult");
      }
      if (poll.checkpoint) b.checkpoint = poll.checkpoint;
      // before anything that carries the files; one that can't be kept leaves them refused
      for (const s of poll.stamps ?? []) await deps.stampArt?.(s).catch(() => undefined);
      if (poll.preview) await keepPreview(b, poll.preview);
      if (poll.needShots) {
        const pictures = deps.snapshot
          ? await deps
              .snapshot(b.mode, poll.needShots.bundle, poll.needShots.shots)
              .catch(() => null)
          : null;
        await maker.shots(b.mode, b.job, poll.needShots.ticket, pictures);
      }
      if (poll.state === "ready" && poll.result) {
        if ((await load(b.mode, b.id))?.state === "cancelled") return;
        await finish(b, poll.result.bundle, poll.result.report);
        await save(b);
        return;
      }
      if (poll.state === "failed" && poll.error?.kind === "provider-down" && deps.reachable) {
        // the checkpoint is kept: the build carries on from it, never from the start
        delete b.job;
        if (!(await waitForTier(b))) return;
        return run(b);
      }
      if (poll.state !== "running") {
        b.state = poll.state === "cancelled" ? "cancelled" : "failed";
        b.error = poll.error?.message ?? "The build stopped.";
        b.stage = b.state === "failed" ? "It didn't work out" : "Stopped";
        await deps.record?.(b.mode, b.title, false);
        await spend(b, b.checkpoint);
        if (b.state === "failed") await commit(b);
        return;
      }
      if (!(await commit(b))) continue; // the top of the loop cancels the job
      await wait();
      if (deps.pausedBy?.()) return run(b); // held there, then started again from the checkpoint
    }
  }

  /** One build at a time, oldest first, across both modes. */
  function pump(): Promise<void> {
    pumping ??= (async () => {
      try {
        for (;;) {
          const waiting = (await Promise.all(MODES.map(all)))
            .flat()
            .filter((b) => b.state === "queued" || b.state === "running")
            .sort((a, b) => a.startedAt - b.startedAt);
          const next = waiting[0];
          if (!next) return;
          try {
            await run(next);
          } catch (e) {
            next.state = "failed";
            next.error =
              e instanceof Error && e.name === "AiError" ? e.message : "The build had a problem.";
            next.stage = "It didn't work out";
            await save(next);
          }
        }
      } finally {
        pumping = undefined;
      }
    })();
    return pumping;
  }

  return {
    madeBefore,
    async start(mode, build) {
      const b: StoredBuild = {
        id: `b${deps.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        mode,
        title: build.title.slice(0, 60),
        request: build.request,
        design: build.design,
        ...(build.profile ? { profile: build.profile } : {}),
        ...(build.maxUsd ? { maxUsd: build.maxUsd } : {}),
        ...(build.hero ? { hero: build.hero } : {}),
        ...(build.minutes ? { minutes: build.minutes } : {}),
        ...(build.pitch ? { pitch: build.pitch.slice(0, 300) } : {}),
        ...(build.tier ? { tier: build.tier } : {}),
        ...(build.meta ? { meta: build.meta.slice(0, 80) } : {}),
        ...levelNamesOf(build.design),
        state: build.hold ? "held" : "queued",
        stage: build.hold ? "Waiting for a grown-up to say yes" : "Waiting to start",
        startedAt: deps.now(),
        next: 0,
      };
      await save(b);
      if (!build.hold) void pump();
      return view(b);
    },
    async list(mode, adultView = mode === "adult") {
      return (await all(mode)).map((b) => view(b, adultView));
    },
    async retier(mode, id, tier) {
      const b = await load(mode, id);
      // a build that is making progress keeps its tier: only one not started or waiting moves
      if (!b || !(b.state === "queued" || b.state === "held" || b.waiting === true))
        throw new ShellError("not-found", "No build is waiting to be moved.");
      b.tier = tier;
      await save(b);
      return view(b, true);
    },
    async cancel(mode, id) {
      const b = await load(mode, id);
      if (!b) throw new ShellError("not-found", "No such build.");
      if (b.state === "queued" || b.state === "running" || b.state === "held") {
        cancelled.add(b.id);
        b.state = "cancelled";
        b.stage = "Stopped";
        await save(b);
        if (b.job) await (await deps.maker()).cancel(mode, b.job).catch(() => undefined);
      } else {
        await deps.stores[mode].delete(key(id));
        await deps.stores[mode].delete(PREVIEWS + id);
      }
    },
    async approve(id) {
      const b = await load("kid", id);
      if (b?.state === "held") {
        b.state = "queued";
        b.stage = "Waiting to start";
        await save(b);
        void pump();
        return view(b);
      }
      const waiting = b?.state === "running" ? await loadPreview("kid", id) : undefined;
      if (b && waiting && b.preview && !b.preview.playable) {
        const letIn: StoredPreview = { ...waiting, approved: true };
        await deps.stores.kid.set(PREVIEWS + id, JSON.stringify(letIn));
        b.preview = {
          ...b.preview,
          playable: (await playablePreview("kid", letIn)) !== undefined,
        };
        await save(b);
        return view(b);
      }
      if (!b || b.state !== "needs-approval" || !b.bundle)
        throw new ShellError("not-found", "No game is waiting for approval.");
      b.gameId = await deps.keep("kid", b.bundle, b.design);
      await handOver(b, b.gameId, b.bundle);
      b.state = "ready";
      b.stage = "Ready to play";
      delete b.bundle;
      await save(b);
      return view(b);
    },
    async preview(mode, id) {
      const b = await load(mode, id);
      const going = b && (b.state === "running" || b.state === "queued");
      const bundle = going ? await playablePreview(mode, await loadPreview(mode, id)) : undefined;
      if (!b || !bundle) throw new ShellError("not-found", "There is nothing to play yet.");
      return { bundle, title: b.title };
    },
    async resume() {
      await pump();
    },
    async idle() {
      while (pumping) await pumping;
    },
  };
}
