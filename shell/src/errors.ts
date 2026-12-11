import type { ErrorCode } from "./protocol.ts";

/** A refusal the launcher can show. The message is safe to display. */
export class ShellError extends Error {
  readonly code: ErrorCode;
  readonly kind: string | undefined;
  constructor(code: ErrorCode, message: string, kind?: string) {
    super(message);
    this.name = "ShellError";
    this.code = code;
    this.kind = kind;
  }
}

/** Read JSON from a store. Missing gives `undefined`; corrupt data gives `null` so callers can fail safe. */
export function parseJson(text: string | undefined): unknown | null | undefined {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
