/**
 * The home PC (session 19): the Forge Home helper's model, reached only over TLS pinned to the
 * certificate learned at pairing, with the device's token. The helper speaks the OpenAI chat API,
 * so this is the OpenAI-style adapter with a fetch that can reach nothing but the paired helper.
 */
import OpenAI from "openai";
import { MAX_CHAT_ANSWER_BYTES, type Pairing, helperBaseUrl, pinnedFetch } from "@forge/home-link";
import { openAiCompatibleProvider } from "./openai-compatible.ts";
import type { Provider } from "./types.ts";

/** A local model on a 10 GB card writes slowly: one answer may take minutes. */
export const HOME_TIMEOUT_MS = 15 * 60 * 1000;

export function homeProvider(
  p: Pairing,
  model = "default",
  options: { readonly timeoutMs?: number } = {},
): Provider {
  const timeoutMs = options.timeoutMs ?? HOME_TIMEOUT_MS;
  const client = new OpenAI({
    apiKey: p.token,
    baseURL: helperBaseUrl(p),
    fetch: pinnedFetch(p, { maxBytes: MAX_CHAT_ANSWER_BYTES, timeoutMs }),
    // the helper runs one request at a time; a retry would only queue behind itself
    maxRetries: 0,
    timeout: timeoutMs,
  });
  return openAiCompatibleProvider({ id: "home-pc", apiKey: p.token, model, client });
}
