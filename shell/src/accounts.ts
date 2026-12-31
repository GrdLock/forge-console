/**
 * AI accounts: which providers are main and fallback, the home PC host, and the API keys.
 * Keys are encrypted at rest with AES-256-GCM under the platform secret, held in memory only
 * after unlock, and handed out only through the KeySource given to the AI service. They are
 * never part of any response (the launcher sees only "key saved").
 *
 * The paired home PC (session 19) is kept the same way: its token is a key like the others, and
 * the launcher sees only the PC's name, address and when it was paired.
 *
 * So is the Claude sign-in (session 23): Claude Code's own credential file, sealed, handed only
 * towards the AI service. The launcher sees "signed in", "ended" or neither.
 */
import type { KeySource } from "@forge/ai-service";
import type { KeyValueStore, Platform } from "@forge/platform";
import { type Pairing, type PairingView, parsePairing, viewPairing } from "@forge/home-link";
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
const HOME = "home";
const MAX_KEY = 400;
const SIGN_IN = "claude-signin";
const MAX_SIGN_IN = 16_000;

/** A credential file that still holds its tokens. */
function isSignIn(v: unknown): v is string {
  if (typeof v !== "string" || v.length > MAX_SIGN_IN) return false;
  const oauth = (parseJson(v) as { claudeAiOauth?: unknown } | undefined)?.claudeAiOauth;
  return (
    isRecord(oauth) &&
    typeof oauth.accessToken === "string" &&
    oauth.accessToken !== "" &&
    typeof oauth.refreshToken === "string" &&
    oauth.refreshToken !== ""
  );
}

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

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
  /** The paired home PC as the launcher may see it, or null. */
  homeView(): PairingView | null;
  /** Keeps a pairing (checked; anything that isn't one is refused). */
  saveHome(pairing: unknown): Promise<void>;
  forgetHome(): Promise<void>;
  /** Keeps a new Claude sign-in (anything that isn't one is refused). */
  saveSignIn(credentials: unknown): Promise<void>;
  /**
   * A refreshed credential, or null for one that has ended: taken only if the stored one is still
   * the one it came from (`was` is its SHA-256), so a sign-out is never undone.
   */
  updateSignIn(was: string, next: string | null): Promise<void>;
  forgetSignIn(): Promise<void>;
  /** The stored credential, for the AI service only. */
  signIn(): string | undefined;
  /** For the AI service. Reads the live in-memory keys. */
  keySource(): KeySource;
  /** Text with any saved key removed, for error messages. */
  scrub(text: string): string;
}

export function createAccounts(store: KeyValueStore, platform: Pick<Platform, "secret">): Accounts {
  let keys: Partial<Record<KeyProvider, string>> = {};
  let choice: Choice = { ...DEFAULT_CHOICE };
  let home: Pairing | undefined;
  let signIn: { credentials?: string; ended?: boolean } | undefined;

  async function keepSignIn(next: typeof signIn): Promise<void> {
    signIn = next;
    if (next) await seal(SIGN_IN, next);
    else await store.delete(SIGN_IN);
  }
  // one change at a time: a refresh and a sign-out must not cross
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const out = queue.then(run, run);
    queue = out.catch(() => undefined);
    return out;
  };

  const cryptoKey = async () =>
    crypto.subtle.importKey("raw", (await platform.secret()) as BufferSource, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);

  async function seal(key: string, value: unknown): Promise<void> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(value));
    const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cryptoKey(), plain);
    await store.set(key, JSON.stringify({ v: 1, iv: b64(iv), data: b64(new Uint8Array(sealed)) }));
  }

  /** What was sealed under `key`, or undefined when it can't be read (never a crash). */
  async function unseal(key: string): Promise<unknown> {
    const raw = parseJson(await store.get(key));
    if (!isRecord(raw) || typeof raw.iv !== "string" || typeof raw.data !== "string")
      return undefined;
    try {
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: unb64(raw.iv) as BufferSource },
        await cryptoKey(),
        unb64(raw.data) as BufferSource,
      );
      return JSON.parse(new TextDecoder().decode(plain)) as unknown;
    } catch {
      return undefined;
    }
  }

  const persistKeys = () => seal(KEYS, keys);

  const persistChoice = () => store.set(CHOICE, JSON.stringify(choice));

  async function loadKeys(): Promise<Partial<Record<KeyProvider, string>>> {
    // a wrong secret or damaged data is no keys
    const parsed = await unseal(KEYS);
    const out: Partial<Record<KeyProvider, string>> = {};
    if (isRecord(parsed))
      for (const p of KEY_PROVIDERS) {
        const v = parsed[p];
        if (typeof v === "string" && v) out[p] = v;
      }
    return out;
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
      home = parsePairing(await unseal(HOME)) ?? undefined;
      const stored = await unseal(SIGN_IN);
      signIn = !isRecord(stored)
        ? undefined
        : isSignIn(stored.credentials)
          ? { credentials: stored.credentials }
          : stored.ended === true
            ? { ended: true }
            : undefined;
    },
    homeView: () => (home ? viewPairing(home) : null),
    async saveHome(pairing) {
      const p = parsePairing(pairing);
      if (!p) throw new ShellError("invalid", "That isn't a pairing.");
      home = p;
      await seal(HOME, p);
    },
    async forgetHome() {
      home = undefined;
      await store.delete(HOME);
    },
    saveSignIn: (credentials) =>
      inTurn(async () => {
        if (!isSignIn(credentials)) throw new ShellError("invalid", "That isn't a sign-in.");
        await keepSignIn({ credentials });
      }),
    updateSignIn: (was, next) =>
      inTurn(async () => {
        const current = signIn?.credentials;
        if (!current || (await sha256(current)) !== was) return;
        if (next === null) await keepSignIn({ ended: true });
        else if (isSignIn(next)) await keepSignIn({ credentials: next });
      }),
    forgetSignIn: () => inTurn(() => keepSignIn(undefined)),
    signIn: () => signIn?.credentials,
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
      claude: signIn?.credentials ? "signed-in" : signIn?.ended ? "ended" : "none",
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
      home: () => home,
    }),
    scrub(text) {
      let out = text;
      const tokens = signIn?.credentials
        ? (signIn.credentials.match(/sk-ant-[A-Za-z0-9_-]+/g) ?? [])
        : [];
      for (const k of [...Object.values(keys), home?.token, ...tokens])
        if (k) out = out.split(k).join("[key]");
      return out;
    },
  };
}
