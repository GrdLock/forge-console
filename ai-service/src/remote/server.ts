/**
 * The service's side: one message in, one answer out. Who decides the mode and the keys is the
 * `resolve` step, and there are exactly two:
 *
 *  - `trustedResolver`: the caller is shell main in the same app (a utility process on a PC). It
 *    says the mode and passes the keys with each call.
 *  - `fixedResolver`: the caller is whoever could open this socket (the OS image). The mode
 *    belongs to the socket and the keys come from the guard; whatever the message claims about
 *    either is not even read.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkLevels, clampToHard, STRICT } from "@forge/game-lib/content";
import type { Audience } from "../prompts/make.ts";
import { PLAN_STYLES, type PlanStyle } from "../style.ts";
import { validateRecipe } from "@forge/game-kit";
import type { KeySource } from "../keys.ts";
import { cloudOff, isCloud, isProviderId } from "../providers/index.ts";
import {
  type Pairing,
  HomeLinkError,
  discover,
  isOfferId,
  listFiles,
  pair,
  parsePairing,
  readPiece,
  reportDone,
  status as helperStatus,
  viewPairing,
} from "@forge/home-link";
import { type AiService, type AiServiceConfig, createAiService } from "../service.ts";
import { AiError, type Mode, normalizeMode } from "../types.ts";
import type { AiResponse, AiStatus } from "./protocol.ts";
import { type ClaudeAccount, createClaudeAccount } from "../signin/account.ts";
import { SignInError } from "../signin/login.ts";
import { designSchema } from "../make/design.ts";
import { madeBeforeListSchema } from "../make/before.ts";
import { gamePickSchema } from "../make/pick.ts";
import { checkDrawing } from "@forge/game-lib";
import type { ArtStamp, StampArt } from "../make/artcheck/index.ts";
import { drawnFiles, kindWords, readHero } from "../make/hero.ts";
import { readHeroFiles } from "../make/hero-change.ts";
import { type Jobs, createJobs } from "../make/jobs.ts";
import { type Maker, type MakerConfig, createMaker } from "../make/maker.ts";
import type { BuildCheckpoint } from "../make/pipeline.ts";
import type { Fingerprint } from "../make/variety.ts";

type Message = Record<string, unknown>;
const isRecord = (v: unknown): v is Message =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export interface AiSession {
  readonly service: AiService;
  /** Game packages (session 14): questions, design, and builds as jobs. */
  readonly maker?: Maker;
  readonly mode: Mode;
  /** Kid mode: the child's levels and age band for this message (Strict when none came). */
  readonly audience?: Audience;
  /** Whether this mode's drawings may be shown to the provider (adults', and kids' once allowed). */
  readonly drawings?: boolean;
  /** The paired home PC's maker (session 19): the local profile, no fallback. */
  readonly homeMaker?: Maker;
  /** The paired home PC, with its token; never sent back in kid mode. */
  readonly home?: Pairing;
  /** The stored Claude credential, for sign-out (adults only); never sent back. */
  readonly signIn?: string;
  /** The adult's route setting (session 19). */
  readonly route: Route;
  /** A cloud provider is chosen and allowed (not whether the internet answers). */
  readonly cloud: boolean;
  /** Removes this session's keys from a text. */
  scrub(text: string): string;
}

/**
 * Which tiers an adult allows, from the guard. The cloud is on unless turned off; building on the
 * home PC is experimental and on only when an adult turned it on. A kid's game is never made there.
 */
export interface Route {
  readonly cloud: boolean;
  readonly homeBuilds: boolean;
}

export function routeOf(raw: unknown): Route {
  const r = isRecord(raw) ? raw : {};
  return { cloud: r.cloud !== false, homeBuilds: r.homeBuilds === true };
}

export type Tier = "cloud" | "home";
const tierOf = (v: unknown): Tier | null | undefined =>
  v === undefined ? undefined : v === "cloud" || v === "home" ? v : null;

