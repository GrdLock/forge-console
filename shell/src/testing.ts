/** Test and dev helpers: a shell on an in-memory platform with a fake AI service. */
import type { AiService } from "@forge/ai-service";
import type { JobPollData, RemoteClaude, RemoteMaker } from "@forge/ai-service/remote";
import { sha256Hex } from "@forge/game-lib";
import { tinyBundle, tinyFolder } from "@forge/game-lib/testing";
import type { RomCatalog, RomEntry } from "@forge/emulator";
import { type Recipe, SAMPLES, validateRecipe } from "@forge/game-kit";
import { type MemoryPlatform, memoryPlatform } from "@forge/platform";
import { type PresetId, presetOf } from "./content.ts";
import { approvedGamesStore, createRemoteGuard } from "./guard/client.ts";
import { createLocalGuard, guardStoresOf } from "./guard/local.ts";
import type { GuardSend, Role } from "./guard/protocol.ts";
import { createGuardServer } from "./guard/server.ts";
import type { AiAccess } from "./guard/types.ts";
import type { DataOf, RequestOf, RequestType, Response } from "./protocol.ts";
import { type Shell, type ShellOptions, createShell } from "./shell.ts";

/** The canned build's game: the tiny package, carrying the design's own title. */
const madeBundle = () => {
  const base = tinyFolder();
  return tinyBundle({
    manifest: { ...base.manifest, title: "Cloud Hopper" },
    text: { ...base.text, "game.title": "Cloud Hopper" },
  });
};

export function sampleRecipe(name = "cat-cloud-jump"): Recipe {
  const v = validateRecipe(SAMPLES[name]);
  if (!v.ok) throw new Error(`sample ${name} is invalid`);
  return v.recipe;
}

export interface FakeAiCalls {
  plan: string[];
  build: string[];
  refine: string[];
  modes: unknown[];
}

/** A canned AI service. `failWith` makes every call throw an AiError-shaped error. */
export function fakeAi(opts: { failWith?: { kind: string; message: string } } = {}) {
  const calls: FakeAiCalls = { plan: [], build: [], refine: [], modes: [] };
  const maybeFail = () => {
    if (opts.failWith) {
      const e = new Error(opts.failWith.message);
      e.name = "AiError";
      Object.assign(e, { kind: opts.failWith.kind });
      throw e;
    }
  };
  const meta = {
    cost: { usd: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, turns: 1, seconds: 0 },
    provider: "fake:model",
    filter: { allowed: true, reasons: [] },
    log: [],
  };
  const service = {
    async plan(request: string, mode: unknown) {
      calls.plan.push(request);
      calls.modes.push(mode);
      maybeFail();
      return {
        ...meta,
        result: { template: "platformer-3d", title: "Cat Cloud Jump", summary: "A cat jumps." },
      };
    },
    async build(plan: { title: string }, mode: unknown) {
      calls.build.push(plan.title);
      calls.modes.push(mode);
      maybeFail();
      return { ...meta, result: sampleRecipe() };
    },
    async refine(_recipe: Recipe, request: string, mode: unknown) {
      calls.refine.push(request);
      calls.modes.push(mode);
      maybeFail();
      const next = structuredClone(sampleRecipe());
      next.meta.title = `${next.meta.title} v${calls.refine.length + 1}`;
      return { ...meta, result: { recipe: next } };
    },
  } as unknown as AiService;
  return { service, calls };
}

/**
 * A canned package maker (`FORGE_FAKE_AI=1`, and tests): one question, a plan, and a build that
 * goes through its stages one poll at a time and ends with a small game.
 */
