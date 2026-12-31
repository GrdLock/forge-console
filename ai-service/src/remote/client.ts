/**
 * The shell's side of an AI service that runs in another process: the same `AiService` interface,
 * with each call sent as one message. Errors come back as the same typed `AiError`s.
 */
import type { AiService, AiServiceConfig } from "../service.ts";
import { AiError, type AiErrorKind, NO_COST } from "../types.ts";
import type { Drawing, HeroPatch } from "@forge/game-lib";
import type { AiAccessData, AiSend, AiStatus } from "./protocol.ts";

const KINDS: readonly AiErrorKind[] = [
  "blocked",
  "provider-down",
  "invalid-after-retries",
  "over-budget",
  "refused",
];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

async function ask(send: AiSend, message: Record<string, unknown>): Promise<unknown> {
  let answer: unknown;
  try {
    answer = await send(message);
  } catch {
    throw new AiError("provider-down", "The AI service is not running.");
  }
  if (isRecord(answer) && answer.ok === true && isRecord(answer.result)) return answer.result;
  if (isRecord(answer) && answer.ok === false && typeof answer.message === "string") {
    if (KINDS.includes(answer.kind as AiErrorKind))
      throw new AiError(
        answer.kind as AiErrorKind,
        answer.message,
        isRecord(answer.cost) ? (answer.cost as unknown as AiError["cost"]) : NO_COST,
      );
    throw new Error(answer.message);
  }
  throw new AiError("provider-down", "The AI service gave no usable answer.");
}

/**
 * `extra` adds fields to every message. Only a parent process that the service trusts uses it
 * (the mode is added per call; `extra` carries the provider choice and keys). A client on a
 * socket passes nothing: the service already knows who it is talking to.
 */
export function remoteAi(send: AiSend, extra?: () => Record<string, unknown>): AiService {
  const call = (message: Record<string, unknown>, mode: unknown) =>
    ask(send, { ...extra?.(), mode, ...message });
  return {
    plan: (request, mode) => call({ op: "plan", request }, mode) as ReturnType<AiService["plan"]>,
    build: (plan, mode) => call({ op: "build", plan }, mode) as ReturnType<AiService["build"]>,
    refine: (recipe, request, mode) =>
      call({ op: "refine", recipe, request }, mode) as ReturnType<AiService["refine"]>,
  };
}

/** Whether the service is there and has a network. Any doubt is offline. */
export async function remoteAiStatus(send: AiSend): Promise<AiStatus> {
  try {
    const result = await ask(send, { op: "status" });
    return { online: isRecord(result) && result.online === true };
  } catch {
    return { online: false };
  }
}

/** Provider choice and keys as plain data, for a parent process to pass to its own AI service. */
export function accessDataOf(
  config: Pick<AiServiceConfig, "main" | "fallback" | "keys"> & {
    readonly kidDrawings?: boolean;
    /** The active child's levels and age band; never a name or id. */
    readonly kidLevels?: { readonly levels: Record<string, number>; readonly band: string };
    /** The adult's route setting (session 19). */
    readonly route?: AiAccessData["route"];
    /** The stored Claude sign-in (session 23). */
    readonly claudeSignIn?: string;
  },
): AiAccessData {
  const keys = {
    anthropic: config.keys.anthropic(),
    openai: config.keys.openai(),
    xai: config.keys.xai(),
    ollamaHost: config.keys.ollamaHost(),
    home: config.keys.home?.(),
    claudeSignIn: config.claudeSignIn,
  };
  return {
    main: config.main.id,
    fallback: config.fallback?.id ?? null,
    ...(config.kidDrawings === true ? { kidDrawings: true } : {}),
    ...(config.kidLevels ? { kidLevels: config.kidLevels } : {}),
    ...(config.route ? { route: config.route } : {}),
    keys: Object.fromEntries(Object.entries(keys).filter(([, v]) => v !== undefined)),
  };
}

