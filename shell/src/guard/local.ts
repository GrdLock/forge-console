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
import { presetOf } from "../content.ts";
import {
  type ChildRecord,
  GUEST,
  childScope,
  scoped,
  isChildId,
  loadChildren,
  migrateFirstChild,
  removeChild,
  saveChild,
} from "../children.ts";
import { ShellError } from "../errors.ts";
import { createPinService, isValidPin } from "../pin.ts";
import { createRecoveryCodes } from "../recovery-code.ts";
import type { ChildCurrent, ChildProfile, Mode } from "../protocol.ts";
import { createTimeTracker } from "../time-limits.ts";
import type { UpdateControl } from "../updates/record.ts";
import { createArtRecords } from "./art.ts";
import type { Guard } from "./types.ts";

/** How long an adult's "pair a home PC" lets a pairing be saved. */
export const HOME_ARM_MS = 10 * 60 * 1000;
/** Claude Code gives a sign-in ten minutes; typing the code may take a moment more. */
const SIGN_IN_ARM_MS = 15 * 60_000;

/** Where the guard keeps its records. On a PC these are the adult, kid and system stores. */
export interface GuardStores {
  /** PIN, settings, approved lists, history, AI keys and provider choice. */
  readonly policy: KeyValueStore;
  /** The kid's time used today. */
  readonly usage: KeyValueStore;
  /** The last mode. */
  readonly system: KeyValueStore;
}

const noUpdates = async (): Promise<never> => {
  throw new ShellError("unavailable", "This console can't update itself.");
};
const NO_UPDATES: UpdateControl = { status: noUpdates, install: noUpdates, restart: noUpdates };

/** The root side of a factory reset (session 22): restart into recovery, which erases. */
export interface ResetControl {
  request(): Promise<void>;
}
const NO_RESET: ResetControl = {
  request: async () => {
    throw new ShellError("unavailable", "This console can't erase itself here.");
  },
};

export interface LocalGuardOptions {
  readonly stores: GuardStores;
  readonly clock: Clock;
  /** The 32-byte secret the AI keys are encrypted under. */
  readonly secret: Platform["secret"];
  /** PBKDF2 rounds for the PIN. Tests use a small number. */
  readonly pinIterations?: number | undefined;
  /** Installing updates and restarting (the OS image, and stand-ins). Without it there are none. */
  readonly updates?: UpdateControl | undefined;
  /** Restarting into recovery to erase (the OS image). Without it a reset is refused. */
  readonly reset?: ResetControl | undefined;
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
  const codes = createRecoveryCodes(stores.policy, clock, options.pinIterations);
  const accounts = createAccounts(stores.policy, { secret: options.secret });
  await accounts.unlock();

  // Children: the first start after an upgrade turns the one kid into child 1 (Strict).
  const loaded0 = await loadChildren(stores.policy);
  if (loaded0.missing) {
    const first = await migrateFirstChild(stores.policy, stores.usage, {
      dailyMinutes: (await loadSettings(stores.policy)).kidDailyMinutes,
    });
    await stores.system.set("child", first.id);
  }
  const playerPin = (id: string) =>
    createPinService(stores.policy, clock, options.pinIterations, {
      key: `childpin/${id}`,
      baseLockMs: 5 * 60_000,
      maxLockMs: 60 * 60_000,
    });
  const trackerOf = (id: string) => createTimeTracker(stores.usage, clock, `usage/${id}`);

  /** The child in force. Unknown, removed or damaged is the strict guest. */
  async function activeChild(): Promise<ChildRecord> {
    const { list } = await loadChildren(stores.policy);
    const id = await stores.system.get("child");
    return list.find((c) => c.id === id) ?? GUEST;
  }
  async function listAll(): Promise<ChildProfile[]> {
    const { list } = await loadChildren(stores.policy);
    return Promise.all(
      list.map(async (c) => ({
        ...c,
        hasPlayerPin: (await playerPin(c.id).state()) !== "none",
      })),
    );
  }
  async function currentOf(c: ChildRecord): Promise<ChildCurrent> {
    const first = await stores.policy.get("children.first");
    return {
      id: c.id,
      name: c.name,
      colour: c.colour,
      levels: c.levels,
      band: c.preset === "custom" ? "a child" : presetOf(c.preset).band,
      dailyMinutes: c.dailyMinutes,
      ownsLegacy: c.id !== GUEST.id && first === c.id,
    };
  }
  const limitOf = async (c: ChildRecord) =>
    c.id === GUEST.id ? (await loadSettings(stores.policy)).kidDailyMinutes : c.dailyMinutes;
  /** A child's id for a list: the one asked for (an adult), or the active child. */
  async function scopeOf(childId: string | undefined): Promise<string | undefined> {
    if (childId === undefined) {
      const c = await activeChild();
      return c.id === GUEST.id ? undefined : c.id;
    }
    const { list } = await loadChildren(stores.policy);
    return list.some((c) => c.id === childId) ? childId : undefined;
  }

