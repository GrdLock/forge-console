/** Turn a provider choice and the keys into a runner. */
import type { KeySource } from "../keys.ts";
import { agentSdkRunner } from "../loop/agent-sdk-runner.ts";
import { messagesRunner } from "../loop/messages-runner.ts";
import type { Runner } from "../loop/runner.ts";
import { DEFAULT_CLAUDE_MODEL, claudeProvider } from "./claude.ts";
import { homeProvider } from "./home.ts";
import { XAI_BASE_URL, ollamaBaseUrl, openAiCompatibleProvider } from "./openai-compatible.ts";
import { ProviderDownError } from "./types.ts";

export const PROVIDER_IDS = [
  "claude-subscription",
  "claude",
  "openai",
  "xai",
  "ollama",
  /** The paired Forge Home helper (session 19): chosen by the route, never on the accounts screen. */
  "home-pc",
] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export interface ProviderChoice {
  readonly id: ProviderId;
  /** Leave out for the provider's default. */
  readonly model?: string;
}

/** Default models, checked 2026-12-10. Override per device in the AI accounts settings. */
export const DEFAULT_MODELS: Readonly<Record<ProviderId, string | undefined>> = {
  "claude-subscription": undefined, // the account's default
  claude: DEFAULT_CLAUDE_MODEL,
  openai: "gpt-5.2",
  xai: "grok-4",
  ollama: "qwen3:32b",
  "home-pc": "default", // whatever model the helper serves
};

/** Providers on the internet. `FORGE_NO_CLOUD=1` refuses them all (the offline proof). */
export const CLOUD_IDS: readonly ProviderId[] = ["claude-subscription", "claude", "openai", "xai"];
export const isCloud = (id: ProviderId): boolean => CLOUD_IDS.includes(id);
export const cloudOff = (env: Readonly<Record<string, string | undefined>> = process.env) =>
  env.FORGE_NO_CLOUD === "1";

export const isProviderId = (v: unknown): v is ProviderId =>
  (PROVIDER_IDS as readonly unknown[]).includes(v);

/** A runner for the choice, or ProviderDownError when its key or host is missing. */
export function createRunner(choice: ProviderChoice, keys: KeySource): Runner {
  const model = choice.model ?? DEFAULT_MODELS[choice.id];
  const missing = (what: string) => new ProviderDownError(`${choice.id} is not set up: no ${what}`);
  if (isCloud(choice.id) && cloudOff()) throw new ProviderDownError("cloud is off");
  switch (choice.id) {
    case "claude-subscription": {
      const login = keys.claude?.();
      return agentSdkRunner({ ...(model ? { model } : {}), ...(login ? { login } : {}) });
    }
    case "claude": {
      const apiKey = keys.anthropic();
      if (!apiKey) throw missing("Claude API key");
      return messagesRunner(claudeProvider({ apiKey, ...(model ? { model } : {}) }));
    }
    case "openai": {
      const apiKey = keys.openai();
      if (!apiKey) throw missing("OpenAI API key");
      return messagesRunner(openAiCompatibleProvider({ id: "openai", apiKey, model: model! }));
    }
    case "xai": {
      const apiKey = keys.xai();
      if (!apiKey) throw missing("xAI API key");
      return messagesRunner(
        openAiCompatibleProvider({ id: "xai", apiKey, model: model!, baseURL: XAI_BASE_URL }),
      );
    }
    case "ollama": {
      const host = keys.ollamaHost();
      if (!host) throw missing("Ollama host");
      return messagesRunner(
        openAiCompatibleProvider({
          id: "ollama",
          apiKey: "ollama", // Ollama ignores it, the SDK needs one
          model: model!,
          baseURL: ollamaBaseUrl(host),
        }),
      );
    }
    case "home-pc": {
      const pairing = keys.home?.();
      if (!pairing) throw missing("paired home PC");
      return messagesRunner(homeProvider(pairing, model));
    }
  }
}