/** Game packages over the same channel (session 14): builds are jobs the shell polls. */
export interface RemoteMaker {
  questions(
    request: string,
    mode: unknown,
    profile?: string,
    /** What the player chose first (2D or 3D, the kind of game, a look). */
    pick?: unknown,
    /** Where it runs (session 19): the cloud, the default, or the home PC. */
    tier?: "cloud" | "home",
  ): Promise<{ questions: { question: string; options: string[] }[] }>;
  design(
    request: string,
    mode: unknown,
    options?: {
      answers?: readonly { question: string; answer: string }[];
      profile?: string;
      previous?: unknown;
      /** Games already made in this mode (session 16). */
      madeBefore?: readonly unknown[];
      pick?: unknown;
      tier?: "cloud" | "home";
    },
  ): Promise<{ design: unknown; plan: { title: string; summary: string; style: string } }>;
  start(
    mode: unknown,
    job: {
      design: unknown;
      request?: string;
      profile?: string;
      /** The most the build may spend, in dollars. */
      maxUsd?: number;
      checkpoint?: unknown;
      others?: readonly unknown[];
      tier?: "cloud" | "home";
      hero?: HeroData;
    },
  ): Promise<{ id: string }>;
  poll(mode: unknown, id: string, after: number): Promise<JobPollData>;
  cancel(mode: unknown, id: string): Promise<void>;
  shots(
    mode: unknown,
    id: string,
    ticket: number,
    pictures: readonly string[] | null,
  ): Promise<void>;
  jobs(mode: unknown): Promise<{ id: string; state: string }[]>;
  /** A drawing cleaned up, and the files it makes when it is used as drawn. Offline. */
  drawn(drawing: Drawing): Promise<{ picture: string; hashes: string[] }>;
  /** Has a drawing looked at (and, for a child, checked). */
  drawing(mode: unknown, drawing: Drawing): Promise<DrawingAnswer>;
  /** The hero of a finished game changed to the drawing: only what changes comes back. */
  hero(
    mode: unknown,
    ask: {
      hero: HeroData;
      design: unknown;
      looks?: unknown;
      models?: unknown;
      /** Hashes of the picture files the game has already. */
      others?: readonly string[];
    },
  ): Promise<{ patch?: HeroPatch; why?: string; stamps?: JobPollData["stamps"] }>;
}

/** A drawing on its way to be a hero. */
export interface HeroData {
  readonly drawing: Drawing;
  readonly how: "drawn" | "match";
  readonly joints?: unknown;
  readonly what?: string;
  /** An adult let this drawing in by hand: it is used as drawn, unchecked, and not stamped. */
  readonly byHand?: boolean;
}
export interface DrawingAnswer {
  readonly ok: boolean;
  /** For a stopped drawing: kind words that say what to do. */
  readonly message?: string;
  readonly what?: string;
  readonly joints?: unknown;
}

/** A poll's answer as plain data (`JobPoll` in make/jobs.ts). */
export interface JobPollData {
  readonly id: string;
  readonly state: "running" | "ready" | "failed" | "cancelled";
  readonly events: readonly Record<string, unknown>[];
  readonly next: number;
  readonly checkpoint?: unknown;
  readonly needShots?: {
    readonly ticket: number;
    readonly bundle: unknown;
    readonly shots: readonly unknown[];
  };
  /**
   * Files the art check passed in this build, for the guard, where the shell holds the guard
   * itself (a PC). In the OS image the service tells the guard and this isn't here.
   */
  readonly stamps?: readonly {
    readonly checkVersion: number;
    readonly assets: string[];
    readonly with?: readonly string[];
  }[];
  /** The game so far (session 14b): how many of its levels it holds, and what the look check said. */
  readonly preview?: {
    readonly bundle: unknown;
    readonly levels: readonly string[];
    readonly of: number;
    readonly look: unknown;
  };
  readonly result?: { readonly bundle: unknown; readonly report: Record<string, unknown> };
  readonly error?: { readonly kind: string; readonly message: string };
}

