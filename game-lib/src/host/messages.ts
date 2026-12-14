/**
 * The messages between the page and the game's worker. Each side checks what arrives: a
 * message of an unknown type or shape is dropped and counted as a fault.
 */
import type { PadState } from "../core/input.ts";
import { cleanPad } from "../core/input.ts";
import type { FrameScene, LevelScene } from "../scene/protocol.ts";
import type { FrameScene3D, LevelScene3D } from "../scene/protocol3d.ts";

export interface AssistSettings {
  /** The bot's route check: nothing hurts the player. */
  readonly invulnerable: boolean;
}

export interface StartMessage {
  readonly type: "start";
  /** `game.js`: the compiled module table. */
  readonly code: string;
  /** Module paths, in the order of the table. */
  readonly modules: readonly string[];
  readonly entry: string;
  readonly family: string;
  /** Data files by path. */
  readonly data: Readonly<Record<string, unknown>>;
  /** Which data path has which schema, so the runtime can find them. */
  readonly schemas: Readonly<Record<string, string>>;
  /** The text keys only: the worker never needs the words. */
  readonly textKeys: readonly string[];
  /** How many characters each text has (a line typing in needs to know when it is whole). */
  readonly textLengths?: Readonly<Record<string, number>>;
  readonly save: unknown;
  readonly seed: number;
  readonly assist: AssistSettings;
  /** Play the game's gentle setting (kid mode always does, session 13c). */
  readonly gentle?: boolean;
  /** The page wants the test interface (dev builds in adult mode only). */
  readonly test: boolean;
  readonly maxSaveBytes: number;
}

export type PageMessage =
  | StartMessage
  | { readonly type: "input"; readonly seq: number; readonly pad: PadState }
  | { readonly type: "pause" }
  | { readonly type: "resume" }
  | { readonly type: "test"; readonly id: number; readonly call: string; readonly args: unknown[] };

export type WorkerMessage =
  | { readonly type: "ready" }
  | {
      readonly type: "level";
      readonly scene: LevelScene | LevelScene3D;
      /** How long the worker's step took, building this level (for the dev log). */
      readonly ms?: number;
    }
  | {
      readonly type: "frame";
      readonly seq: number;
      readonly scene: FrameScene | FrameScene3D;
      readonly stepMs: { readonly mean: number; readonly max: number };
    }
  | { readonly type: "save"; readonly data: unknown }
  | { readonly type: "exit"; readonly reason: "quit" }
  | {
      readonly type: "stopped";
      readonly reason: "error" | "slow";
      /** The step time that stopped a slow game (for the dev log). */
      readonly ms?: number;
    }
  | {
      readonly type: "testResult";
      readonly id: number;
      readonly value?: unknown;
      readonly error?: string;
    };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** What the page accepts from the worker, or null. The scenes inside are checked separately. */
export function parseWorkerMessage(raw: unknown): WorkerMessage | null {
  if (!isRecord(raw) || typeof raw.type !== "string") return null;
  switch (raw.type) {
    case "ready":
      return { type: "ready" };
    case "level":
      return isRecord(raw.scene)
        ? {
            type: "level",
            scene: raw.scene as unknown as LevelScene | LevelScene3D,
            ...(typeof raw.ms === "number" ? { ms: raw.ms } : {}),
          }
        : null;
    case "frame":
      return isRecord(raw.scene) && typeof raw.seq === "number"
        ? {
            type: "frame",
            seq: raw.seq,
            scene: raw.scene as unknown as FrameScene | FrameScene3D,
            stepMs: isRecord(raw.stepMs)
              ? { mean: Number(raw.stepMs.mean) || 0, max: Number(raw.stepMs.max) || 0 }
              : { mean: 0, max: 0 },
          }
        : null;
    case "save":
      return { type: "save", data: raw.data };
    case "exit":
      return { type: "exit", reason: "quit" };
    case "stopped":
      return {
        type: "stopped",
        reason: raw.reason === "slow" ? "slow" : "error",
        ...(typeof raw.ms === "number" ? { ms: raw.ms } : {}),
      };
    case "testResult":
      return typeof raw.id === "number"
        ? {
            type: "testResult",
            id: raw.id,
            value: raw.value,
            ...(typeof raw.error === "string" ? { error: raw.error } : {}),
          }
        : null;
    default:
      return null;
  }
}

/** What the worker accepts from the page, or null. */
export function parsePageMessage(raw: unknown): PageMessage | null {
  if (!isRecord(raw) || typeof raw.type !== "string") return null;
  switch (raw.type) {
    case "start": {
      const ok =
        typeof raw.code === "string" &&
        Array.isArray(raw.modules) &&
        raw.modules.every((m) => typeof m === "string") &&
        typeof raw.entry === "string" &&
        typeof raw.family === "string" &&
        isRecord(raw.data) &&
        isRecord(raw.schemas) &&
        Array.isArray(raw.textKeys) &&
        typeof raw.seed === "number" &&
        isRecord(raw.assist) &&
        typeof raw.maxSaveBytes === "number";
      return ok
        ? ({
            type: "start",
            code: raw.code,
            modules: raw.modules,
            entry: raw.entry,
            family: raw.family,
            data: raw.data,
            schemas: raw.schemas,
            textKeys: raw.textKeys,
            ...(isRecord(raw.textLengths) ? { textLengths: cleanLengths(raw.textLengths) } : {}),
            save: raw.save ?? null,
            seed: raw.seed,
            assist: { invulnerable: (raw.assist as Record<string, unknown>).invulnerable === true },
            gentle: raw.gentle === true,
            test: raw.test === true,
            maxSaveBytes: raw.maxSaveBytes,
          } as StartMessage)
        : null;
    }
    case "input":
      return typeof raw.seq === "number"
        ? { type: "input", seq: raw.seq, pad: cleanPad(raw.pad) }
        : null;
    case "pause":
      return { type: "pause" };
    case "resume":
      return { type: "resume" };
    case "test":
      return typeof raw.id === "number" && typeof raw.call === "string" && Array.isArray(raw.args)
        ? { type: "test", id: raw.id, call: raw.call, args: raw.args }
        : null;
    default:
      return null;
  }
}

function cleanLengths(raw: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw).slice(0, 2000))
    if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 2000) out[k] = v;
  return out;
}