  /** Until when a pairing may be saved (an adult armed it); 0 is never. */
  let homeArmedUntil = 0;
  let signInArmedUntil = 0;

  // Start in adult mode only when that is clearly right; every doubt means kid mode.
  const pinState = await pin.state();
  const savedMode = await stores.system.get("mode");
  let mode: Mode =
    pinState !== "corrupt" &&
    (savedMode === "adult" || (savedMode === undefined && pinState === "none"))
      ? "adult"
      : "kid";

  /** The time tracker and limit of whoever is the active child now. */
  const timeNow = async () => {
    const c = await activeChild();
    return { tracker: trackerOf(c.id), limit: await limitOf(c) };
  };

  async function setMode(next: Mode): Promise<void> {
    // Whatever was being counted belongs to the mode that ends here.
    const t = await timeNow();
    await t.tracker.pause(t.limit);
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
    async enterKid(childId) {
      // not while a new system is going in: a kid never sees any of it
      const phase = (await options.updates?.status().catch(() => undefined))?.phase;
      if (phase === "installing" || phase === "restarting")
        throw new ShellError("forbidden", "Wait until the update is done.");
      if ((await pin.state()) !== "set")
        throw new ShellError("pin", "Set a PIN first, so only you can leave kid mode.");
      const { list } = await loadChildren(stores.policy);
      const target = childId ?? (await activeChild()).id;
      const chosen =
        list.find((c) => c.id === target) ?? (childId === undefined ? list[0] : undefined);
      if (!chosen) throw new ShellError("invalid", "Pick a child to hand the device to.");
      // what was counting belongs to the child who played until now
      const t = await timeNow();
      await t.tracker.pause(t.limit);
      await stores.system.set("child", chosen.id);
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
    async approvals(kind, childId) {
      const id = await scopeOf(childId);
      // no child, or the guest: nothing is approved
      return id ? loadApprovals(childScope(stores.policy, id), kind) : [];
    },
    async setApproval(kind, id, approved, childId) {
      const child = await scopeOf(childId);
      if (!child) throw new ShellError("not-found", "No such child.");
      return setApproval(childScope(stores.policy, child), kind, id, approved);
    },
    async forgetApproval(kind, id) {
      // every stored list, not only the children in today's records: a list left by a removed or
      // damaged record must not bring the approval back. The top one is from before children.
      const prefixes = new Set([""]);
      for (const key of await stores.policy.keys("child/")) {
        const m = /^(child\/[^/]+\/)approved\//.exec(key);
        if (m) prefixes.add(m[1]!);
      }
      for (const prefix of prefixes) {
        const list = scoped(stores.policy, () => prefix);
        if ((await loadApprovals(list, kind)).includes(id))
          await setApproval(list, kind, id, false);
      }
    },
    async addHistory(entry) {
      const child = await scopeOf(undefined);
      if (child) await addHistory(childScope(stores.policy, child), { ...entry, at: clock.now() });
    },
    async history(childId) {
      const child = await scopeOf(childId);
      return child ? loadHistory(childScope(stores.policy, child)) : [];
    },

    children: {
      list: listAll,
      async pick() {
        const [all, active] = [await listAll(), await activeChild()];
        return all.map((c) => ({
          id: c.id,
          name: c.name,
          colour: c.colour,
          current: c.id === active.id,
          canPick: c.hasPlayerPin && c.id !== active.id,
        }));
      },
      current: async () => currentOf(await activeChild()),
      async save(input) {
        await saveChild(stores.policy, input);
        // a first child after damaged data becomes the active one
        if ((await activeChild()).id === GUEST.id) {
          const { list } = await loadChildren(stores.policy);
          if (list[0]) await stores.system.set("child", list[0].id);
        }
        return listAll();
      },
      async remove(id) {
        const wasActive = (await activeChild()).id === id;
        if (wasActive) {
          const t = await timeNow();
          await t.tracker.pause(t.limit);
        }
        const next = await removeChild(stores.policy, id);
        await stores.usage.delete(`usage/${id}`);
        if (wasActive && next[0]) await stores.system.set("child", next[0].id);
        return listAll();
      },
      async setPin(id, newPin) {
        if (!isChildId(id) || !(await listAll()).some((c) => c.id === id))
          throw new ShellError("not-found", "No such child.");
        if (newPin === null) await playerPin(id).clear();
        else {
          if (!isValidPin(newPin)) throw new ShellError("invalid", "A PIN is 4 to 8 digits.");
          // a fresh record: the old one has no say (an adult is changing it)
          await playerPin(id).clear();
          await playerPin(id).set(newPin);
        }
        return listAll();
      },
      async switch(id, entered) {
        if (mode !== "kid") throw new ShellError("forbidden", "Not allowed.");
        const { list } = await loadChildren(stores.policy);
        const target = list.find((c) => c.id === id);
        if (!target) throw new ShellError("not-found", "No such child.");
        const now = await activeChild();
        if (target.id === now.id) return currentOf(now);
        const pinService = playerPin(target.id);
        if ((await pinService.state()) !== "set")
          throw new ShellError("pin", "Ask a grown-up to hand the device over.");
        await pinService.verify(entered);
        const t = await timeNow();
        await t.tracker.pause(t.limit);
        await stores.system.set("child", target.id);
        return currentOf(target);
      },
    },

    time: {
      status: async () => {
        const t = await timeNow();
        return t.tracker.status(t.limit);
      },
      tick: async () => {
        const t = await timeNow();
        return t.tracker.tick(t.limit);
      },
      pause: async () => {
        const t = await timeNow();
        return t.tracker.pause(t.limit);
      },
    },

    update: options.updates ?? NO_UPDATES,

    reset: {
      async factory(entered) {
        if (mode !== "adult") throw new ShellError("forbidden", "Not allowed.");
        const state = await pin.state();
        // a damaged PIN record can't be checked here: that is what recovery and its code are for
        if (state === "corrupt")
          throw new ShellError("pin", "The PIN can't be checked. Use recovery to reset.");
        if (state === "set") {
          if (entered === undefined) throw new ShellError("pin", "Enter the PIN.");
          await pin.verify(entered);
        }
        const phase = (await options.updates?.status().catch(() => undefined))?.phase;
        if (phase === "installing" || phase === "restarting")
          throw new ShellError("forbidden", "Wait until the update is done.");
        await (options.reset ?? NO_RESET).request();
      },
      async makeCode(entered) {
        if (mode !== "adult") throw new ShellError("forbidden", "Not allowed.");
        if ((await pin.state()) !== "set")
          throw new ShellError("pin", "Set a PIN first: the code is for when it is forgotten.");
        await pin.verify(entered);
        return codes.make();
      },
      codeState: async () => ({ made: (await codes.service.state()) === "set" }),
    },

    art: createArtRecords(stores.policy, () => clock.now()),

    accounts: {
      view: async () => accounts.view(),
      setKey: (provider, key) => accounts.setKey(provider, key),
      clearKey: (provider) => accounts.clearKey(provider),
      setChoice: (main, fallback) => accounts.setChoice(main, fallback),
      setOllamaHost: (host) => accounts.setOllamaHost(host),
    },
    home: {
      view: async () => accounts.homeView(),
      async arm() {
        homeArmedUntil = clock.now() + HOME_ARM_MS;
      },
      async save(pairing) {
        // only in adult mode, and only once, within ten minutes of an adult starting to pair
        if (mode !== "adult" || clock.now() > homeArmedUntil)
          throw new ShellError("forbidden", "Not allowed.");
        homeArmedUntil = 0;
        await accounts.saveHome(pairing);
      },
      forget: () => accounts.forgetHome(),
    },
    signIn: {
      async arm() {
        signInArmedUntil = clock.now() + SIGN_IN_ARM_MS;
      },
      async save(credentials) {
        if (mode !== "adult" || clock.now() > signInArmedUntil)
          throw new ShellError("forbidden", "Not allowed.");
        await accounts.saveSignIn(credentials);
        signInArmedUntil = 0;
      },
      update: (was, next) => accounts.updateSignIn(was, next),
      async forget() {
        signInArmedUntil = 0;
        await accounts.forgetSignIn();
      },
    },
    async aiAccess() {
      const choice = accounts.choice();
      const source = accounts.keySource();
      const keys = {
        anthropic: source.anthropic(),
        openai: source.openai(),
        xai: source.xai(),
        ollamaHost: source.ollamaHost(),
        home: source.home?.(),
        claudeSignIn: accounts.signIn(),
      };
      const settings = await loadSettings(stores.policy);
      return {
        main: choice.main,
        fallback: choice.fallback,
        route: settings.route,
        kidDrawings: settings.kidDrawingsToAi,
        kidLevels: await (async () => {
          const c = await currentOf(await activeChild());
          return { levels: c.levels, band: c.band };
        })(),
        // Only the keys that exist, so the answer is plain data with no empty fields.
        keys: Object.fromEntries(Object.entries(keys).filter(([, v]) => v !== undefined)),
      };
    },
    scrub: async (text) => accounts.scrub(text),
  };
}