export type AiResolver = (message: Message) => AiSession | Promise<AiSession>;
export type CreateService = (config: AiServiceConfig) => AiService;
/** The audience a message names: levels clamped to the hard maximum; anything odd is Strict. */
export function audienceOf(raw: unknown): Audience {
  if (!isRecord(raw)) return { levels: STRICT, band: "a child" };
  const levels = checkLevels(raw.levels) ?? STRICT;
  const band =
    typeof raw.band === "string" && /^[a-z0-9 ]{1,30}$/i.test(raw.band) ? raw.band : "a child";
  return { levels: clampToHard(levels), band };
}

export type CreateMaker = (config: MakerConfig) => Maker;

const MAX_TEXT = 4000;
const text = (v: unknown): v is string => typeof v === "string" && v.length <= MAX_TEXT;
const optional = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

/** A session from provider choice and keys as data. Anything malformed is no usable provider. */
export function sessionFor(
  raw: unknown,
  mode: Mode,
  create: CreateService,
  createMakerFn: CreateMaker = createMaker,
  claude?: ClaudeAccount,
): AiSession {
  if (!isRecord(raw) || !isProviderId(raw.main))
    throw new AiError("provider-down", "No AI account is set up.");
  const k = isRecord(raw.keys) ? raw.keys : {};
  const [anthropic, openai, xai, ollamaHost] = [
    optional(k.anthropic),
    optional(k.openai),
    optional(k.xai),
    optional(k.ollamaHost),
  ];
  const home = parsePairing(k.home) ?? undefined;
  const signIn = optional(k.claudeSignIn);
  const keys: KeySource = {
    ...(claude ? { claude: () => claude.login(signIn) } : {}),
    anthropic: () => anthropic,
    openai: () => openai,
    xai: () => xai,
    ollamaHost: () => ollamaHost,
    home: () => home,
  };
  const secrets = [anthropic, openai, xai, home?.token, signIn].filter(
    (s): s is string => s !== undefined,
  );
  const route = routeOf(raw.route);
  // the child's levels: held to the hard maximum, damaged or missing means Strict
  const audience: Audience | undefined = mode === "kid" ? audienceOf(raw.kidLevels) : undefined;
  const providers = {
    main: { id: raw.main },
    ...(isProviderId(raw.fallback) ? { fallback: { id: raw.fallback } } : {}),
    keys,
  };
  // a job keeps its tier: the home PC's maker has no cloud fallback, and the cloud's none at home
  const homeProviders = { main: { id: "home-pc" as const }, keys };
  return {
    mode,
    service: create(providers),
    maker: createMakerFn(audience ? { ...providers, audience } : providers),
    // only an adult's session can make games on the home PC
    ...(home && mode === "adult"
      ? {
          home,
          homeMaker: createMakerFn(audience ? { ...homeProviders, audience } : homeProviders),
        }
      : {}),
    ...(signIn && mode === "adult" ? { signIn } : {}),
    route,
    cloud: route.cloud && isCloud(raw.main) && !cloudOff(),
    ...(audience ? { audience } : {}),
    drawings: mode === "adult" || raw.kidDrawings === true,
    scrub: (t) => secrets.reduce((out, s) => out.split(s).join("[key]"), t),
  };
}

/** Mode and keys come with each message, from a parent that is allowed to say both. */
export function trustedResolver(
  create: CreateService = createAiService,
  createMakerFn?: CreateMaker,
  claude?: ClaudeAccount,
): AiResolver {
  return (message) =>
    sessionFor(message.access, normalizeMode(message.mode), create, createMakerFn, claude);
}

/** The mode is fixed (it is the socket's) and the keys are fetched; the message decides neither. */
export function fixedResolver(
  mode: Mode,
  access: () => Promise<unknown>,
  create: CreateService = createAiService,
  createMakerFn?: CreateMaker,
  claude?: ClaudeAccount,
): AiResolver {
  return async () => {
    let raw: unknown;
    try {
      raw = await access();
    } catch {
      throw new AiError("provider-down", "The AI accounts could not be read.");
    }
    return sessionFor(raw, mode, create, createMakerFn, claude);
  };
}

