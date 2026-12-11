/**
 * AI accounts: which providers are main and fallback, the home PC host, and the API keys.
 * Keys are encrypted at rest with AES-256-GCM under the platform secret, held in memory only
 * after unlock, and handed out only through the KeySource given to the AI service. They are
 * never part of any response (the launcher sees only "key saved").
 */
import type { KeySource } from "@forge/ai-service";
import type { KeyValueStore, Platform } from "@forge/platform";
import { ShellError, isRecord, parseJson } from "./errors.ts";
import {
  type AccountsView,
  KEY_PROVIDERS,
  type KeyProvider,
  PROVIDERS,
  type ProviderName,
} from "./protocol.ts";

const KEYS = "keys";
const CHOICE = "accounts";
const MAX_KEY = 400;

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export interface Choice {
  main: ProviderName;
  fallback: ProviderName | null;
  ollamaHost: string;
}

export const DEFAULT_CHOICE: Choice = {
  main: "claude-subscription",
  fallback: null,
  ollamaHost: "",
};

const isProvider = (v: unknown): v is ProviderName => (PROVIDERS as readonly unknown[]).includes(v);
const isKeyProvider = (v: unknown): v is KeyProvider =>
  (KEY_PROVIDERS as readonly unknown[]).includes(v);

export interface Accounts {
  /** Load and decrypt saved keys into memory. Call once at start. */
  unlock(): Promise<void>;
  view(): AccountsView;
  choice(): Choice;
  setKey(provider: string, key: string): Promise<void>;
  clearKey(provider: string): Promise<void>;
  setChoice(main: string, fallback: string | null): Promise<void>;
  setOllamaHost(host: string): Promise<void>;
  /** For the AI service. Reads the live in-memory keys. */
  keySource(): KeySource;
  /** Text with any saved key removed, for error messages. */
  scrub(text: string): string;
}

export function createAccounts(store: KeyValueStore, platform: Pick<Platform, "secret">): Accounts {
  let keys: Partial<Record<KeyProvider, string>> = {};
  let choice: Choice = { ...DEFAULT_CHOICE };

  const cryptoKey = async () =>
    crypto.subtle.importKey("raw", (await platform.secret()) as BufferSource, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);

  async function persistKeys(): Promise<void> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(keys));
    const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cryptoKey(), plain);
    await store.set(KEYS, JSON.stringify({ v: 1, iv: b64(iv), data: b64(new Uint8Array(sealed)) }));
  }

  const persistChoice = () => store.set(CHOICE, JSON.stringify(choice));

  async function loadKeys(): Promise<Partial<Record<KeyProvider, string>>> {
    const raw = parseJson(await store.get(KEYS));
    if (!isRecord(raw) || typeof raw.iv !== "string" || typeof raw.data !== "string") return {};
    try {
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: unb64(raw.iv) as BufferSource },
        await cryptoKey(),
        unb64(raw.data) as BufferSource,
      );
      const parsed = JSON.parse(new TextDecoder().decode(plain)) as unknown;
      const out: Partial<Record<KeyProvider, string>> = {};
      if (isRecord(parsed))
        for (const p of KEY_PROVIDERS) {
          const v = parsed[p];
          if (typeof v === "string" && v) out[p] = v;
        }
      return out;
    } catch {
      return {}; // Wrong secret or damaged data: no keys, never a crash.
    }
  }

  function loadChoice(raw: unknown): Choice {
    if (!isRecord(raw)) return { ...DEFAULT_CHOICE };
    return {
      main: isProvider(raw.main) ? raw.main : DEFAULT_CHOICE.main,
      fallback: isProvider(raw.fallback) ? raw.fallback : null,
      ollamaHost: typeof raw.ollamaHost === "string" ? raw.ollamaHost : "",
    };
  }

  const keyFor = (p: KeyProvider) => (keys[p]?.trim() ? keys[p]!.trim() : undefined);

  return {
    async unlock() {
      keys = await loadKeys();
      choice = loadChoice(parseJson(await store.get(CHOICE)));
    },
    choice: () => ({ ...choice }),
    view: () => ({
      providers: PROVIDERS.map((id) => ({
        id,
        needsKey: isKeyProvider(id),
        keySaved: isKeyProvider(id) && keyFor(id) !== undefined,
      })),
      main: choice.main,
      fallback: choice.fallback,
      ollamaHost: choice.ollamaHost,
    }),
    async setKey(provider, key) {
      if (!isKeyProvider(provider))
        throw new ShellError("invalid", "That provider has no API key.");
      const k = typeof key === "string" ? key.trim() : "";
      if (!k || k.length > MAX_KEY || /\s/.test(k))
        throw new ShellError("invalid", "That key doesn't look right.");
      keys = { ...keys, [provider]: k };
      await persistKeys();
    },
    async clearKey(provider) {
      if (!isKeyProvider(provider))
        throw new ShellError("invalid", "That provider has no API key.");
      keys = Object.fromEntries(Object.entries(keys).filter(([p]) => p !== provider));
      await persistKeys();
    },
    async setChoice(main, fallback) {
      if (!isProvider(main) || (fallback !== null && !isProvider(fallback)))
        throw new ShellError("invalid", "Unknown provider.");
      choice = { ...choice, main, fallback: fallback === main ? null : fallback };
      await persistChoice();
    },
    async setOllamaHost(host) {
      const h = typeof host === "string" ? host.trim() : "";
      if (h && !/^https?:\/\/[\w.-]+(:\d{1,5})?\/?$/.test(h))
        throw new ShellError("invalid", "The host should look like http://192.168.1.20:11434");
      choice = { ...choice, ollamaHost: h };
      await persistChoice();
    },
    keySource: () => ({
      anthropic: () => keyFor("claude"),
      openai: () => keyFor("openai"),
      xai: () => keyFor("xai"),
      ollamaHost: () => (choice.ollamaHost ? choice.ollamaHost : undefined),
    }),
    scrub(text) {
      let out = text;
      for (const k of Object.values(keys)) if (k) out = out.split(k).join("[key]");
      return out;
    },
  };
}
