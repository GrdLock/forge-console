/**
 * The shell's side of an AI service that runs in another process: the same `AiService` interface,
 * with each call sent as one message. Errors come back as the same typed `AiError`s.
 */
import type { AiService, AiServiceConfig } from "../service.ts";
import { AiError, type AiErrorKind, NO_COST } from "../types.ts";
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
  config: Pick<AiServiceConfig, "main" | "fallback" | "keys">,
): AiAccessData {
  const keys = {
    anthropic: config.keys.anthropic(),
    openai: config.keys.openai(),
    xai: config.keys.xai(),
    ollamaHost: config.keys.ollamaHost(),
  };
  return {
    main: config.main.id,
    fallback: config.fallback?.id ?? null,
    keys: Object.fromEntries(Object.entries(keys).filter(([, v]) => v !== undefined)),
  };
}

/** Game packages over the same channel (session 14): builds are jobs the shell polls. */
export interface RemoteMaker {
  questions(
    request: string,
    mode: unknown,
    profile?: string,
  ): Promise<{ questions: { question: string; options: string[] }[] }>;
  design(
    request: string,
    mode: unknown,
    options?: {
      answers?: readonly { question: string; answer: string }[];
      profile?: string;
      previous?: unknown;
    },
  ): Promise<{ design: unknown; plan: { title: string; summary: string; style: string } }>;
  start(
    mode: unknown,
    job: {
      design: unknown;
      request?: string;
      profile?: string;
      checkpoint?: unknown;
      others?: readonly unknown[];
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

export function remoteMaker(send: AiSend, extra?: () => Record<string, unknown>): RemoteMaker {
  const call = (message: Record<string, unknown>, mode: unknown) =>
    ask(send, { ...extra?.(), mode, ...message });
  return {
    questions: (request, mode, profile) =>
      call({ op: "make.questions", request, ...(profile ? { profile } : {}) }, mode) as never,
    design: (request, mode, options = {}) =>
      call({ op: "make.design", request, ...options }, mode) as never,
    start: (mode, job) => call({ op: "make.start", ...job }, mode) as never,
    poll: (mode, id, after) => call({ op: "make.poll", id, after }, mode) as never,
    cancel: async (mode, id) => void (await call({ op: "make.cancel", id }, mode)),
    shots: async (mode, id, ticket, pictures) =>
      void (await call({ op: "make.shots", id, ticket, pictures }, mode)),
    jobs: async (mode) => ((await call({ op: "make.jobs" }, mode)) as { jobs: [] }).jobs,
  };
}