export interface ServeOptions {
  /** Can this process reach a network at all (the launcher's offline notice)? */
  readonly status?: () => AiStatus;
  /** The builds this server runs (one set per server). */
  readonly jobs?: Jobs;
  /** Tells the guard which picture files the art check passed, where this process can reach it. */
  readonly stampArt?: StampArt;
  /**
   * Keeps a new or moved pairing in the guard, where this process can reach it (the OS image):
   * the token then never leaves this process. Left out (a PC), the pairing goes back to shell main,
   * which is trusted with the keys anyway, in an adult's answer only.
   */
  readonly saveHome?: (pairing: Pairing) => Promise<void>;
  /** The Claude sign-in (session 23); left out, the sign-in ops aren't offered. */
  readonly claude?: ClaudeAccount;
  /**
   * Keeps a new sign-in in the guard (the OS image): it then never leaves this process except to
   * be stored. Left out (a PC), it goes back to shell main, in an adult's answer only.
   */
  readonly saveSignIn?: (credentials: string) => Promise<void>;
  /** For tests: how helpers are found (the real one broadcasts). */
  readonly discoverHome?: typeof discover;
}

const HOME_OPS = new Set([
  "home.discover",
  "home.pair",
  "home.status",
  "home.files",
  "home.piece",
  "home.fileDone",
  "make.route",
]);
const CLAUDE_OPS = new Set(["claude.start", "claude.code", "claude.cancel", "claude.signOut"]);
const MAKE_OPS = new Set([
  "make.questions",
  "make.design",
  "make.start",
  "make.poll",
  "make.piece",
  "make.cancel",
  "make.shots",
  "make.jobs",
  "make.drawing",
  "make.hero",
]);
const shortText = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length <= max;
const isHash = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const isId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9-]{1,60}$/.test(v);

function answersOf(v: unknown): { question: string; answer: string }[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 3) return null;
  const out: { question: string; answer: string }[] = [];
  for (const a of v) {
    if (!isRecord(a) || !shortText(a.question, 80) || !shortText(a.answer, 30)) return null;
    out.push({ question: a.question, answer: a.answer });
  }
  return out;
}

/** Fingerprints are hashes only; anything else in them is dropped, and there are at most 200. */
function fingerprintsOf(v: unknown): Fingerprint[] {
  if (!Array.isArray(v)) return [];
  const hashes = (x: unknown) =>
    Array.isArray(x) ? x.filter((h): h is string => shortText(h, 16)).slice(0, 20000) : [];
  return v.slice(0, 200).flatMap((f): Fingerprint[] => {
    if (!isRecord(f) || !shortText(f.id, 60) || !shortText(f.family, 30)) return [];
    const levels = isRecord(f.levels)
      ? Object.fromEntries(
          Object.entries(f.levels)
            .slice(0, 30)
            .map(([k, l]) => [k, hashes(l)]),
        )
      : {};
    return [
      {
        id: f.id,
        family: f.family,
        text: hashes(f.text),
        levels,
        signatures: hashes(f.signatures),
        entries: hashes(f.entries),
      },
    ];
  });
}

export type AiServer = (message: unknown) => Promise<AiResponse>;

