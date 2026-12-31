/**
 * Claude Code's own credential file (`.credentials.json`), treated as opaque: it is only ever
 * stored, handed back to the program, and checked for whether it still holds tokens. A refresh
 * that Anthropic rejects leaves the file with blank tokens; that is an ended sign-in, never a
 * new one. Nothing here is ever logged or put in an error.
 */
import { createHash } from "node:crypto";

export const CREDENTIALS_FILE = ".credentials.json";
export const MAX_CREDENTIALS = 16_000;

export type CredentialState = "ok" | "ended" | "invalid";

export function credentialState(text: unknown): CredentialState {
  if (typeof text !== "string" || !text || text.length > MAX_CREDENTIALS) return "invalid";
  try {
    const oauth = (JSON.parse(text) as { claudeAiOauth?: Record<string, unknown> }).claudeAiOauth;
    if (typeof oauth !== "object" || oauth === null) return "invalid";
    const { accessToken, refreshToken } = oauth;
    if (typeof accessToken !== "string" || typeof refreshToken !== "string") return "invalid";
    return accessToken && refreshToken ? "ok" : "ended";
  } catch {
    return "invalid";
  }
}

/** Says which stored credential something came from, without carrying it. */
export const credentialHash = (text: string): string =>
  createHash("sha256").update(text).digest("hex");