/** A small stand-in picture for the canned build's art tiles (an SVG as a data URL). */
function tinyPicture(colour: string, kind: "hero" | "enemy" | "pickup" | "background"): string {
  const shape = {
    hero: `<circle cx="50" cy="56" r="26" fill="${colour}"/><circle cx="41" cy="52" r="4" fill="#0e1220"/><circle cx="59" cy="52" r="4" fill="#0e1220"/>`,
    enemy: `<path d="M20 74 Q50 14 80 74Z" fill="${colour}"/><circle cx="42" cy="58" r="4" fill="#fff"/><circle cx="58" cy="58" r="4" fill="#fff"/>`,
    pickup: `<path d="M50 18 L61 42 L88 45 L68 63 L74 90 L50 76 L26 90 L32 63 L12 45 L39 42Z" fill="${colour}"/>`,
    background: `<rect y="62" width="100" height="38" fill="#5be3a1"/><ellipse cx="30" cy="30" rx="18" ry="8" fill="#fff"/><ellipse cx="68" cy="42" rx="22" ry="8" fill="#fff"/>`,
  }[kind];
  const bg = kind === "background" ? colour : "#26345a";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${bg}"/>${shape}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export function fakeMaker(): RemoteMaker {
  const stages = [
    { kind: "foundation" },
    { kind: "level", n: 1, of: 2, name: "The First Hop" },
    { kind: "level-ready", n: 1, of: 2 },
    { kind: "level", n: 2, of: 2, name: "The Big Leap" },
    { kind: "level-ready", n: 2, of: 2 },
    { kind: "painting", name: "Hopper" },
    { kind: "painted", name: "Hopper", picture: tinyPicture("#fb8328", "hero") },
    { kind: "painting", name: "Grumble" },
    { kind: "painted", name: "Grumble", picture: tinyPicture("#7a6cff", "enemy") },
    { kind: "painted", name: "Star bit", picture: tinyPicture("#ffd84d", "pickup") },
    { kind: "painted", name: "Sky", picture: tinyPicture("#7fd3f7", "background") },
    { kind: "painting", name: "Sparkle trail" },
    { kind: "checking", what: "package" },
    { kind: "looking" },
    { kind: "ready" },
  ];
  const jobs = new Map<string, { polls: number; cancelled: boolean; mode: unknown }>();
  let n = 0;
  return {
    drawn: async (d) => ({
      picture: "",
      hashes: [await sha256Hex(d.runs), await sha256Hex(`3d ${d.runs}`)],
    }),
    drawing: async () => ({ ok: true, what: "a friendly dragon" }),
    hero: async () => ({ why: "The canned AI can't change a hero." }),
    questions: async () => ({
      questions: [{ question: "How should it look?", options: ["Pixel art", "Painted"] }],
    }),
    design: async (request) => ({
      design: {
        title: "Cloud Hopper",
        family: "platformer",
        request,
        cast: [
          { id: "hopper", name: "Hopper", role: "the hero" },
          { id: "cloudcat", name: "Cloud Cat", role: "a friend" },
          { id: "grumble", name: "Grumble", role: "a grumpy storm" },
        ],
      },
      plan: { title: "Cloud Hopper", summary: "A small hopper across the clouds.", style: "pixel" },
    }),
    async start(mode) {
      const id = `fake-${++n}`;
      jobs.set(id, { polls: 0, cancelled: false, mode });
      return { id };
    },
    async poll(_mode, id, after): Promise<JobPollData> {
      const j = jobs.get(id);
      if (!j) throw new Error("No such build.");
      if (j.cancelled) return { id, state: "cancelled", events: [], next: after };
      j.polls++;
      const upTo = Math.min(j.polls, stages.length);
      const events = stages.slice(after, upTo);
      const done = upTo === stages.length;
      return {
        id,
        state: done ? "ready" : "running",
        events,
        next: upTo,
        // the first level can be played once it is made, and again with the second
        ...(events.some((e) => e.kind === "level-ready")
          ? {
              preview: {
                bundle: await madeBundle(),
                levels: ["one", "two"].slice(0, upTo >= 5 ? 2 : 1),
                of: 2,
                look: { matchesRequest: "yes", unsuitable: [] },
              },
            }
          : {}),
        ...(done
          ? {
              result: {
                bundle: await madeBundle(),
                report: { look: { matchesRequest: "yes" }, cost: { usd: 3.12 } },
              },
            }
          : {}),
      };
    },
    async cancel(_mode, id) {
      const j = jobs.get(id);
      if (j) j.cancelled = true;
    },
    async shots() {},
    jobs: async () => [],
  };
}

/** An in-memory ROM catalog. Entries are made from "system/File Name.ext" ids. */
export function fakeRoms(ids: readonly string[], unplayable: readonly string[] = []) {
  const roms: RomEntry[] = ids.map((id) => {
    const [system = "snes", ...rest] = id.split("/");
    const file = rest.join("/");
    return {
      id,
      title: file.replace(/\.[^.]+$/, ""),
      system,
      systemName: system.toUpperCase(),
      path: `/roms/${id}`,
      playable: !unplayable.includes(id),
    };
  });
  const catalog: RomCatalog & { remove(id: string): void } = {
    list: async () => roms,
    get: async (id) => roms.find((r) => r.id === id),
    remove(id) {
      const i = roms.findIndex((r) => r.id === id);
      if (i >= 0) roms.splice(i, 1);
    },
  };
  return catalog;
}