export function serveAi(resolve: AiResolver, options: ServeOptions = {}): AiServer {
  const bad = (): AiResponse => ({ ok: false, message: "Not a valid request." });
  const jobs = options.jobs ?? createJobs();

  /** The package ops; null when the message is not valid. */
  async function make(message: Message, session: AiSession): Promise<unknown> {
    const { mode } = session;
    const tier = tierOf(message.tier);
    if (tier === null) return null;
    // the home PC is an adult's, experimentally: refused before anything else is read
    if (tier === "home") makerFor(session, tier);
    const maker = () => makerFor(session, tier);
    // the home PC runs the local profile, whatever was asked
    const profile =
      tier === "home" ? "local" : shortText(message.profile, 12) ? message.profile : undefined;
    switch (message.op) {
      case "make.questions": {
        if (!text(message.request)) return null;
        const qpick =
          message.pick === undefined ? undefined : gamePickSchema.safeParse(message.pick);
        if (qpick && !qpick.success) return null;
        return maker().questions(message.request, mode, profile, qpick?.data);
      }
      case "make.design": {
        const answers = answersOf(message.answers);
        if (!text(message.request) || !answers) return null;
        const previous =
          message.previous === undefined ? undefined : designSchema.safeParse(message.previous);
        if (previous && !previous.success) return null;
        const before =
          message.madeBefore === undefined
            ? undefined
            : madeBeforeListSchema.safeParse(message.madeBefore);
        if (before && !before.success) return null;
        const pick =
          message.pick === undefined ? undefined : gamePickSchema.safeParse(message.pick);
        if (pick && !pick.success) return null;
        return maker().design(message.request, mode, {
          ...(pick?.success ? { pick: pick.data } : {}),
          answers,
          ...(profile ? { profile } : {}),
          ...(previous?.success ? { previous: previous.data } : {}),
          ...(before?.success ? { madeBefore: before.data } : {}),
        });
      }
      case "make.start": {
        const design = designSchema.safeParse(message.design);
        if (!design.success) return null;
        const cp = message.checkpoint;
        // a checkpoint is the shell's copy of this mode's own build; one from another mode is
        // refused by the pipeline, and its package is checked again in full before it is ready
        if (cp !== undefined && (!isRecord(cp) || cp.v !== 1 || cp.mode !== mode)) return null;
        // a drawing that isn't one is refused rather than left out, so nobody waits for nothing
        const hero =
          message.hero === undefined
            ? undefined
            : readHero(message.hero, mode, session.drawings === true);
        if (message.hero !== undefined && !hero) return null;
        const job = {
          design: design.data,
          ...(hero ? { hero } : {}),
          ...(text(message.request) ? { request: message.request } : {}),
          ...(profile ? { profile } : {}),
          ...(typeof message.maxUsd === "number" && message.maxUsd > 0 && message.maxUsd <= 1000
            ? { maxUsd: message.maxUsd }
            : {}),
          ...(cp ? { checkpoint: cp as unknown as BuildCheckpoint } : {}),
          others: fingerprintsOf(message.others),
        };
        return { id: jobs.start(maker(), mode, job, options.stampArt, session.audience) };
      }
      case "make.poll":
        if (!isId(message.id) || typeof message.after !== "number") return null;
        return jobs.poll(message.id, mode, Math.floor(message.after), session.audience);
      case "make.piece":
        if (!isId(message.id) || !isHash(message.hash) || typeof message.from !== "number")
          return null;
        return jobs.piece(message.id, mode, message.hash, message.from);
      case "make.cancel":
        if (!isId(message.id)) return null;
        jobs.cancel(message.id, mode);
        return { cancelled: true };
      case "make.shots": {
        if (!isId(message.id) || typeof message.ticket !== "number") return null;
        const pictures =
          Array.isArray(message.pictures) &&
          message.pictures.length <= 8 &&
          message.pictures.every((p) => typeof p === "string" && p.length < 4_000_000)
            ? (message.pictures as string[])
            : null;
        jobs.shots(message.id, mode, message.ticket, pictures);
        return { received: true };
      }
      case "make.drawing": {
        const drawing = checkDrawing(message.drawing);
        if (!drawing) return null;
        if (!session.drawings)
          throw new AiError("blocked", "A grown-up can turn this on in the settings.");
        const seen = await maker().drawing(drawing, mode);
        return {
          ok: seen.fault === undefined,
          ...(seen.fault === undefined ? {} : { message: kindWords(seen.fault) }),
          ...(seen.what ? { what: seen.what } : {}),
          ...(seen.joints ? { joints: seen.joints } : {}),
        };
      }
      case "make.hero": {
        const hero = readHero(message.hero, mode, session.drawings === true);
        const design = designSchema.safeParse(message.design);
        const files = readHeroFiles(message);
        if (!hero || !design.success || !files) return null;
        const others = Array.isArray(message.others) ? message.others.slice(0, 300) : [];
        if (!others.every(isHash)) return null;
        const stamps: ArtStamp[] = [];
        const out = await maker().hero(hero, mode, {
          design: design.data,
          files,
          others,
          onChecked: options.stampArt ?? (async (s) => void stamps.push(s)),
        });
        return { ...out, ...(stamps.length ? { stamps } : {}) };
      }
      case "make.jobs":
        return { jobs: jobs.list(mode) };
    }
    return null;
  }

  /** The home PC as an adult sees it, finding it again if its address changed. */
  async function reachHome(session: AiSession): Promise<{
    readonly state: string;
    readonly name?: string;
    readonly address?: string;
    readonly model?: string;
    readonly pairing?: Pairing;
  }> {
    const p = session.home;
    if (!p) return { state: "none" };
    const answer = (s: Awaited<ReturnType<typeof helperStatus>>, moved?: Pairing) => ({
      state: s.state,
      name: s.name,
      address: `${(moved ?? p).addresses[0]}:${p.port}`,
      ...(s.model ? { model: s.model.base } : {}),
      ...(moved && !options.saveHome ? { pairing: moved } : {}),
    });
    try {
      return answer(await helperStatus(p));
    } catch (e) {
      if (!(e instanceof HomeLinkError) || e.kind !== "unreachable" || session.mode !== "adult")
        return { state: e instanceof HomeLinkError && e.kind === "refused" ? "refused" : "away" };
    }
    // DHCP may have moved it: only a reply with the same id, then still the pinned certificate
    const found = await (options.discoverHome ?? discover)({ waitMs: 2000 }).catch(() => []);
    for (const f of found.filter((x) => x.id === p.helperId)) {
      const moved: Pairing = {
        ...p,
        port: f.port,
        addresses: [f.address, ...p.addresses.filter((a) => a !== f.address)].slice(0, 4),
      };
      try {
        const s = await helperStatus(moved);
        await options.saveHome?.(moved);
        return answer(s, moved);
      } catch {
        /* not it after all */
      }
    }
    return { state: "away" };
  }

  /** Where each paired PC was last reached, when it moved (a PC keeps that only now and then). */
  const movedTo = new Map<string, Pairing>();
  async function offered<T>(session: AiSession, run: (p: Pairing) => Promise<T>): Promise<T> {
    const paired = session.home;
    if (!paired) throw new AiError("provider-down", "No home PC is paired.");
    const current = () => {
      const moved = movedTo.get(paired.helperId);
      return moved && moved.token === paired.token ? moved : paired;
    };
    const failed = (e: unknown): never => {
      if (!(e instanceof HomeLinkError)) throw e;
      throw new AiError(
        e.kind === "unreachable" ? "provider-down" : "refused",
        e.kind === "unreachable" ? "That PC didn't answer." : `${e.message}.`,
      );
    };
    try {
      return await run(current());
    } catch (e) {
      if (!(e instanceof HomeLinkError) || e.kind !== "unreachable") return failed(e);
      const found = await reachHome(session);
      if (found.pairing) movedTo.set(paired.helperId, found.pairing);
      return run(current()).catch(failed);
    }
  }

  /** Pairing and the route: the first three are an adult's alone, whatever the message says. */
  async function homeOp(message: Message, session: AiSession): Promise<unknown> {
    const adult = session.mode === "adult";
    if (message.op === "make.route") {
      const online = options.status?.().online ?? true;
      const cloud = session.cloud && online;
      // a kid's game is never made on the home PC (experimental, adults only), and a kid's app
      // learns nothing about it: no name, address or model
      if (!adult) return { cloud, home: false };
      // an adult sees the PC as it is (Forge Home does more than make games); whether games are
      // made there is the experimental switch, `builds`
      return { cloud, home: await reachHome(session), builds: session.route.homeBuilds };
    }
    if (!adult) throw new AiError("blocked", "Only a grown-up can set up the home PC.");
    switch (message.op) {
      case "home.discover": {
        const found = await (options.discoverHome ?? discover)({ waitMs: 2000 });
        return {
          found: found.map((f) => ({ id: f.id, name: f.name, address: f.address, port: f.port })),
        };
      }
      case "home.pair": {
        if (!shortText(message.address, 64) || !shortText(message.code, 12)) return null;
        const port =
          typeof message.port === "number" && Number.isInteger(message.port) ? message.port : 47630;
        if (port < 1 || port > 65535) return null;
        let p: Pairing;
        try {
          p = await pair({ host: message.address, port, code: message.code });
        } catch (e) {
          if (e instanceof HomeLinkError)
            throw new AiError(
              e.kind === "unreachable" ? "provider-down" : "refused",
              e.kind === "unreachable"
                ? "That PC didn't answer."
                : `That didn't work: ${e.message}.`,
            );
          throw e;
        }
        if (options.saveHome) {
          await options.saveHome(p);
          return { paired: viewPairing(p) };
        }
        return { paired: viewPairing(p), pairing: p };
      }
      case "home.status":
        return reachHome(session);
      // Session 20: the files offered on the PC. This service only passes them on, a piece at a
      // time, to the adult app that writes them; it keeps nothing.
      case "home.files":
        return offered(session, async (p) => ({ name: p.name, files: await listFiles(p) }));
      case "home.piece": {
        const { id, offset, length } = message;
        if (!isOfferId(id) || !Number.isSafeInteger(offset) || !Number.isSafeInteger(length))
          return null;
        return offered(session, async (p) => ({
          data: (await readPiece(p, id, offset as number, length as number)).toString("base64"),
        }));
      }
      case "home.fileDone": {
        const { id, ok } = message;
        if (!isOfferId(id)) return null;
        return offered(session, async (p) => {
          await reportDone(p, id, ok === true);
          return {};
        });
      }
    }
    return null;
  }

  /** Signing in and out of Claude: an adult's alone, whatever the message says. */
  async function claudeOp(message: Message, session: AiSession): Promise<unknown> {
    if (session.mode !== "adult") throw new AiError("blocked", "Only a grown-up can sign in.");
    const claude = options.claude;
    if (!claude) throw new AiError("provider-down", "Claude sign-in isn't available here.");
    try {
      switch (message.op) {
        case "claude.start":
          return await claude.start();
        case "claude.code": {
          if (!shortText(message.code, 600)) return null;
          const credentials = await claude.code(message.code);
          if (options.saveSignIn) {
            await options.saveSignIn(credentials);
            return {};
          }
          return { credentials };
        }
        case "claude.cancel":
          await claude.cancel();
          return {};
        case "claude.signOut":
          if (session.signIn) await claude.signOut(session.signIn);
          return {};
      }
      return null;
    } catch (e) {
      if (e instanceof SignInError) throw new AiError("refused", e.message);
      throw e;
    }
  }

  async function run(message: Message): Promise<AiResponse> {
    if (message.op === "status")
      return { ok: true, result: options.status?.() ?? { online: true } };
    // our own code and no account: what a drawing looks like cleaned up, and its files' names
    if (message.op === "make.drawn") {
      const drawing = checkDrawing(message.drawing);
      try {
        return drawing ? { ok: true, result: await drawnFiles(drawing) } : bad();
      } catch {
        return bad();
      }
    }
    const isMake = typeof message.op === "string" && MAKE_OPS.has(message.op);
    const isHome = typeof message.op === "string" && HOME_OPS.has(message.op);
    const isClaude = typeof message.op === "string" && CLAUDE_OPS.has(message.op);
    if (
      !isMake &&
      !isHome &&
      !isClaude &&
      message.op !== "plan" &&
      message.op !== "build" &&
      message.op !== "refine"
    )
      return bad();

    let session: AiSession | undefined;
    try {
      session = await resolve(message);
      if (isMake || isHome || isClaude) {
        const work = isMake ? make : isHome ? homeOp : claudeOp;
        const result = await work(message, session);
        return result === null ? bad() : { ok: true, result };
      }
      const { service, mode } = session;
      switch (message.op) {
        case "plan":
          if (!text(message.request)) return bad();
          return { ok: true, result: await service.plan(message.request, mode) };
        case "build": {
          const p = message.plan;
          if (!isRecord(p) || !text(p.template) || !text(p.title) || !text(p.summary)) return bad();
          const plan = {
            template: p.template,
            title: p.title,
            summary: p.summary,
            ...(isPlanStyle(p.style) ? { style: p.style } : {}),
            ...(text(p.styleNote) && p.styleNote.length <= 40 ? { styleNote: p.styleNote } : {}),
          };
          return { ok: true, result: await service.build(plan, mode) };
        }
        case "refine": {
          const checked = validateRecipe(message.recipe);
          if (!checked.ok || !text(message.request)) return bad();
          return {
            ok: true,
            result: await service.refine(checked.recipe, message.request, mode),
          };
        }
      }
      return bad();
    } catch (e) {
      const scrub = session?.scrub ?? ((t: string) => t);
      if (e instanceof Error && e.name === "AiError") {
        const { kind, cost } = e as Partial<AiError>;
        return {
          ok: false,
          kind: typeof kind === "string" ? kind : "refused",
          message: scrub(e.message),
          ...(cost ? { cost } : {}),
        };
      }
      // Anything unexpected says nothing about itself: a stack or a message could carry a key.
      return { ok: false, message: "The AI service had a problem." };
    }
  }

  return async (message) => (isRecord(message) ? run(message) : bad());
}

