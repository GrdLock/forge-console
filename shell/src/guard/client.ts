/**
 * A session's side of the guard in the OS image: the same `Guard` interface, with every call
 * sent to the root helper. The session's mode is the role the helper gives its socket; nothing
 * here can change it. A kid session also gets a read-only view of the approved adult games.
 */
import type { KeyValueStore } from "@forge/platform";
import { ShellError, isRecord } from "../errors.ts";
import type { ErrorCode, Mode } from "../protocol.ts";
import type { GuardDataOf, GuardProtocol, GuardRequestType, GuardSend, Role } from "./protocol.ts";
import type { Guard } from "./types.ts";

/** The adult-made games an adult approved for kids, as the kid session may see them. */
export interface ApprovedGames {
  ids(): Promise<string[]>;
  /** The stored game, or undefined when it is not approved (or not there). */
  get(id: string): Promise<string | undefined>;
  /** Its list entry, and the mark of the game as it is now. */
  info(id: string): Promise<{ entry?: string; tag?: string }>;
}

export interface RemoteGuard {
  /** Who the helper says this session is. */
  readonly role: Role;
  readonly guard: Guard;
  readonly approvedGames: ApprovedGames;
}

const CODES: readonly ErrorCode[] = [
  "forbidden",
  "pin",
  "time-limit",
  "not-found",
  "invalid",
  "unavailable",
  "ai",
  "internal",
];