export interface TestShell {
  readonly shell: Shell;
  readonly platform: MemoryPlatform;
  readonly calls: FakeAiCalls;
  /** Typed request helper. */
  call<T extends RequestType>(
    type: T,
    fields?: Omit<RequestOf<T>, "type">,
  ): Promise<Response<DataOf<T>>>;
  /** The id of the child in force now. */
  childId(): Promise<string>;
  /** Sets the first child's daily minutes (an adult's call). */
  setLimit(minutes: number): Promise<void>;
  /** Gives the first child an age preset's levels (an adult's call). */
  setPreset(id: PresetId): Promise<void>;
}

type CallFn = (type: string, fields?: Record<string, unknown>) => Promise<Response>;
const childHelpers = (call: CallFn) => ({
  childId: async () =>
    ((await call("child.current")) as Response<{ child: { id: string } }>).ok
      ? data((await call("child.current")) as Response<{ child: { id: string } }>).child.id
      : "",
  async setPreset(id: PresetId) {
    const list = data((await call("children.list")) as Response<{ children: { id: string }[] }>);
    const first = list.children[0] as Record<string, unknown>;
    data(
      await call("children.save", {
        child: { ...first, preset: id, levels: presetOf(id).levels },
      }),
    );
  },
  async setLimit(minutes: number) {
    const list = data((await call("children.list")) as Response<{ children: { id: string }[] }>);
    const first = list.children[0] as Record<string, unknown>;
    data(await call("children.save", { child: { ...first, dailyMinutes: minutes } }));
  },
});

export interface TestShellOptions {
  platform?: MemoryPlatform;
  ai?: ReturnType<typeof fakeAi>;
  createAi?: ShellOptions["createAi"];
  retro?: RomCatalog;
  imports?: ShellOptions["imports"];
  updates?: ShellOptions["updates"];
  reset?: ShellOptions["reset"];
  builtinGames?: readonly unknown[];
  builtinCovers?: Record<string, string>;
  /** Signing in to Claude. A paired shell keeps the result as the device's AI service does. */
  claude?: RemoteClaude;
}

let paired = false;
/**
 * Makes `testShell` build the shell the way the OS image runs it: a guard helper on one side,
 * and on the other a session per mode that reaches it only through the role its socket gives it.
 * Call it at the top of a test file to run the ordinary shell tests against that split.
 */
export function usePairedShell(): void {
  paired = true;
}
export const isPairedShell = (): boolean => paired;

export async function testShell(opts: TestShellOptions = {}): Promise<TestShell> {
  if (paired) return pairedShell(opts);
  const platform = opts.platform ?? memoryPlatform(new Uint8Array(32).fill(7));
  const ai = opts.ai ?? fakeAi();
  const shell = await createShell({
    platform,
    createAi: opts.createAi ?? (() => ai.service),
    ...(opts.claude ? { claude: opts.claude } : {}),
    ...(opts.retro ? { retro: opts.retro } : {}),
    ...(opts.imports ? { imports: opts.imports } : {}),
    ...(opts.updates ? { updates: opts.updates } : {}),
    ...(opts.reset ? { reset: opts.reset } : {}),
    ...(opts.builtinGames ? { builtinGames: opts.builtinGames } : {}),
    ...(opts.builtinCovers ? { builtinCovers: opts.builtinCovers } : {}),
    pinIterations: 2,
  });
  const call = async (type: string, fields?: Record<string, unknown>) =>
    (await shell.handle({ type, ...fields })) as Response;
  return {
    shell,
    platform,
    calls: ai.calls,
    call: call as TestShell["call"],
    ...childHelpers(call),
  };
}

/** What crosses a socket: JSON and nothing else. */
const overTheWire = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

/**
 * The OS image in miniature. The guard helper owns the PIN, mode, adult records and keys. Each
 * mode is a session with its own shell: it knows its mode only from the role of its socket, a
 * kid session sees the adult's games only through the approved view, and a mode change ends the
 * session and starts the other one, as the restart does on the device.
 */