interface ParentPort {
  on(event: "message", listener: (event: { data: unknown }) => void): unknown;
  postMessage(message: unknown): void;
}

/**
 * Serves the app that started this process as a utility process (Electron's `utilityProcess`):
 * shell main is the parent and is trusted to say the mode and pass the keys with each call.
 * False when this process has no parent port, so it is not a utility process at all.
 */
export function serveParent(create?: CreateService): boolean {
  const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
  if (!port) return false;
  // a refreshed or ended sign-in goes back to the parent, which holds the stored one
  const claude = createClaudeAccount({
    baseDir: join(tmpdir(), "forge-signin"),
    required: false,
    changed: async (was, next) => port.postMessage({ event: "claude.changed", was, next }),
  });
  const server = serveAi(trustedResolver(create, undefined, claude), { claude });
  port.on("message", (event) => {
    const { id, message } = (event.data ?? {}) as { id?: unknown; message?: unknown };
    void server(message).then((response) => port.postMessage({ id, response }));
  });
  return true;
}

const isPlanStyle = (v: unknown): v is PlanStyle =>
  typeof v === "string" && (PLAN_STYLES as readonly string[]).includes(v);

/** The maker for a tier: the cloud's (the default) or the home PC's, each only where allowed. */
function makerFor(session: AiSession, tier: Tier | undefined): Maker {
  if (tier === "home") {
    if (session.mode !== "adult") throw new AiError("blocked", "Ask a grown-up.");
    if (!session.route.homeBuilds || !session.homeMaker)
      throw new AiError("provider-down", "No home PC is set up.");
    return session.homeMaker;
  }
  if (!session.maker)
    throw new AiError("provider-down", "This AI service can't make game packages.");
  if (!session.route.cloud) throw new AiError("provider-down", "The cloud is turned off.");
  return session.maker;
}