/**
 * Puts a game's pictures back: they stay behind when it is sent, named by their hash, and are
 * asked for piece by piece. One that is missing or isn't what its name says is an error, so half a
 * game is never taken for a whole one. Pieces seen before are not asked for again.
 */
export async function gather(
  bundle: unknown,
  ask: (hash: string, from: number) => Promise<unknown>,
  held: Map<string, string>,
): Promise<unknown> {
  if (!isRecord(bundle) || !isRecord(bundle.pieces)) return bundle;
  const { pieces, ...rest } = bundle;
  const assets: Record<string, string> = isRecord(rest.assets)
    ? { ...(rest.assets as Record<string, string>) }
    : {};
  for (const [id, p] of Object.entries(pieces)) {
    if (!isRecord(p) || typeof p.hash !== "string" || typeof p.size !== "number")
      throw new AiError("invalid-after-retries", "The game came without its pictures.");
    let data = held.get(p.hash);
    if (data === undefined) {
      data = "";
      while (data.length < p.size) {
        const part = await ask(p.hash, data.length);
        if (!isRecord(part) || typeof part.data !== "string" || !part.data)
          throw new AiError("invalid-after-retries", "A picture went missing on the way.");
        data += part.data;
      }
      if (data.length !== p.size || (await sha256(data)) !== p.hash)
        throw new AiError("invalid-after-retries", "A picture was damaged on the way.");
      held.set(p.hash, data);
    }
    assets[id] = data;
  }
  return { ...rest, assets };
}