async function pairedShell(opts: TestShellOptions): Promise<TestShell> {
  const platform = opts.platform ?? memoryPlatform(new Uint8Array(32).fill(7));
  const fake = opts.ai ?? fakeAi();
  const helper = await createLocalGuard({
    stores: guardStoresOf(platform),
    clock: platform.clock,
    secret: () => platform.secret(),
    pinIterations: 2,
    updates: opts.updates?.control,
    reset: opts.reset,
  });
  let switched = false;
  const server = createGuardServer(helper, {
    adultGames: platform.stores.adult,
    switchTo: () => void (switched = true),
  });
  const socket =
    (role: Role): GuardSend =>
    async (request) =>
      overTheWire(await server(role, overTheWire(request)));

  // The AI service is its own caller: it asks the guard for the keys on its own socket.
  const createAi = opts.createAi;
  const ai: AiService = createAi
    ? (Object.fromEntries(
        (["plan", "build", "refine"] as const).map((op) => [
          op,
          async (...args: unknown[]) => {
            const answer = (await socket("ai")({ type: "ai.access" })) as {
              data: AiAccess;
            };
            const { main, fallback, keys } = answer.data;
            try {
              const service = createAi({
                main: { id: main },
                ...(fallback ? { fallback: { id: fallback } } : {}),
                keys: {
                  anthropic: () => keys.anthropic,
                  openai: () => keys.openai,
                  xai: () => keys.xai,
                  ollamaHost: () => keys.ollamaHost,
                },
              });
              return await (service[op] as (...a: unknown[]) => Promise<unknown>)(...args);
            } catch (e) {
              // The AI service removes keys from its own errors before they leave it.
              if (e instanceof Error) e.message = await helper.scrub(e.message);
              throw e;
            }
          },
        ]),
      ) as unknown as AiService)
    : fake.service;

  // on the device the AI service hands a new sign-in to the guard itself
  const onDevice = (claude: RemoteClaude): RemoteClaude => ({
    ...claude,
    async code(mode, code) {
      const { credentials } = await claude.code(mode, code);
      const answer = (await socket("ai")({ type: "signin.save", credentials } as never)) as {
        ok: boolean;
      };
      if (!answer.ok) throw new Error("the guard refused the sign-in");
      return {};
    },
  });

  async function session(): Promise<Shell> {
    const role: Role = helper.mode();
    const { guard, approvedGames } = await createRemoteGuard(socket(role));
    return createShell({
      platform,
      guard,
      ai,
      ...(opts.claude ? { claude: onDevice(opts.claude) } : {}),
      stores: {
        adult: role === "kid" ? approvedGamesStore(approvedGames) : platform.stores.adult,
        kid: platform.stores.kid,
      },
      ...(opts.retro ? { retro: opts.retro } : {}),
      ...(opts.imports ? { imports: opts.imports } : {}),
      // as on the device: only the adult's session is given the updating
      ...(opts.updates && role === "adult" ? { updates: opts.updates } : {}),
      ...(opts.builtinGames ? { builtinGames: opts.builtinGames } : {}),
      ...(opts.builtinCovers ? { builtinCovers: opts.builtinCovers } : {}),
    });
  }

  let current = await session();
  const handle = async (request: unknown): Promise<Response> => {
    const response = await current.handle(request);
    if (!switched) return response;
    // The device restarts into the other mode; the launcher then sees the new session's state.
    switched = false;
    current = await session();
    return current.handle({ type: "state" });
  };
  const shell: Shell = {
    mode: () => current.mode(),
    handle,
    saveGame: (playId, data) => current.saveGame(playId, data),
    retroLaunch: (playId) => current.retroLaunch(playId),
    resumeBuilds: () => current.resumeBuilds(),
    buildsIdle: () => current.buildsIdle(),
    signInChanged: (event) => current.signInChanged(event),
  };
  const call = async (type: string, fields?: Record<string, unknown>) =>
    (await handle({ type, ...fields })) as Response;
  return {
    shell,
    platform,
    calls: fake.calls,
    call: call as TestShell["call"],
    ...childHelpers(call),
  };
}

/** Unwrap a successful response (fails the test with the error otherwise). */
export function data<T>(r: Response<T>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.code}: ${r.message}`);
  return r.data;
}

/** A sign-in that is shaped like Claude Code's credential file and holds nothing real. */
export const FAKE_SIGN_IN = JSON.stringify({
  claudeAiOauth: {
    accessToken: "sk-ant-oat01-forge-fake-access",
    refreshToken: "sk-ant-ort01-forge-fake-refresh",
    expiresAt: 4_102_444_800_000,
  },
});

/** The code `fakeClaude` accepts. */
export const FAKE_CODE = "forge-good-code#state";

/** A stand-in for signing in: a made-up address, one right code. */
export function fakeClaude(calls: string[] = []): RemoteClaude {
  return {
    async start() {
      calls.push("start");
      return {
        url: `https://claude.ai/oauth/authorize?code=true&client_id=forge-stand-in&response_type=code&scope=user%3Ainference&code_challenge=${"A".repeat(43)}&state=${"b".repeat(43)}`,
      };
    },
    async code(_mode, code) {
      calls.push("code");
      if (code.trim() !== FAKE_CODE)
        throw Object.assign(new Error("That code didn't work. Start the sign-in again."), {
          name: "AiError",
          kind: "refused",
        });
      return { credentials: FAKE_SIGN_IN };
    },
    async cancel() {
      calls.push("cancel");
    },
    async signOut() {
      calls.push("signOut");
    },
  };
}
