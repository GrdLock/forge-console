/** Turn a provider choice and the keys into a runner. */
import type { KeySource } from "../keys.ts";
import { agentSdkRunner } from "../loop/agent-sdk-runner.ts";
import { messagesRunner } from "../loop/messages-runner.ts";
import type { Runner } from "../loop/runner.ts";
import { DEFAULT_CLAUDE_MODEL, claudeProvider } from "./claude.ts";
import { XAI_BASE_URL, ollamaBaseUrl, openAiCompatibleProvider } from "./openai-compatible.ts";
import { ProviderDownError } from "./types.ts";

export const PROVIDER_IDS = ["claude-subscription", "claude", "openai", "xai", "ollama"] as const;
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
};

export const isProviderId = (v: unknown): v is ProviderId =>
  (PROVIDER_IDS as readonly unknown[]).includes(v);

/** A runner for the choice, or ProviderDownError when its key or host is missing. */
export function createRunner(choice: ProviderChoice, keys: KeySource): Runner {
  const model = choice.model ?? DEFAULT_MODELS[choice.id];
  const missing = (what: string) => new ProviderDownError(`${choice.id} is not set up: no ${what}`);
  switch (choice.id) {
    case "claude-subscription":
      return agentSdkRunner(model ? { model } : {});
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
  }
}