async function sha256(text: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function remoteMaker(send: AiSend, extra?: () => Record<string, unknown>): RemoteMaker {
  const call = (message: Record<string, unknown>, mode: unknown) =>
    ask(send, { ...extra?.(), mode, ...message });
  /** Pictures of each build so far, by hash; let go when the build ends. */
  const held = new Map<string, Map<string, string>>();
  const poll = async (mode: unknown, id: string, after: number): Promise<JobPollData> => {
    const p = (await call({ op: "make.poll", id, after }, mode)) as unknown as JobPollData;
    const mine = held.get(id) ?? new Map<string, string>();
    held.set(id, mine);
    const whole = <T extends { readonly bundle: unknown }>(
      v: T | undefined,
    ): Promise<T> | undefined =>
      v &&
      gather(v.bundle, (hash, from) => call({ op: "make.piece", id, hash, from }, mode), mine).then(
        (bundle) => ({ ...v, bundle }),
      );
    const [needShots, preview, result] = [
      await whole(p.needShots),
      await whole(p.preview),
      await whole(p.result),
    ];
    if (p.state !== "running") held.delete(id);
    return {
      ...p,
      ...(needShots ? { needShots } : {}),
      ...(preview ? { preview } : {}),
      ...(result ? { result } : {}),
    };
  };
  return {
    questions: (request, mode, profile, pick, tier) =>
      call(
        {
          op: "make.questions",
          request,
          ...(profile ? { profile } : {}),
          ...(pick ? { pick } : {}),
          ...(tier ? { tier } : {}),
        },
        mode,
      ) as never,
    design: (request, mode, options = {}) =>
      call({ op: "make.design", request, ...options }, mode) as never,
    start: (mode, job) => call({ op: "make.start", ...job }, mode) as never,
    poll,
    cancel: async (mode, id) => void (await call({ op: "make.cancel", id }, mode)),
    shots: async (mode, id, ticket, pictures) =>
      void (await call({ op: "make.shots", id, ticket, pictures }, mode)),
    drawn: (drawing) => call({ op: "make.drawn", drawing }, "kid") as never,
    drawing: (mode, drawing) => call({ op: "make.drawing", drawing }, mode) as never,
    hero: (mode, ask) => call({ op: "make.hero", ...ask }, mode) as never,
    jobs: async (mode) => ((await call({ op: "make.jobs" }, mode)) as { jobs: [] }).jobs,
  };
}

/** What can make a game now (session 19). A kid's app gets only the two yes-or-nos. */
export interface RouteNow {
  readonly cloud: boolean;
  readonly home:
    | boolean
    | {
        readonly state: string;
        readonly name?: string;
        readonly address?: string;
        readonly model?: string;
      };
  /** Adult answers: whether the experimental "make games on the home PC" switch is on. */
  readonly builds?: boolean;
  /** A moved pairing to keep, on a PC where shell main keeps it (adult answers only). */
  readonly pairing?: unknown;
}

/** The home PC (session 19): pairing is an adult's, and the AI service refuses it to a kid. */
export interface RemoteHome {
  route(mode: unknown): Promise<RouteNow>;
  discover(
    mode: unknown,
  ): Promise<{ found: { id: string; name: string; address: string; port: number }[] }>;
  /** `pairing` comes back only where shell main keeps it (a PC); the device's guard keeps its own. */
  pair(
    mode: unknown,
    ask: { address: string; port?: number; code: string },
  ): Promise<{ paired: { name: string; address: string; pairedAt: number }; pairing?: unknown }>;
  /** Session 20: the files the home PC offers, and pieces of them. Adults only, as pairing is. */
  files(mode: unknown): Promise<{ name: string; files: unknown }>;
  piece(mode: unknown, id: string, offset: number, length: number): Promise<Uint8Array>;
  fileDone(mode: unknown, id: string, ok: boolean): Promise<void>;
}

export function remoteHome(send: AiSend, extra?: () => Record<string, unknown>): RemoteHome {
  const call = (message: Record<string, unknown>, mode: unknown) =>
    ask(send, { ...extra?.(), mode, ...message });
  return {
    route: async (mode) => {
      const r = await call({ op: "make.route" }, mode);
      if (!isRecord(r)) throw new AiError("provider-down", "The AI service gave no route.");
      return r as unknown as RouteNow;
    },
    discover: (mode) => call({ op: "home.discover" }, mode) as never,
    pair: (mode, a) => call({ op: "home.pair", ...a }, mode) as never,
    files: (mode) => call({ op: "home.files" }, mode) as never,
    async piece(mode, id, offset, length) {
      const r = await call({ op: "home.piece", id, offset, length }, mode);
      if (!isRecord(r) || typeof r.data !== "string")
        throw new AiError("provider-down", "The AI service gave no file.");
      return Buffer.from(r.data, "base64");
    },
    async fileDone(mode, id, ok) {
      await call({ op: "home.fileDone", id, ok }, mode);
    },
  };
}

/** Signing in to Claude (session 23): an adult's, and the AI service refuses it to a kid. */
export interface RemoteClaude {
  start(mode: unknown): Promise<{ url: string }>;
  /** `credentials` comes back only where shell main keeps them (a PC). */
  code(mode: unknown, code: string): Promise<{ credentials?: string }>;
  cancel(mode: unknown): Promise<void>;
  signOut(mode: unknown): Promise<void>;
}

export function remoteClaude(send: AiSend, extra?: () => Record<string, unknown>): RemoteClaude {
  const call = async (message: Record<string, unknown>, mode: unknown) => {
    const r = await ask(send, { ...extra?.(), mode, ...message });
    if (!isRecord(r)) throw new AiError("provider-down", "The AI service gave no answer.");
    return r;
  };
  return {
    async start(mode) {
      const r = await call({ op: "claude.start" }, mode);
      if (typeof r.url !== "string")
        throw new AiError("provider-down", "Claude's sign-in didn't start.");
      return { url: r.url };
    },
    async code(mode, code) {
      const r = await call({ op: "claude.code", code }, mode);
      return typeof r.credentials === "string" ? { credentials: r.credentials } : {};
    },
    async cancel(mode) {
      await call({ op: "claude.cancel" }, mode);
    },
    async signOut(mode) {
      await call({ op: "claude.signOut" }, mode);
    },
  };
}
