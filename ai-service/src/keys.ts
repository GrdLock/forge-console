/**
 * Where provider keys come from. In development: the environment (.env, gitignored). On the
 * device: an encrypted store owned by this process (session 5, AI accounts screen). Keys are
 * only ever handed to their own provider; never log or print them.
 */
import type { ClaudeLogin } from "./signin/holder.ts";
import { readFileSync } from "node:fs";
import { type Pairing, parsePairing } from "@forge/home-link";

export interface KeySource {
  anthropic(): string | undefined;
  openai(): string | undefined;
  xai(): string | undefined;
  /** The home PC running Ollama, e.g. http://192.168.1.20:11434. Not a secret. */
  ollamaHost(): string | undefined;
  /** The paired home PC with its token (session 19), from the guard. Its token is a secret. */
  home?(): Pairing | undefined;
  /**
   * Forge's Claude sign-in (session 23). Undefined: none of Forge's, so the machine's own Claude
   * Code login serves where there is one.
   */
  claude?(): ClaudeLogin | undefined;
}

const nonEmpty = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

export function envKeys(
  env: Readonly<Record<string, string | undefined>> = process.env,
): KeySource {
  return {
    anthropic: () => nonEmpty(env.ANTHROPIC_API_KEY),
    openai: () => nonEmpty(env.OPENAI_API_KEY),
    xai: () => nonEmpty(env.XAI_API_KEY),
    ollamaHost: () => nonEmpty(env.OLLAMA_HOST),
    // dev runs and the shoot-out: a pairing saved as JSON (gitignored, under .forge/)
    home: () => {
      const path = nonEmpty(env.FORGE_HOME_PAIRING);
      if (!path) return undefined;
      try {
        return parsePairing(JSON.parse(readFileSync(path, "utf8"))) ?? undefined;
      } catch {
        return undefined;
      }
    },
  };
}
