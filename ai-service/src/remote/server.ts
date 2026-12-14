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
import { PLAN_STYLES, type PlanStyle } from "../style.ts";
import { validateRecipe } from "@forge/game-kit";
import type { KeySource } from "../keys.ts";
import { isProviderId } from "../providers/index.ts";
import { type AiService, type AiServiceConfig, createAiService } from "../service.ts";
import { AiError, type Mode, normalizeMode } from "../types.ts";
import type { AiResponse, AiStatus } from "./protocol.ts";

type Message = Record<string, unknown>;
const isRecord = (v: unknown): v is Message =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export interface AiSession {
  readonly service: AiService;
  readonly mode: Mode;
  /** Removes this session's keys from a text. */
  scrub(text: string): string;
}

export type AiResolver = (message: Message) => AiSession | Promise<AiSession>;
export type CreateService = (config: AiServiceConfig) => AiService;

const MAX_TEXT = 4000;
const text = (v: unknown): v is string => typeof v === "string" && v.length <= MAX_TEXT;
const optional = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

/** A session from provider choice and keys as data. Anything malformed is no usable provider. */
export function sessionFor(raw: unknown, mode: Mode, create: CreateService): AiSession {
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
  return {
    mode,
    service: create({
      main: { id: raw.main },
      ...(isProviderId(raw.fallback) ? { fallback: { id: raw.fallback } } : {}),
      keys,
    }),
    scrub: (t) => secrets.reduce((out, s) => out.split(s).join("[key]"), t),
  };
}

/** Mode and keys come with each message, from a parent that is allowed to say both. */
export function trustedResolver(create: CreateService = createAiService): AiResolver {
  return (message) => sessionFor(message.access, normalizeMode(message.mode), create);
}

/** The mode is fixed (it is the socket's) and the keys are fetched; the message decides neither. */
export function fixedResolver(
  mode: Mode,
  access: () => Promise<unknown>,
  create: CreateService = createAiService,
): AiResolver {
  return async () => {
    let raw: unknown;
    try {
      raw = await access();
    } catch {
      throw new AiError("provider-down", "The AI accounts could not be read.");
    }
    return sessionFor(raw, mode, create);
  };
}

export interface ServeOptions {
  /** Can this process reach a network at all (the launcher's offline notice)? */
  readonly status?: () => AiStatus;
}

export type AiServer = (message: unknown) => Promise<AiResponse>;

export function serveAi(resolve: AiResolver, options: ServeOptions = {}): AiServer {
  const bad = (): AiResponse => ({ ok: false, message: "Not a valid request." });

  async function run(message: Message): Promise<AiResponse> {
    if (message.op === "status")
      return { ok: true, result: options.status?.() ?? { online: true } };
    if (message.op !== "plan" && message.op !== "build" && message.op !== "refine") return bad();

    let session: AiSession | undefined;
    try {
      session = await resolve(message);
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
