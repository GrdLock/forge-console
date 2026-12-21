/**
 * The guard in one process: the PIN service, adult records, time tracker and AI accounts on
 * plain key/value stores. The simulator, the dev page and the tests use it directly; in the OS
 * image the root helper runs this same code on a store only root can read.
 */
import type { Clock, KeyValueStore, Platform } from "@forge/platform";
import { createAccounts } from "../accounts.ts";
import {
  addHistory,
  loadApprovals,
  loadHistory,
  addSpend,
  loadSettings,
  loadSpend,
  saveSettings,
  setApproval,
} from "../adult-data.ts";
import { ShellError } from "../errors.ts";
import { createPinService } from "../pin.ts";
import type { Mode } from "../protocol.ts";
import { createTimeTracker } from "../time-limits.ts";
import { createArtRecords } from "./art.ts";
import type { Guard } from "./types.ts";

/** Where the guard keeps its records. On a PC these are the adult, kid and system stores. */
export interface GuardStores {
  /** PIN, settings, approved lists, history, AI keys and provider choice. */
  readonly policy: KeyValueStore;
  /** The kid's time used today. */
  readonly usage: KeyValueStore;
  /** The last mode. */
  readonly system: KeyValueStore;
}

export interface LocalGuardOptions {
  readonly stores: GuardStores;
  readonly clock: Clock;
  /** The 32-byte secret the AI keys are encrypted under. */
  readonly secret: Platform["secret"];
  /** PBKDF2 rounds for the PIN. Tests use a small number. */
  readonly pinIterations?: number | undefined;
}

/** The stores the guard uses when it shares a platform with the shell (PC hosts and tests). */
export const guardStoresOf = (platform: Platform): GuardStores => ({
  policy: platform.store("adult"),
  usage: platform.store("kid"),
  system: platform.store("system"),
});

export async function createLocalGuard(options: LocalGuardOptions): Promise<Guard> {
  const { stores, clock } = options;
  const pin = createPinService(stores.policy, clock, options.pinIterations);
  const accounts = createAccounts(stores.policy, { secret: options.secret });
  const tracker = createTimeTracker(stores.usage, clock);
  await accounts.unlock();

  // Start in adult mode only when that is clearly right; every doubt means kid mode.
  const pinState = await pin.state();
  const savedMode = await stores.system.get("mode");
  let mode: Mode =
    pinState !== "corrupt" &&
    (savedMode === "adult" || (savedMode === undefined && pinState === "none"))
      ? "adult"
      : "kid";

  const limit = async () => (await loadSettings(stores.policy)).kidDailyMinutes;

  async function setMode(next: Mode): Promise<void> {
    // Whatever was being counted belongs to the mode that ends here.
    await tracker.pause(await limit());
    mode = next;
    await stores.system.set("mode", next);
  }

  return {
    mode: () => mode,
    switching: () => undefined,
    async state() {
      return {
        pinSet: (await pin.state()) !== "none",
        pinLockedSeconds: await pin.lockedSeconds(),
        kidDrawings: (await loadSettings(stores.policy)).kidDrawingsToAi,
      };
    },
    async enterKid() {
      if ((await pin.state()) !== "set")
        throw new ShellError("pin", "Set a PIN first, so only you can leave kid mode.");
      await setMode("kid");
    },
    async enterAdult(entered) {
      if (mode === "adult") return;
      await pin.verify(entered);
      await setMode("adult");
    },
    setPin: (next, oldPin) => pin.set(next, oldPin),

    settings: () => loadSettings(stores.policy),
    saveSettings: (next) => saveSettings(stores.policy, next),
    budget: {
      async get() {
        const s = await loadSettings(stores.policy);
        return {
          profile: s.buildProfile,
          monthlyCapUsd: s.monthlyCapUsd,
          gamesPerMonth: s.gamesPerMonth,
          spentUsd: await loadSpend(stores.policy, clock.now()),
        };
      },
      spend: (usd) => addSpend(stores.policy, clock.now(), usd),
    },
    approvals: (kind) => loadApprovals(stores.policy, kind),
    setApproval: (kind, id, approved) => setApproval(stores.policy, kind, id, approved),
    addHistory: (entry) => addHistory(stores.policy, { ...entry, at: clock.now() }),
    history: () => loadHistory(stores.policy),

    time: {
      status: async () => tracker.status(await limit()),
      tick: async () => tracker.tick(await limit()),
      pause: async () => tracker.pause(await limit()),
    },

    art: createArtRecords(stores.policy, () => clock.now()),

    accounts: {
      view: async () => accounts.view(),
      setKey: (provider, key) => accounts.setKey(provider, key),
      clearKey: (provider) => accounts.clearKey(provider),
      setChoice: (main, fallback) => accounts.setChoice(main, fallback),
      setOllamaHost: (host) => accounts.setOllamaHost(host),
    },
    async aiAccess() {
      const choice = accounts.choice();
      const source = accounts.keySource();
      const keys = {
        anthropic: source.anthropic(),
        openai: source.openai(),
        xai: source.xai(),
        ollamaHost: source.ollamaHost(),
      };
      return {
        main: choice.main,
        fallback: choice.fallback,
        kidDrawings: (await loadSettings(stores.policy)).kidDrawingsToAi,
        // Only the keys that exist, so the answer is plain data with no empty fields.
        keys: Object.fromEntries(Object.entries(keys).filter(([, v]) => v !== undefined)),
      };
    },
    scrub: async (text) => accounts.scrub(text),
  };
}
