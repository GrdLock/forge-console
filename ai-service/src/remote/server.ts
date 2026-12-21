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
import { checkLevels, clampToHard, STRICT } from "@forge/game-lib/content";
import type { Audience } from "../prompts/make.ts";
import { PLAN_STYLES, type PlanStyle } from "../style.ts";
import { validateRecipe } from "@forge/game-kit";
import type { KeySource } from "../keys.ts";
import { isProviderId } from "../providers/index.ts";
import { type AiService, type AiServiceConfig, createAiService } from "../service.ts";
import { AiError, type Mode, normalizeMode } from "../types.ts";
import type { AiResponse, AiStatus } from "./protocol.ts";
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
  /** Removes this session's keys from a text. */
  scrub(text: string): string;
}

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
  const keys: KeySource = {
    anthropic: () => anthropic,
    openai: () => openai,
    xai: () => xai,
    ollamaHost: () => ollamaHost,
  };
  const secrets = [anthropic, openai, xai].filter((s): s is string => s !== undefined);
  // the child's levels: held to the hard maximum, damaged or missing means Strict
  const audience: Audience | undefined = mode === "kid" ? audienceOf(raw.kidLevels) : undefined;
  const providers = {
    main: { id: raw.main },
    ...(isProviderId(raw.fallback) ? { fallback: { id: raw.fallback } } : {}),
    keys,
  };
  return {
    mode,
    service: create(providers),
    maker: createMakerFn(audience ? { ...providers, audience } : providers),
    ...(audience ? { audience } : {}),
    drawings: mode === "adult" || raw.kidDrawings === true,
    scrub: (t) => secrets.reduce((out, s) => out.split(s).join("[key]"), t),
  };
}

/** Mode and keys come with each message, from a parent that is allowed to say both. */
export function trustedResolver(
  create: CreateService = createAiService,
  createMakerFn?: CreateMaker,
): AiResolver {
  return (message) =>
    sessionFor(message.access, normalizeMode(message.mode), create, createMakerFn);
}

/** The mode is fixed (it is the socket's) and the keys are fetched; the message decides neither. */
export function fixedResolver(
  mode: Mode,
  access: () => Promise<unknown>,
  create: CreateService = createAiService,
  createMakerFn?: CreateMaker,
): AiResolver {
  return async () => {
    let raw: unknown;
    try {
      raw = await access();
    } catch {
      throw new AiError("provider-down", "The AI accounts could not be read.");
    }
    return sessionFor(raw, mode, create, createMakerFn);
  };
}

export interface ServeOptions {
  /** Can this process reach a network at all (the launcher's offline notice)? */
  readonly status?: () => AiStatus;
  /** The builds this server runs (one set per server). */
  readonly jobs?: Jobs;
  /** Tells the guard which picture files the art check passed, where this process can reach it. */
  readonly stampArt?: StampArt;
}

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
    const { maker, mode } = session;
    if (!maker) throw new AiError("provider-down", "This AI service can't make game packages.");
    const profile = shortText(message.profile, 12) ? message.profile : undefined;
    switch (message.op) {
      case "make.questions": {
        if (!text(message.request)) return null;
        const qpick =
          message.pick === undefined ? undefined : gamePickSchema.safeParse(message.pick);
        if (qpick && !qpick.success) return null;
        return maker.questions(message.request, mode, profile, qpick?.data);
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
        return maker.design(message.request, mode, {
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
        return { id: jobs.start(maker, mode, job, options.stampArt, session.audience) };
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
        const seen = await maker.drawing(drawing, mode);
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
        const out = await maker.hero(hero, mode, {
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
    if (!isMake && message.op !== "plan" && message.op !== "build" && message.op !== "refine")
      return bad();

    let session: AiSession | undefined;
    try {
      session = await resolve(message);
      if (isMake) {
        const result = await make(message, session);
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
  const server = serveAi(trustedResolver(create));
  port.on("message", (event) => {
    const { id, message } = (event.data ?? {}) as { id?: unknown; message?: unknown };
    void server(message).then((response) => port.postMessage({ id, response }));
  });
  return true;
}

const isPlanStyle = (v: unknown): v is PlanStyle =>
  typeof v === "string" && (PLAN_STYLES as readonly string[]).includes(v);