export async function createRemoteGuard(send: GuardSend): Promise<RemoteGuard> {
  async function call<T extends GuardRequestType>(
    type: T,
    fields?: GuardProtocol[T][0],
  ): Promise<GuardDataOf<T>> {
    let answer: unknown;
    try {
      answer = await send({ type, ...fields });
    } catch {
      throw new ShellError("internal", "The device's guard did not answer.");
    }
    if (isRecord(answer) && answer.ok === true) return answer.data as GuardDataOf<T>;
    if (isRecord(answer) && answer.ok === false && typeof answer.message === "string") {
      const code = CODES.includes(answer.code as ErrorCode)
        ? (answer.code as ErrorCode)
        : "internal";
      throw new ShellError(code, answer.message);
    }
    throw new ShellError("internal", "The device's guard gave no usable answer.");
  }

  const hello = await call("hello");
  const role = isRecord(hello) ? hello.role : undefined;
  if (role !== "adult" && role !== "kid" && role !== "ai")
    throw new ShellError("internal", "The device's guard did not say who this is.");
  // Anything that is not clearly the adult session is a kid session.
  const mode: Mode = role === "adult" ? "adult" : "kid";
  let switching: Mode | undefined;

  const guard: Guard = {
    mode: () => mode,
    switching: () => switching,
    state: () => call("state"),
    async enterKid(childId) {
      await call("mode.enterKid", childId === undefined ? {} : { childId });
      if (mode !== "kid") switching = "kid";
    },
    async enterAdult(pin) {
      if (mode === "adult") return;
      await call("mode.enterAdult", { pin });
      switching = "adult";
    },
    async setPin(pin, oldPin) {
      await call("pin.set", { pin, ...(oldPin === undefined ? {} : { oldPin }) });
    },
    settings: () => call("settings.get"),
    async saveSettings(settings) {
      await call("settings.save", { settings });
    },
    budget: {
      get: () => call("budget.get"),
      async spend(usd) {
        await call("budget.spend", { usd });
      },
    },
    approvals: async (kind, childId) =>
      (await call("approvals.get", { kind, ...(childId === undefined ? {} : { childId }) })).ids,
    forgetApproval: async (kind, id) => {
      await call("approvals.forget", { kind, id });
    },
    setApproval: async (kind, id, approved, childId) =>
      (
        await call("approvals.set", {
          kind,
          id,
          approved,
          ...(childId === undefined ? {} : { childId }),
        })
      ).ids,
    async addHistory(entry) {
      await call("history.add", { entry });
    },
    history: async (childId) =>
      (await call("history.list", childId === undefined ? {} : { childId })).entries,
    children: {
      list: async () => (await call("children.list")).children,
      pick: async () => (await call("children.pick")).children,
      current: async () => (await call("children.current")).child,
      save: async (child) => (await call("children.save", { child })).children,
      remove: async (id) => (await call("children.remove", { id })).children,
      setPin: async (id, pin) => (await call("children.setPin", { id, pin })).children,
      switch: async (id, pin) => (await call("children.switch", { id, pin })).child,
    },
    time: {
      status: () => call("time.status"),
      tick: () => call("time.tick"),
      pause: () => call("time.pause"),
    },
    art: {
      // asked like anything else, and refused by the guard: a session isn't the AI service
      async stamp(stamp) {
        await call("art.stamp", { stamp });
      },
      async allow(hash, allowed) {
        await call("art.allow", { hash, allowed });
      },
      covers: async (assets) => (await call("art.covers", { assets })).ok === true,
    },
    accounts: {
      view: () => call("accounts.view"),
      async setKey(provider, key) {
        await call("accounts.setKey", { provider, key } as GuardProtocol["accounts.setKey"][0]);
      },
      async clearKey(provider) {
        await call("accounts.clearKey", { provider } as GuardProtocol["accounts.clearKey"][0]);
      },
      async setChoice(main, fallback) {
        await call("accounts.setChoice", {
          main,
          fallback,
        } as GuardProtocol["accounts.setChoice"][0]);
      },
      async setOllamaHost(host) {
        await call("accounts.setOllamaHost", { host });
      },
    },
    home: {
      view: async () => (await call("home.view")).paired,
      async arm() {
        await call("home.arm");
      },
      // asked like anything else, and refused by the guard: a session isn't the AI service
      async save(pairing) {
        await call("home.save", { pairing });
      },
      async forget() {
        await call("home.forget");
      },
    },
    signIn: {
      async arm() {
        await call("signin.arm");
      },
      // like the pairing: asked like anything else, and refused to a session
      async save(credentials) {
        await call("signin.save", { credentials: String(credentials) });
      },
      async update(was, next) {
        await call("signin.update", { was, next });
      },
      async forget() {
        await call("signin.forget");
      },
    },
    update: {
      status: () => call("update.status"),
      async install() {
        await call("update.install");
      },
      async restart() {
        await call("update.restart");
      },
    },
    reset: {
      async factory(pin) {
        await call("reset.factory", pin === undefined ? {} : { pin });
      },
      makeCode: async (pin) => (await call("recovery.code.make", { pin })).code,
      codeState: () => call("recovery.code.state"),
    },
    aiAccess: () => call("ai.access"),
    // The AI service removes keys from its own error text; this session never had them.
    scrub: async (text) => text,
  };

  const approvedGames: ApprovedGames = {
    ids: async () => (await call("games.approved")).ids,
    async get(id) {
      let out = "";
      for (;;) {
        const { game, size } = await call("game.approved", { id, from: out.length });
        // a game that changed on the way here doesn't parse, and is left out like any damaged one
        if (game === null || (game === "" && out.length < (size ?? 0))) return undefined;
        out += game;
        if (out.length >= (size ?? 0)) return out;
      }
    },
    async info(id) {
      const { game, tag } = await call("game.approved", { id, info: true });
      return { ...(game !== null ? { entry: game } : {}), ...(tag ? { tag } : {}) };
    },
  };

  return { role, guard, approvedGames };
}

const GAMES = "games/";
const INFO = "gameinfo/";

/**
 * The kid session's "adult" store: only approved adult games, read-only. Everything else an
 * adult store holds simply isn't there, and nothing can be written.
 */
export function approvedGamesStore(approved: ApprovedGames): KeyValueStore {
  const refuse = async (): Promise<never> => {
    throw new ShellError("forbidden", "Only a grown-up can change this.");
  };
  return {
    get: async (key) =>
      key.startsWith(GAMES)
        ? approved.get(key.slice(GAMES.length))
        : key.startsWith(INFO)
          ? (await approved.info(key.slice(INFO.length))).entry
          : undefined,
    tag: async (key) =>
      key.startsWith(GAMES) ? (await approved.info(key.slice(GAMES.length))).tag : undefined,
    keys: async (prefix = "") =>
      (await approved.ids())
        .map((id) => GAMES + id)
        .filter((key) => key.startsWith(prefix))
        .sort(),
    set: refuse,
    delete: refuse,
  };
}
